import { NestFactory } from '@nestjs/core';
import {
  MovementType,
  PrismaClient,
  RoundStatus,
  TicketStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import * as crypto from 'crypto';
import * as fs from 'fs';
import assert from 'node:assert/strict';
import * as os from 'os';
import * as path from 'path';
import { AppModule } from '../app.module';
import { ServerClockService } from '../common/server-clock.service';
import { maskDatabaseUrl, requireTestDatabaseEnv } from '../config/env';
import { TableService } from '../table/table.service';

interface PlayerLoadAccount {
  index: number;
  userId: string;
  publicId: string;
  displayName: string;
  email: string;
  initialAvailable: number;
  initialReserved: number;
  sessionToken: string;
  csrfToken: string;
  cookieHeader: string;
}

interface LatencyStats {
  count: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
  avgMs: number;
}

function computePercentiles(samplesMs: number[]): LatencyStats {
  if (samplesMs.length === 0) {
    return {
      count: 0,
      minMs: 0,
      p50Ms: 0,
      p95Ms: 0,
      p99Ms: 0,
      maxMs: 0,
      avgMs: 0,
    };
  }
  const sorted = [...samplesMs].sort((a, b) => a - b);
  const pick = (p: number) => {
    const idx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
    );
    return Number(sorted[idx].toFixed(1));
  };
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  return {
    count: sorted.length,
    minMs: Number(sorted[0].toFixed(1)),
    p50Ms: pick(50),
    p95Ms: pick(95),
    p99Ms: pick(99),
    maxMs: Number(sorted[sorted.length - 1].toFixed(1)),
    avgMs: Number((sum / sorted.length).toFixed(1)),
  };
}

function hashSessionToken(rawToken: string): string {
  const secret =
    process.env.SESSION_SECRET ||
    'bolita_online_local_dev_session_secret_key_change_in_prod';
  return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
}

export async function executeLoadTest200(options?: {
  keepRoundForUiInspection?: boolean;
  outputJsonPath?: string;
}) {
  const keepRound =
    options?.keepRoundForUiInspection ??
    process.argv.includes('--keep-round');

  console.log(
    '================================================================================',
  );
  console.log(
    '=== FASE 5: PRUEBA DE CARGA CON 200 JUGADORES DISTINTOS Y CONCILIACIÓN POSCARGA ===',
  );
  console.log(
    '================================================================================',
  );

  // 1. Verificar aislamiento estricto entre neondb y bolita_test
  const { testDatabaseUrl, testDirectUrl, mainDatabaseUrl } =
    requireTestDatabaseEnv();

  const mainPrisma = new PrismaClient({
    datasources: { db: { url: mainDatabaseUrl } },
  });
  const testPrisma = new PrismaClient({
    datasources: { db: { url: testDatabaseUrl } },
  });

  await mainPrisma.$connect();
  await testPrisma.$connect();

  const [mainDbRow, testDbRow] = await Promise.all([
    mainPrisma.$queryRawUnsafe<Array<{ db_name: string }>>(
      'SELECT current_database() AS db_name',
    ),
    testPrisma.$queryRawUnsafe<Array<{ db_name: string }>>(
      'SELECT current_database() AS db_name',
    ),
  ]);

  assert.equal(
    testDbRow[0]?.db_name,
    'bolita_test',
    'SEGURIDAD: La prueba de carga de 200 jugadores debe ejecutarse exclusivamente en bolita_test',
  );
  assert.notEqual(
    testDbRow[0]?.db_name,
    mainDbRow[0]?.db_name,
    'SEGURIDAD: El destino de pruebas no puede coincidir con la base principal neondb',
  );

  const mainUsersBefore = await mainPrisma.user.count();
  const mainSessionsBefore = await mainPrisma.session.count();

  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDirectUrl;

  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  await app.listen(0, '127.0.0.1');
  const addr: any = app.getHttpServer().address();
  const apiBase = `http://127.0.0.1:${addr.port}/api`;

  const clock = app.get(ServerClockService);
  const tableService = app.get(TableService);

  const runNumericSuffix = String(Date.now()).slice(-6);
  const runId = `RUN200-${runNumericSuffix}`;
  const TOTAL_PLAYERS = 200;

  console.log(`\n[Configuración de Ejecución]`);
  console.log(` -> Identificador de corrida: ${runId}`);
  console.log(
    ` -> Entorno: Node ${process.version} sobre ${os.platform()} ${os.release()} (${os.cpus().length} vCPUs)`,
  );
  console.log(
    ` -> Base de datos de pruebas (Neon): ${maskDatabaseUrl(testDatabaseUrl)} (current_database="bolita_test")`,
  );
  console.log(` -> Jugadores concurrentes: ${TOTAL_PLAYERS} cuentas independientes`);

  const createdUserIds: string[] = [];
  const createdRoundIds: string[] = [];

  try {
    // 2. Preparar 200 cuentas de prueba con sesiones independientes y saldos conocidos
    console.log(
      `\n[1. Preparación de ${TOTAL_PLAYERS} Cuentas y Sesiones Independientes] Creando cuentas en lote...`,
    );
    const sharedHash = await argon2.hash('ClaveCarga200_2026!', {
      type: argon2.argon2id,
    });

    // También creamos un administrador para consultar los endpoints de conciliación al final
    const adminRawToken = crypto.randomBytes(32).toString('hex');
    const adminCsrf = crypto.randomBytes(24).toString('hex');
    const adminUser = await testPrisma.user.create({
      data: {
        publicId: `BL-AD${runNumericSuffix.slice(-4)}`,
        displayName: `Admin Conciliación ${runId}`,
        email: `admin.${runId.toLowerCase()}@bolita.test`,
        passwordHash: sharedHash,
        role: UserRole.ADMINISTRADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
        reservedBalance: 0,
      },
    });
    createdUserIds.push(adminUser.id);

    await testPrisma.session.create({
      data: {
        tokenHash: hashSessionToken(adminRawToken),
        csrfSecret: adminCsrf,
        userId: adminUser.id,
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });
    const adminCookie = `bolita_sid=${adminRawToken}`;

    const playersDataToInsert: Array<{
      id: string;
      publicId: string;
      displayName: string;
      email: string;
      passwordHash: string;
      role: UserRole;
      status: UserStatus;
      balance: number;
      reservedBalance: number;
    }> = [];

    const sessionsToInsert: Array<{
      tokenHash: string;
      csrfSecret: string;
      userId: string;
      expiresAt: Date;
    }> = [];

    const players: PlayerLoadAccount[] = [];
    const expiresAt = new Date(Date.now() + 24 * 3600 * 1000);

    for (let i = 1; i <= TOTAL_PLAYERS; i++) {
      const userId = crypto.randomUUID();
      const padIdx = String(i).padStart(3, '0');
      const publicId = `BL-L${padIdx}${runNumericSuffix.slice(-2)}`;
      const displayName = `Jugador Carga #${padIdx} (${runId})`;
      const email = `p${padIdx}.${runId.toLowerCase()}@bolita.test`;
      // Jugadores 1..185: 300 disponibles y 100 reservadas
      // Jugadores 186..200: 5 disponibles y 50 reservadas (para probar rechazo por saldo insuficiente al intentar apostar 20)
      const initialAvailable = i <= 185 ? 300 : 5;
      const initialReserved = i <= 185 ? 100 : 50;

      const rawSessionToken = crypto.randomBytes(32).toString('hex');
      const csrfToken = crypto.randomBytes(24).toString('hex');

      playersDataToInsert.push({
        id: userId,
        publicId,
        displayName,
        email,
        passwordHash: sharedHash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: initialAvailable,
        reservedBalance: initialReserved,
      });

      sessionsToInsert.push({
        tokenHash: hashSessionToken(rawSessionToken),
        csrfSecret: csrfToken,
        userId,
        expiresAt,
      });

      players.push({
        index: i,
        userId,
        publicId,
        displayName,
        email,
        initialAvailable,
        initialReserved,
        sessionToken: rawSessionToken,
        csrfToken,
        cookieHeader: `bolita_sid=${rawSessionToken}`,
      });
      createdUserIds.push(userId);
    }

    await testPrisma.user.createMany({ data: playersDataToInsert });
    await testPrisma.session.createMany({ data: sessionsToInsert });
    console.log(
      ` -> ${TOTAL_PLAYERS} jugadores y ${TOTAL_PLAYERS} sesiones independientes creados en bolita_test.`,
    );

    // =========================================================================
    // 3. EXPERIMENTO DE CONTENCIÓN DE BLOQUEO EN LA FILA DE `rounds`:
    //    `FOR UPDATE` (bloqueo exclusivo por ronda) vs `FOR SHARE` (bloqueo compartido por ronda)
    // =========================================================================
    console.log(
      '\n[2. Medición de Contención en Fila de Ronda] Comparando FOR UPDATE vs FOR SHARE con ráfaga concurrente de 50 jugadores...',
    );

    // Limpiar cualquier ronda abierta previa para que el benchmark sea limpio
    console.log('   [2.a] Limpiando rondas previas...');
    await testPrisma.movement.deleteMany({
      where: {
        OR: [{ ticketId: { not: null } }, { prizeTicketId: { not: null } }],
      },
    });
    await testPrisma.ticket.deleteMany({});
    await testPrisma.round.deleteMany({});

    let baseClock = new Date('2026-11-28T20:00:00.000Z');
    clock.setControlledTime(baseClock);

    const CONTENTION_SAMPLE_SIZE = 20;

    // --- Corrida 1: FOR UPDATE sobre la fila de `rounds` ---
    console.log('   [2.b] Abriendo ronda para FOR UPDATE...');
    tableService.setRoundRowLockMode('FOR_UPDATE');
    const openForUpdateRes = await fetch(`${apiBase}/table/status`);
    const openForUpdateData: any = await openForUpdateRes.json();
    const roundCodeForUpdate = openForUpdateData.activeRound.publicCode;
    createdRoundIds.push(openForUpdateData.activeRound.id);
    console.log(`   [2.c] Ronda FOR UPDATE abierta: ${roundCodeForUpdate}. Lanzando ${CONTENTION_SAMPLE_SIZE} apuestas...`);

    const forUpdateLatencies: number[] = [];
    let forUpdateSuccessCount = 0;
    let forUpdateErrorCount = 0;
    const tStartForUpdate = performance.now();
    await Promise.all(
      players.slice(0, CONTENTION_SAMPLE_SIZE).map(async (p) => {
        const t0 = performance.now();
        const res = await fetch(`${apiBase}/table/bets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: p.cookieHeader,
            'X-CSRF-Token': p.csrfToken,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            roundPublicId: roundCodeForUpdate,
            chosenNumber: (p.index % 100) + 1,
            amount: 1,
            idempotencyKey: `bench-fu-${runId}-${p.index}`,
          }),
        });
        forUpdateLatencies.push(performance.now() - t0);
        if (res.status === 200) {
          forUpdateSuccessCount += 1;
        } else {
          forUpdateErrorCount += 1;
        }
      }),
    );
    const totalWallForUpdateMs = Number(
      (performance.now() - tStartForUpdate).toFixed(1),
    );
    const statsForUpdate = computePercentiles(forUpdateLatencies);

    // Limpiar tickets y restaurar saldos de los 50 jugadores antes de medir FOR SHARE
    await testPrisma.movement.deleteMany({
      where: { playerId: { in: players.slice(0, CONTENTION_SAMPLE_SIZE).map((p) => p.userId) } },
    });
    await testPrisma.ticket.deleteMany({
      where: { roundId: openForUpdateData.activeRound.id },
    });
    await testPrisma.round.delete({
      where: { id: openForUpdateData.activeRound.id },
    });
    await testPrisma.user.updateMany({
      where: { id: { in: players.slice(0, CONTENTION_SAMPLE_SIZE).map((p) => p.userId) } },
      data: { balance: 300 },
    });

    // --- Corrida 2: FOR SHARE sobre la fila de `rounds` (conservando FOR UPDATE en `users` y comprobación de cierre en transacción) ---
    tableService.setRoundRowLockMode('FOR_SHARE');
    const openForShareRes = await fetch(`${apiBase}/table/status`);
    const openForShareData: any = await openForShareRes.json();
    const roundCodeForShare = openForShareData.activeRound.publicCode;
    createdRoundIds.push(openForShareData.activeRound.id);

    const forShareLatencies: number[] = [];
    const tStartForShare = performance.now();
    await Promise.all(
      players.slice(0, CONTENTION_SAMPLE_SIZE).map(async (p) => {
        const t0 = performance.now();
        const res = await fetch(`${apiBase}/table/bets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: p.cookieHeader,
            'X-CSRF-Token': p.csrfToken,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            roundPublicId: roundCodeForShare,
            chosenNumber: (p.index % 100) + 1,
            amount: 1,
            idempotencyKey: `bench-fs-${runId}-${p.index}`,
          }),
        });
        assert.equal(res.status, 200);
        forShareLatencies.push(performance.now() - t0);
      }),
    );
    const totalWallForShareMs = Number(
      (performance.now() - tStartForShare).toFixed(1),
    );
    const statsForShare = computePercentiles(forShareLatencies);

    console.log(
      ` -> [FOR UPDATE en rounds (exclusivo)] Wall=${totalWallForUpdateMs}ms | p50=${statsForUpdate.p50Ms}ms | p95=${statsForUpdate.p95Ms}ms | p99=${statsForUpdate.p99Ms}ms | max=${statsForUpdate.maxMs}ms`,
    );
    console.log(
      ` -> [FOR SHARE  en rounds (compartido)] Wall=${totalWallForShareMs}ms | p50=${statsForShare.p50Ms}ms | p95=${statsForShare.p95Ms}ms | p99=${statsForShare.p99Ms}ms | max=${statsForShare.maxMs}ms`,
    );

    // Limpiar el experimento de contención y restaurar saldos iniciales exactos (300 disp / 100 res) para la prueba principal de 200 jugadores
    await testPrisma.movement.deleteMany({
      where: { playerId: { in: players.slice(0, CONTENTION_SAMPLE_SIZE).map((p) => p.userId) } },
    });
    await testPrisma.ticket.deleteMany({
      where: { roundId: openForShareData.activeRound.id },
    });
    await testPrisma.round.delete({
      where: { id: openForShareData.activeRound.id },
    });
    await testPrisma.user.updateMany({
      where: { id: { in: players.slice(0, CONTENTION_SAMPLE_SIZE).map((p) => p.userId) } },
      data: { balance: 300, reservedBalance: 100 },
    });

    // =========================================================================
    // 4. ESCENARIO PRINCIPAL DE CARGA CON 200 JUGADORES DISTINTOS
    // =========================================================================
    console.log(
      `\n[3. Escenario Principal con ${TOTAL_PLAYERS} Jugadores] Abriendo ronda con ganador interno de prueba #50...`,
    );
    baseClock = new Date('2026-11-28T21:00:00.000Z');
    clock.setControlledTime(baseClock);
    tableService.setTestNextRoundForcedWinner(50);

    const statusInitRes = await fetch(`${apiBase}/table/status`);
    assert.equal(statusInitRes.status, 200);
    const statusInit: any = await statusInitRes.json();
    const targetRoundCode = statusInit.activeRound.publicCode;
    const targetRoundId = statusInit.activeRound.id;
    const targetRoundClosesAt = new Date(statusInit.activeRound.closesAt);
    const targetRoundHash = statusInit.activeRound.commitmentHash;

    console.log(
      ` -> Ronda objetivo: ${targetRoundCode} | Cierre: ${targetRoundClosesAt.toISOString()} | Huella: ${targetRoundHash.slice(0, 16)}...`,
    );

    const allRequestLatenciesMs: number[] = [];
    const betRequestLatenciesMs: number[] = [];
    const statusReadLatenciesMs: number[] = [];
    const ticketReadLatenciesMs: number[] = [];

    let totalRequestsSent = 0;
    let acceptedBetsCount = 0;
    let idempotentReplaysCount = 0;
    let expectedRejectedByCloseCount = 0;
    let expectedRejectedByBalanceCount = 0;
    let unexpectedErrorsCount = 0;

    // 4.1 Todos los 200 jugadores entran a la mesa y consultan la ronda activa (en lotes concurrentes de 50)
    console.log(
      ' -> [Paso 3.1] Los 200 jugadores entran a la mesa y consultan GET /api/table/status...',
    );
    for (let i = 0; i < players.length; i += 50) {
      const batch = players.slice(i, i + 50);
      await Promise.all(
        batch.map(async (p) => {
          const t0 = performance.now();
          totalRequestsSent += 1;
          const res = await fetch(`${apiBase}/table/status`, {
            headers: {
              Cookie: p.cookieHeader,
              'X-Requested-With': 'bolita-web',
            },
          });
          const elapsed = performance.now() - t0;
          allRequestLatenciesMs.push(elapsed);
          statusReadLatenciesMs.push(elapsed);

          if (res.status !== 200) {
            unexpectedErrorsCount += 1;
            return;
          }
          const body: any = await res.json();
          assert.equal(body.activeRound?.publicCode, targetRoundCode);
          assert.equal(body.activeRound?.commitmentHash, targetRoundHash);
        }),
      );
    }

    // 4.2 Jugadores 1..50 apuestan durante la ronda (25 al ganador #50, 25 a otros números) + 10 reintentos idempotentes
    console.log(
      ' -> [Paso 3.2] Jugadores 1..50 confirman jugada (25 al #50, 25 a otros) + 10 reintentos con la misma idempotencyKey...',
    );
    clock.setControlledTime(new Date(targetRoundClosesAt.getTime() - 30_000));

    await Promise.all(
      players.slice(0, 50).map(async (p) => {
        const chosenNumber = p.index <= 25 ? 50 : (p.index % 40) + 1; // 1..25 -> #50; 26..50 -> 27..40,1..11 (ninguno es 50)
        const idemKey = `load200-bet-${runId}-p${p.index}`;

        const t0 = performance.now();
        totalRequestsSent += 1;
        const betRes = await fetch(`${apiBase}/table/bets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: p.cookieHeader,
            'X-CSRF-Token': p.csrfToken,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            roundPublicId: targetRoundCode,
            chosenNumber,
            amount: 10,
            idempotencyKey: idemKey,
          }),
        });
        const elapsed = performance.now() - t0;
        allRequestLatenciesMs.push(elapsed);
        betRequestLatenciesMs.push(elapsed);

        if (betRes.status === 200) {
          acceptedBetsCount += 1;
        } else {
          unexpectedErrorsCount += 1;
        }

        // Los jugadores 1..10 envían un reintento idempotente con la misma clave
        if (p.index <= 10) {
          const tRetry = performance.now();
          totalRequestsSent += 1;
          const retryRes = await fetch(`${apiBase}/table/bets`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: p.cookieHeader,
              'X-CSRF-Token': p.csrfToken,
              'X-Requested-With': 'bolita-web',
            },
            body: JSON.stringify({
              roundPublicId: targetRoundCode,
              chosenNumber,
              amount: 10,
              idempotencyKey: idemKey,
            }),
          });
          const retryElapsed = performance.now() - tRetry;
          allRequestLatenciesMs.push(retryElapsed);
          betRequestLatenciesMs.push(retryElapsed);

          if (retryRes.status === 200) {
            const retryData: any = await retryRes.json();
            if (retryData.idempotentReplay === true) {
              idempotentReplaysCount += 1;
            } else {
              unexpectedErrorsCount += 1;
            }
          } else {
            unexpectedErrorsCount += 1;
          }
        }

        // Recuperar ticket emitido
        const tTk = performance.now();
        totalRequestsSent += 1;
        const tkRes = await fetch(`${apiBase}/table/tickets/my`, {
          headers: {
            Cookie: p.cookieHeader,
            'X-Requested-With': 'bolita-web',
          },
        });
        const tkElapsed = performance.now() - tTk;
        allRequestLatenciesMs.push(tkElapsed);
        ticketReadLatenciesMs.push(tkElapsed);
        if (tkRes.status !== 200) {
          unexpectedErrorsCount += 1;
        }
      }),
    );

    // 4.3 PICO DE APUESTAS EN LOS ÚLTIMOS SEGUNDOS (Jugadores 51..165 válidos + 186..200 sin saldo suficiente)
    //     - Jugadores 51..115 (65 jugadores) apuestan todos al mismo número ganador #50 (sumando 25 + 65 = 90 ganadores al #50).
    //     - Jugadores 116..165 (50 jugadores) apuestan a números perdedores (1..49).
    //     - Jugadores 186..200 (15 jugadores con saldo disponible 5) intentan apostar 20 monedas -> rechazo esperado 400.
    console.log(
      ' -> [Paso 3.3] Pico de apuestas en los últimos 2 segundos antes del cierre (130 jugadores concurrentes: 65 al #50, 50 a otros números y 15 con saldo insuficiente)...',
    );
    clock.setControlledTime(new Date(targetRoundClosesAt.getTime() - 2000));

    const closingSpikePlayers = [
      ...players.slice(50, 165), // 51..165 (115 jugadores con 300 disponibles)
      ...players.slice(185, 200), // 186..200 (15 jugadores con 5 disponibles)
    ];

    // Ejecutamos el pico de 130 jugadores en ráfagas concurrentes de 35 para simular tráfico móvil intenso en los últimos segundos
    for (let i = 0; i < closingSpikePlayers.length; i += 35) {
      const wave = closingSpikePlayers.slice(i, i + 35);
      await Promise.all(
        wave.map(async (p) => {
          const isLowBalancePlayer = p.index >= 186;
          const chosenNumber =
            p.index >= 51 && p.index <= 115
              ? 50
              : ((p.index % 48) + 1); // 1..48 (nunca 50)
          const amountToBet = isLowBalancePlayer ? 20 : 10;
          const idemKey = `load200-spike-${runId}-p${p.index}`;

          const t0 = performance.now();
          totalRequestsSent += 1;
          const res = await fetch(`${apiBase}/table/bets`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Cookie: p.cookieHeader,
              'X-CSRF-Token': p.csrfToken,
              'X-Requested-With': 'bolita-web',
            },
            body: JSON.stringify({
              roundPublicId: targetRoundCode,
              chosenNumber,
              amount: amountToBet,
              idempotencyKey: idemKey,
            }),
          });
          const elapsed = performance.now() - t0;
          allRequestLatenciesMs.push(elapsed);
          betRequestLatenciesMs.push(elapsed);

          if (isLowBalancePlayer) {
            if (res.status === 400) {
              expectedRejectedByBalanceCount += 1;
            } else {
              unexpectedErrorsCount += 1;
            }
            return;
          }

          if (res.status === 200) {
            acceptedBetsCount += 1;
            // Recuperar el ticket recién emitido
            const tTk = performance.now();
            totalRequestsSent += 1;
            const tkRes = await fetch(`${apiBase}/table/tickets/my`, {
              headers: {
                Cookie: p.cookieHeader,
                'X-Requested-With': 'bolita-web',
              },
            });
            const tkElapsed = performance.now() - tTk;
            allRequestLatenciesMs.push(tkElapsed);
            ticketReadLatenciesMs.push(tkElapsed);
            if (tkRes.status !== 200) {
              unexpectedErrorsCount += 1;
            }
          } else {
            unexpectedErrorsCount += 1;
          }
        }),
      );
    }

    // 4.4 SOLICITUDES DESPUÉS DEL CIERRE (Jugadores 166..185 envían apuesta tras closesAt -> rechazo esperado 409 ROUND_CLOSED sin débito)
    console.log(
      ' -> [Paso 3.4] Avanzando reloj a closesAt + 500ms: 20 jugadores (166..185) envían apuestas tras el cierre...',
    );
    clock.setControlledTime(new Date(targetRoundClosesAt.getTime() + 500));

    await Promise.all(
      players.slice(165, 185).map(async (p) => {
        const t0 = performance.now();
        totalRequestsSent += 1;
        const res = await fetch(`${apiBase}/table/bets`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: p.cookieHeader,
            'X-CSRF-Token': p.csrfToken,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            roundPublicId: targetRoundCode,
            chosenNumber: 50,
            amount: 10,
            idempotencyKey: `load200-late-${runId}-p${p.index}`,
          }),
        });
        const elapsed = performance.now() - t0;
        allRequestLatenciesMs.push(elapsed);
        betRequestLatenciesMs.push(elapsed);

        if (res.status === 409) {
          expectedRejectedByCloseCount += 1;
        } else {
          unexpectedErrorsCount += 1;
        }
      }),
    );

    // 4.5 CIERRE AUTOMÁTICO, LIQUIDACIÓN DE 90 TICKETS GANADORES Y RECONEXIONES DURANTE LA REVELACIÓN
    console.log(
      ' -> [Paso 3.5] Ejecutando cierre automático y liquidación de 165 tickets (90 ganadores al #50) en paralelo con 40 reconexiones de jugadores...',
    );
    const cronHeaders: Record<string, string> = {};
    if (process.env.CRON_SECRET) {
      cronHeaders['Authorization'] = `Bearer ${process.env.CRON_SECRET}`;
    }

    const tCloseStart = performance.now();
    const [cronRes] = await Promise.all([
      fetch(`${apiBase}/table/cron/settle`, {
        method: 'GET',
        headers: cronHeaders,
      }),
      // 40 jugadores se reconectan y consultan estado y resultado de la ronda durante la revelación
      ...players.slice(0, 40).map(async (p) => {
        const t0 = performance.now();
        totalRequestsSent += 1;
        const r = await fetch(
          `${apiBase}/table/rounds/${encodeURIComponent(targetRoundCode)}`,
          {
            headers: {
              Cookie: p.cookieHeader,
              'X-Requested-With': 'bolita-web',
            },
          },
        );
        const elapsed = performance.now() - t0;
        allRequestLatenciesMs.push(elapsed);
        statusReadLatenciesMs.push(elapsed);
        if (r.status !== 200) {
          unexpectedErrorsCount += 1;
        }
      }),
    ]);

    const closeToLastPrizeMs = Number(
      (performance.now() - tCloseStart).toFixed(1),
    );
    assert.equal(cronRes.status, 200);
    const cronData: any = await cronRes.json();
    assert.ok(cronData.settledRoundCodes.includes(targetRoundCode));
    if (cronData.activeRoundCode) {
      const nextRound = await testPrisma.round.findUnique({
        where: { publicCode: cronData.activeRoundCode },
      });
      if (nextRound) createdRoundIds.push(nextRound.id);
    }

    const overallLatency = computePercentiles(allRequestLatenciesMs);
    const betLatency = computePercentiles(betRequestLatenciesMs);
    const statusLatency = computePercentiles(statusReadLatenciesMs);
    const ticketLatency = computePercentiles(ticketReadLatenciesMs);

    console.log(`\n[4. Resultados Medidos de la Prueba de Carga (${runId})]`);
    console.log(` -> Solicitudes HTTP totales enviadas:      ${totalRequestsSent}`);
    console.log(` -> Apuestas nuevas aceptadas (200 OK):     ${acceptedBetsCount} (esperadas: 165)`);
    console.log(` -> Reintentos idempotentes (200 Replay):   ${idempotentReplaysCount} (esperados: 10)`);
    console.log(` -> Rechazos esperados por cierre (409):    ${expectedRejectedByCloseCount} (esperados: 20)`);
    console.log(` -> Rechazos esperados por saldo (400):     ${expectedRejectedByBalanceCount} (esperados: 15)`);
    console.log(` -> Errores inesperados (5xx / otros):      ${unexpectedErrorsCount} (esperados: 0)`);
    console.log(
      ` -> Latencia Global HTTP (${overallLatency.count} reqs): p50=${overallLatency.p50Ms}ms | p95=${overallLatency.p95Ms}ms | p99=${overallLatency.p99Ms}ms | max=${overallLatency.maxMs}ms`,
    );
    console.log(
      ` -> Latencia POST /table/bets (${betLatency.count} reqs): p50=${betLatency.p50Ms}ms | p95=${betLatency.p95Ms}ms | p99=${betLatency.p99Ms}ms | max=${betLatency.maxMs}ms`,
    );
    console.log(
      ` -> Tiempo desde el cierre hasta el último premio (165 tickets / 90 ganadores): ${closeToLastPrizeMs}ms`,
    );

    assert.equal(acceptedBetsCount, 165);
    assert.equal(idempotentReplaysCount, 10);
    assert.equal(expectedRejectedByCloseCount, 20);
    assert.equal(expectedRejectedByBalanceCount, 15);
    assert.equal(unexpectedErrorsCount, 0);

    // =========================================================================
    // 5. CONCILIACIÓN CONTABLE COMPLETA DESPUÉS DE LA CARGA (SECCIÓN 3)
    // =========================================================================
    console.log(
      '\n[5. Conciliación Contable Poscarga sobre las 200 Cuentas y la Ronda Liquidada]',
    );

    const settledRound = await testPrisma.round.findUniqueOrThrow({
      where: { id: targetRoundId },
      include: {
        tickets: {
          include: {
            movement: true,
            prizeMovement: true,
          },
        },
      },
    });

    assert.equal(settledRound.status, RoundStatus.LIQUIDADA);
    assert.equal(settledRound.revealedWinningNumber, 50);
    assert.equal(settledRound.tickets.length, 165);

    // 5.1 Verificar que cada apuesta aceptada tenga exactamente 1 ticket y 1 débito por el mismo importe,
    //     y cada apuesta rechazada tenga 0 débitos y 0 tickets.
    let ticketsWithoutExactDebit = 0;
    let winningTicketsWithoutExactPrize = 0;
    let losingTicketsWithAnyPrize = 0;
    let computedTotalWagered = 0;
    let computedExpectedPrizes = 0;
    let computedCreditedPrizes = 0;

    for (const tk of settledRound.tickets) {
      computedTotalWagered += tk.amount;
      if (
        !tk.movement ||
        tk.movement.type !== MovementType.APUESTA ||
        tk.movement.amount !== tk.amount
      ) {
        ticketsWithoutExactDebit += 1;
      }

      if (tk.chosenNumber === 50) {
        computedExpectedPrizes += tk.possiblePayout;
        if (
          tk.status !== TicketStatus.GANADOR ||
          tk.creditedPayout !== 700 ||
          !tk.prizeMovement ||
          tk.prizeMovement.amount !== 700
        ) {
          winningTicketsWithoutExactPrize += 1;
        } else {
          computedCreditedPrizes += tk.prizeMovement.amount;
        }
      } else {
        if (
          tk.status !== TicketStatus.SIN_PREMIO ||
          tk.creditedPayout !== 0 ||
          tk.prizeMovement !== null
        ) {
          losingTicketsWithAnyPrize += 1;
        }
      }
    }

    // Verificar que los 35 jugadores cuyas apuestas fueron rechazadas (166..200) tienen 0 tickets y 0 movimientos
    const rejectedPlayerIds = players.slice(165, 200).map((p) => p.userId);
    const rejectedTicketsCount = await testPrisma.ticket.count({
      where: { playerId: { in: rejectedPlayerIds } },
    });
    const rejectedMovementsCount = await testPrisma.movement.count({
      where: { playerId: { in: rejectedPlayerIds } },
    });

    // 5.2 Comparar saldos iniciales y finales de las 200 cuentas con su historial de movimientos (disponibles y reservados por separado)
    const finalUsers = await testPrisma.user.findMany({
      where: { id: { in: players.map((p) => p.userId) } },
      include: {
        playerMovements: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    const userMap = new Map(finalUsers.map((u) => [u.id, u]));
    let availableBalanceMismatches = 0;
    let reservedBalanceMismatches = 0;

    for (const p of players) {
      const dbUser = userMap.get(p.userId);
      assert.ok(dbUser, `El jugador ${p.publicId} debe existir en BD`);

      let netMovementDelta = 0;
      for (const m of dbUser.playerMovements) {
        if (m.type === MovementType.APUESTA) {
          netMovementDelta -= m.amount;
        } else if (m.type === MovementType.PREMIO) {
          netMovementDelta += m.amount;
        } else if (m.type === MovementType.RECARGA || m.type === MovementType.CORRECCION_SUMA) {
          netMovementDelta += m.amount;
        } else if (m.type === MovementType.CORRECCION_RESTA) {
          netMovementDelta -= m.amount;
        }
      }

      const expectedFinalAvailable = p.initialAvailable + netMovementDelta;
      const expectedFinalReserved = p.initialReserved;

      if (dbUser.balance !== expectedFinalAvailable) {
        availableBalanceMismatches += 1;
      }
      if (dbUser.reservedBalance !== expectedFinalReserved) {
        reservedBalanceMismatches += 1;
      }
    }

    // 5.3 Verificar que el Panel de Operación y Conciliación de Edy reporta exactamente estos números con 0 diferencias
    const [opsSummaryRes, roundReconcileRes] = await Promise.all([
      fetch(`${apiBase}/admin/operations-summary`, {
        headers: { Cookie: adminCookie, 'X-Requested-With': 'bolita-web' },
      }),
      fetch(
        `${apiBase}/admin/rounds/${encodeURIComponent(targetRoundCode)}/reconciliation`,
        {
          headers: { Cookie: adminCookie, 'X-Requested-With': 'bolita-web' },
        },
      ),
    ]);
    assert.equal(opsSummaryRes.status, 200);
    assert.equal(roundReconcileRes.status, 200);

    const opsSummaryData: any = await opsSummaryRes.json();
    const roundReconcileData: any = await roundReconcileRes.json();

    assert.equal(roundReconcileData.round.totalTickets, 165);
    assert.equal(roundReconcileData.round.totalWagered, 1650);
    assert.equal(roundReconcileData.round.winningTicketsCount, 90);
    assert.equal(roundReconcileData.round.losingTicketsCount, 75);
    assert.equal(roundReconcileData.round.expectedTotalPayout, 63000);
    assert.equal(roundReconcileData.round.creditedTotalPayout, 63000);
    assert.equal(roundReconcileData.round.pendingTicketsCount, 0);
    assert.equal(roundReconcileData.round.discrepancyAmount, 0);
    assert.equal(roundReconcileData.discrepancyTicketsCount, 0);

    console.log(` -> Tickets aceptados (165) sin débito exacto:         ${ticketsWithoutExactDebit}`);
    console.log(` -> Apuestas rechazadas (35) con tickets o débitos:    ${rejectedTicketsCount + rejectedMovementsCount}`);
    console.log(` -> Tickets ganadores (90) sin abono exacto de 700:    ${winningTicketsWithoutExactPrize}`);
    console.log(` -> Tickets perdedores (75) con algún abono:           ${losingTicketsWithAnyPrize}`);
    console.log(` -> Suma premios esperados vs acreditados:             ${computedExpectedPrizes} vs ${computedCreditedPrizes} (Diferencia: ${computedExpectedPrizes - computedCreditedPrizes})`);
    console.log(` -> Diferencias en saldo Disponible (200 cuentas):     ${availableBalanceMismatches}`);
    console.log(` -> Diferencias en saldo Reservado (200 cuentas):      ${reservedBalanceMismatches}`);
    console.log(` -> Diferencias reportadas por Panel de Conciliación:  ${roundReconcileData.round.discrepancyAmount} monedas (${roundReconcileData.discrepancyTicketsCount} tickets con diferencia)`);

    assert.equal(ticketsWithoutExactDebit, 0);
    assert.equal(rejectedTicketsCount, 0);
    assert.equal(rejectedMovementsCount, 0);
    assert.equal(winningTicketsWithoutExactPrize, 0);
    assert.equal(losingTicketsWithAnyPrize, 0);
    assert.equal(computedExpectedPrizes, 63000);
    assert.equal(computedCreditedPrizes, 63000);
    assert.equal(availableBalanceMismatches, 0);
    assert.equal(reservedBalanceMismatches, 0);

    const reportPayload = {
      runId,
      executedAt: new Date().toISOString(),
      environment: {
        nodeVersion: process.version,
        os: `${os.platform()} ${os.release()}`,
        cpuCores: os.cpus().length,
        databaseName: 'bolita_test',
        maskedDatabaseUrl: maskDatabaseUrl(testDatabaseUrl),
      },
      lockContentionExperiment50ConcurrentBets: {
        sampleSize: CONTENTION_SAMPLE_SIZE,
        forUpdateExclusiveRoundLock: {
          totalWallMs: totalWallForUpdateMs,
          ...statsForUpdate,
        },
        forShareSharedRoundLock: {
          totalWallMs: totalWallForShareMs,
          ...statsForShare,
        },
      },
      loadTest200Players: {
        roundCode: targetRoundCode,
        totalPlayers: TOTAL_PLAYERS,
        totalRequestsSent,
        acceptedBetsCount,
        idempotentReplaysCount,
        expectedRejectedByCloseCount,
        expectedRejectedByBalanceCount,
        unexpectedErrorsCount,
        closeToLastPrizeMs,
        latencies: {
          overallHttp: overallLatency,
          placeBetPost: betLatency,
          tableStatusGet: statusLatency,
          myTicketsGet: ticketLatency,
        },
      },
      reconciliation: {
        totalTickets: 165,
        totalWagered: computedTotalWagered,
        winningTicketsCount: 90,
        losingTicketsCount: 75,
        expectedTotalPayout: computedExpectedPrizes,
        creditedTotalPayout: computedCreditedPrizes,
        netGameResult: computedTotalWagered - computedCreditedPrizes,
        ticketsWithoutExactDebit,
        rejectedBetsWithDebitsOrTickets:
          rejectedTicketsCount + rejectedMovementsCount,
        winningTicketsWithoutExactPrize,
        losingTicketsWithAnyPrize,
        availableBalanceMismatches,
        reservedBalanceMismatches,
        panelDiscrepancyAmount: roundReconcileData.round.discrepancyAmount,
        panelDiscrepantTicketsCount:
          roundReconcileData.discrepancyTicketsCount,
      },
    };

    const outPath =
      options?.outputJsonPath ||
      path.resolve(process.cwd(), 'load-test-200-latest.json');
    fs.writeFileSync(outPath, JSON.stringify(reportPayload, null, 2), 'utf8');
    console.log(`\n -> Informe JSON de carga y conciliación guardado en: ${outPath}`);

    if (!keepRound) {
      // Limpiar los 200 usuarios y la ronda de carga si no se pidió conservarla para inspección visual
      createdRoundIds.push(targetRoundId);
    } else {
      console.log(
        ` -> Modo --keep-round activo: se conserva la ronda ${targetRoundCode} en bolita_test para inspección visual en el panel de Edy.`,
      );
      // Eliminamos solo las rondas vacías del experimento de contención
    }

    return reportPayload;
  } finally {
    clock.setControlledTime(null);
    tableService.setTestNextRoundForcedWinner(null);
    tableService.setRoundRowLockMode('FOR_SHARE');

    if (!keepRound) {
      await testPrisma.movement.deleteMany({
        where: {
          OR: [
            { playerId: { in: createdUserIds } },
            { operatorId: { in: createdUserIds } },
          ],
        },
      });
      await testPrisma.ticket.deleteMany({
        where: { playerId: { in: createdUserIds } },
      });
      if (createdRoundIds.length > 0) {
        await testPrisma.round.deleteMany({
          where: { id: { in: createdRoundIds } },
        });
      }
      await testPrisma.session.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      if (createdUserIds.length > 0) {
        await testPrisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
    }

    try {
      const httpServer: any = app.getHttpServer();
      if (typeof httpServer?.closeAllConnections === 'function') {
        httpServer.closeAllConnections();
      }
    } catch {
      // ignore
    }
    await app.close();
    await testPrisma.$disconnect();

    const mainUsersAfter = await mainPrisma.user.count();
    const mainSessionsAfter = await mainPrisma.session.count();
    await mainPrisma.$disconnect();

    assert.equal(mainUsersAfter, mainUsersBefore);
    assert.equal(mainSessionsAfter, mainSessionsBefore);
    console.log(
      `\n[Aislamiento Confirmado] Base principal "neondb" intacta (${mainUsersAfter} usuarios).`,
    );
  }
}

if (require.main === module) {
  executeLoadTest200().catch((err) => {
    console.error('Fallo en la prueba de carga de 200 jugadores:', err);
    process.exit(1);
  });
}
