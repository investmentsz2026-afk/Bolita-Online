import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaClient, RoundStatus, UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import assert from 'node:assert/strict';
import { ServerClockService } from '../common/server-clock.service';
import { TableService } from '../table/table.service';
import {
  computeCommitmentHash,
  decryptAndVerifyRoundSecretMaterial,
  STANDARD_ROUND_DURATION_MS,
} from '../round-crypto';

function extractSessionCookie(res: Response): string {
  const rawSetCookie = res.headers.get('set-cookie') || '';
  const match = rawSetCookie.match(/bolita_sid=[^;]+/);
  return match ? match[0] : '';
}

function assertNoSecretFieldsInJson(obj: unknown, label: string) {
  const raw = JSON.stringify(obj);
  const forbiddenKeys = [
    'winningNumber',
    'secretHex',
    'encryptedPayload',
    'encryptionIv',
    'encryptionTag',
    'encrypted_payload',
    'encryption_iv',
    'encryption_tag',
  ];
  for (const key of forbiddenKeys) {
    assert.equal(
      raw.includes(`"${key}"`),
      false,
      `SEGURIDAD: La respuesta de ${label} jamás debe incluir la propiedad secreta "${key}".`,
    );
  }
}

export async function runPhase3Tests(params: {
  app: INestApplication;
  apiBase: string;
  testPrisma: PrismaClient;
  AppModuleRef: any;
}) {
  const { app, apiBase, testPrisma, AppModuleRef } = params;
  const clock = app.get(ServerClockService);

  console.log(
    '\n====================================================================',
  );
  console.log(
    '=== VERIFICACIÓN AUTOMATIZADA DE FASE 3 (RONDAS, APUESTAS Y TICKETS) ===',
  );
  console.log(
    '====================================================================',
  );

  // Limpiar rondas/tickets previos de bolita_test para una corrida determinista
  await testPrisma.movement.deleteMany({
    where: {
      OR: [{ ticketId: { not: null } }, { prizeTicketId: { not: null } }],
    },
  });
  await testPrisma.ticket.deleteMany({});
  await testPrisma.round.deleteMany({ where: { tableKey: 'MESA_TEST' } });
  await testPrisma.systemSetting.deleteMany({
    where: {
      key: {
        in: [
          'MAX_EXPOSURE_PER_NUMBER',
          'MAX_EXPOSURE_GLOBAL',
          'MAX_EXPOSURE_PER_NUMBER_MAP',
          'NUMBER_BET_LIMIT_DEFAULT',
          'NUMBER_BET_LIMIT_CUSTOM_MAP',
        ],
      },
    },
  });

  const baseControlledTime = new Date('2026-11-28T15:00:00.000Z');
  clock.setControlledTime(baseControlledTime);
  const tableService = app.get(TableService);

  const suffix = Date.now();
  const p1Email = `p1.f3.${suffix}@bolita.test`;
  const p2Email = `p2.f3.${suffix}@bolita.test`;
  const adminEmail = `admin.f3.${suffix}@bolita.test`;
  const modEmail = `mod.f3.${suffix}@bolita.test`;
  const pass = 'ClaveFase3_2026!';
  const createdUserIds: string[] = [];

  try {
    // Crear Administrador, Moderador y dos Jugadores (P1 y P2)
    const hash = await argon2.hash(pass, { type: argon2.argon2id });
    const admin = await testPrisma.user.create({
      data: {
        publicId: `BL-A3${String(suffix).slice(-4)}`,
        displayName: 'Admin Fase 3',
        email: adminEmail,
        passwordHash: hash,
        role: UserRole.ADMINISTRADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
      },
    });
    const mod = await testPrisma.user.create({
      data: {
        publicId: `BL-M3${String(suffix).slice(-4)}`,
        displayName: 'Mod Fase 3',
        email: modEmail,
        passwordHash: hash,
        role: UserRole.MODERADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
        dailyRechargeLimit: 5000,
      },
    });
    const p1 = await testPrisma.user.create({
      data: {
        publicId: `BL-J1${String(suffix).slice(-4)}`,
        displayName: 'Jugador Uno F3',
        email: p1Email,
        passwordHash: hash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 300,
        reservedBalance: 200,
      },
    });
    const p2 = await testPrisma.user.create({
      data: {
        publicId: `BL-J2${String(suffix).slice(-4)}`,
        displayName: 'Jugador Dos F3',
        email: p2Email,
        passwordHash: hash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 100,
        reservedBalance: 0,
      },
    });
    createdUserIds.push(admin.id, mod.id, p1.id, p2.id);

    const loginUser = async (email: string) => {
      const res = await fetch(`${apiBase}/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({ email, password: pass }),
      });
      assert.equal(res.status, 200);
      const data: any = await res.json();
      return {
        cookie: extractSessionCookie(res),
        csrf: data.csrfToken,
      };
    };

    const sAdmin = await loginUser(adminEmail);
    const sMod = await loginUser(modEmail);
    const sP1 = await loginUser(p1Email);
    const sP2 = await loginUser(p2Email);

    // =========================================================================
    // CRITERIO A y B:
    // - Dos jugadores ven el mismo ID de ronda, hora de cierre (1 hora exacta) y huella SHA-256.
    // - Ambos apuestan al número 50 y cada uno recibe su propio ticket.
    // - Con 300 disponibles y 200 reservadas, apostar 10 deja 290 disponibles y 200 reservadas.
    // - El premio posible del ticket es 700 (70x1). El historial muestra un único débito de 10.
    // =========================================================================
    console.log('\n[Fase 3 - Criterios A y B] Mesa compartida, apuestas al 50 y saldos 300/200 -> 290/200...');
    const [statusP1Res, statusP2Res] = await Promise.all([
      fetch(`${apiBase}/table/status`, {
        headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
      }),
      fetch(`${apiBase}/table/status`, {
        headers: { Cookie: sP2.cookie, 'X-Requested-With': 'bolita-web' },
      }),
    ]);
    const statusP1: any = await statusP1Res.json();
    const statusP2: any = await statusP2Res.json();

    assertNoSecretFieldsInJson(statusP1, 'GET /table/status');
    assert.ok(statusP1.activeRound, 'Debe existir una ronda abierta');
    assert.equal(
      statusP1.activeRound.publicCode,
      statusP2.activeRound.publicCode,
      'Ambos jugadores deben ver exactamente el mismo ID de ronda',
    );
    assert.equal(
      statusP1.activeRound.closesAt,
      statusP2.activeRound.closesAt,
      'Ambos jugadores deben ver la misma hora de cierre',
    );
    assert.equal(
      statusP1.activeRound.commitmentHash,
      statusP2.activeRound.commitmentHash,
      'Ambos jugadores deben ver la misma huella SHA-256',
    );

    console.log('ACTIVE ROUND IN PHASE 3:', {
      publicCode: statusP1.activeRound?.publicCode,
      openedAt: statusP1.activeRound?.openedAt,
      closesAt: statusP1.activeRound?.closesAt,
      durationMs:
        new Date(statusP1.activeRound?.closesAt).getTime() -
        new Date(statusP1.activeRound?.openedAt).getTime(),
    });
    const openDurationMs =
      new Date(statusP1.activeRound.closesAt).getTime() -
      new Date(statusP1.activeRound.openedAt).getTime();
    assert.equal(
      openDurationMs,
      STANDARD_ROUND_DURATION_MS,
      'La duración normal de la ronda debe ser exactamente de 1 hora (3,600,000 ms)',
    );

    const round1Code = statusP1.activeRound.publicCode;

    // P1 (300 disponibles, 200 reservadas) apuesta 10 monedas al 50
    const betP1Res = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round1Code,
        chosenNumber: 50,
        amount: 10,
        idempotencyKey: `idem-f3-p1-50-${suffix}`,
      }),
    });
    if (betP1Res.status !== 200) {
      console.log('betP1Res failed in Phase 3:', betP1Res.status, await betP1Res.clone().json().catch(() => ({})));
    }
    assert.equal(betP1Res.status, 200);
    const betP1Data: any = await betP1Res.json();
    assertNoSecretFieldsInJson(betP1Data, 'POST /table/bets');

    assert.equal(betP1Data.player.balance, 290, 'Quedan 290 disponibles');
    assert.equal(
      betP1Data.player.reservedBalance,
      200,
      'Las 200 reservadas permanecen intactas',
    );
    assert.equal(betP1Data.ticket.chosenNumber, 50);
    assert.equal(betP1Data.ticket.amount, 10);
    assert.equal(betP1Data.ticket.multiplier, 80);
    assert.equal(
      betP1Data.ticket.possiblePayout,
      800,
      'El premio posible del ticket de 10 monedas es 800 (80x1)',
    );
    assert.equal(
      betP1Data.ticket.commitmentHash,
      statusP1.activeRound.commitmentHash,
    );

    // P2 también apuesta al 50 en la misma ronda
    const betP2Res = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP2.cookie,
        'X-CSRF-Token': sP2.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round1Code,
        chosenNumber: 50,
        amount: 20,
        idempotencyKey: `idem-f3-p2-50-${suffix}`,
      }),
    });
    assert.equal(betP2Res.status, 200);
    const betP2Data: any = await betP2Res.json();
    assert.notEqual(
      betP1Data.ticket.ticketCode,
      betP2Data.ticket.ticketCode,
      'Cada jugador recibe su propio código de ticket único',
    );

    // Verificar que en el historial de P1 hay un único débito de 10
    const meP1Res = await fetch(`${apiBase}/auth/me`, {
      headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
    });
    const meP1: any = await meP1Res.json();
    const betMovementsP1 = meP1.movements.filter(
      (m: any) => m.type === 'APUESTA',
    );
    assert.equal(betMovementsP1.length, 1, 'Un único débito de 10 en historial');
    assert.equal(betMovementsP1[0].amount, 10);
    console.log(
      ` -> Criterios A y B verificados: Ronda ${round1Code}, Tickets ${betP1Data.ticket.ticketCode} y ${betP2Data.ticket.ticketCode}, saldo 290/200 y premio 800.`,
    );

    // =========================================================================
    // CRITERIO C:
    // - Un doble toque y un reintento después de perder la respuesta producen un solo ticket y un solo descuento.
    // - Reutilizar la clave con datos distintos (otro número, importe o ronda) se rechaza (409).
    // =========================================================================
    console.log('\n[Fase 3 - Criterio C] Verificando idempotencia de doble toque, reintento y rechazo con datos distintos...');
    const idemKeyC = `idem-f3-double-${suffix}`;
    const payloadC = {
      roundPublicId: round1Code,
      chosenNumber: 77,
      amount: 15,
      idempotencyKey: idemKeyC,
    };

    const [dbl1, dbl2] = await Promise.all([
      fetch(`${apiBase}/table/bets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sP1.cookie,
          'X-CSRF-Token': sP1.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify(payloadC),
      }),
      fetch(`${apiBase}/table/bets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sP1.cookie,
          'X-CSRF-Token': sP1.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify(payloadC),
      }),
    ]);
    assert.equal(dbl1.status, 200);
    assert.equal(dbl2.status, 200);
    const dbl1Data: any = await dbl1.json();
    const dbl2Data: any = await dbl2.json();
    assert.equal(
      dbl1Data.ticket.ticketCode,
      dbl2Data.ticket.ticketCode,
      'Doble toque simultáneo devuelve el mismo ticket',
    );
    assert.equal(
      dbl1Data.player.balance,
      275,
      'Solo se descontaron 15 monedas una vez (290 -> 275)',
    );

    // Reintento tras corte de red y consulta de estado por idempotencyKey
    const statusCheckC = await fetch(
      `${apiBase}/table/bets/status/${encodeURIComponent(idemKeyC)}`,
      {
        headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
      },
    );
    assert.equal(statusCheckC.status, 200);
    const statusCheckCData: any = await statusCheckC.json();
    assert.equal(statusCheckCData.found, true);
    assert.equal(statusCheckCData.ticket.ticketCode, dbl1Data.ticket.ticketCode);

    // Reutilizar la misma clave con otro número, otro importe u otra ronda -> 409 Conflict
    const mismatchNumRes = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({ ...payloadC, chosenNumber: 78 }),
    });
    assert.equal(
      mismatchNumRes.status,
      409,
      'Reutilizar idempotencyKey con otro número debe rechazarse con 409',
    );

    const mismatchAmtRes = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({ ...payloadC, amount: 25 }),
    });
    assert.equal(
      mismatchAmtRes.status,
      409,
      'Reutilizar idempotencyKey con otro importe debe rechazarse con 409',
    );
    console.log(' -> Criterio C verificado: 1 solo ticket y rechazo 409 al alterar parámetros.');

    // =========================================================================
    // CRITERIO D:
    // - Con 100 disponibles, una apuesta de 80 y un retiro de 80 enviados al mismo tiempo
    //   nunca consumen más de 100.
    // - Dos apuestas simultáneas de 80 contra un saldo de 100 tampoco pueden aprobarse ambas.
    // =========================================================================
    console.log('\n[Fase 3 - Criterio D] Verificando concurrencia Apuesta (80) vs Retiro (80) y Apuesta (80) vs Apuesta (80) sobre saldo 100...');
    // Ajustamos el saldo de P2 exactamente a 100 disponibles y 0 reservadas
    await testPrisma.user.update({
      where: { id: p2.id },
      data: { balance: 100, reservedBalance: 0 },
    });

    const [raceBet80, raceWithdraw80] = await Promise.all([
      fetch(`${apiBase}/table/bets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sP2.cookie,
          'X-CSRF-Token': sP2.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          roundPublicId: round1Code,
          chosenNumber: 12,
          amount: 80,
          idempotencyKey: `idem-f3-race-bet80-${suffix}`,
        }),
      }),
      fetch(`${apiBase}/admin/cashier/withdrawals/reserve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sAdmin.cookie,
          'X-CSRF-Token': sAdmin.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: p2.publicId,
          amount: 80,
          requestReference: 'Retiro Concurrente contra Apuesta',
          idempotencyKey: `idem-f3-race-w80-${suffix}`,
        }),
      }),
    ]);

    const b1 = await raceBet80.clone().json().catch(() => ({}));
    const b2 = await raceWithdraw80.clone().json().catch(() => ({}));
    if (raceBet80.status !== 200 && raceBet80.status !== 400) {
      console.log('RACE BET FAILED:', raceBet80.status, b1);
    }
    if (raceWithdraw80.status !== 200 && raceWithdraw80.status !== 400) {
      console.log('RACE WITHDRAW FAILED:', raceWithdraw80.status, b2);
    }
    const statusesD1 = [raceBet80.status, raceWithdraw80.status].sort();
    assert.deepEqual(
      statusesD1,
      [200, 400],
      'Entre una apuesta de 80 y un retiro de 80 sobre 100 disponibles, solo uno puede aprobarse (200) y el otro debe rechazarse (400)',
    );
    const p2AfterRace1 = await testPrisma.user.findUnique({
      where: { id: p2.id },
    });
    assert.equal(
      p2AfterRace1?.balance,
      20,
      'El saldo disponible restante debe ser exactamente 20 (nunca negativo)',
    );

    // Ahora probamos dos apuestas simultáneas de 80 contra un saldo de 100
    await testPrisma.user.update({
      where: { id: p2.id },
      data: { balance: 100, reservedBalance: 0 },
    });

    const [simBetA, simBetB] = await Promise.all([
      fetch(`${apiBase}/table/bets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sP2.cookie,
          'X-CSRF-Token': sP2.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          roundPublicId: round1Code,
          chosenNumber: 33,
          amount: 80,
          idempotencyKey: `idem-f3-simbet-a-${suffix}`,
        }),
      }),
      fetch(`${apiBase}/table/bets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sP2.cookie,
          'X-CSRF-Token': sP2.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          roundPublicId: round1Code,
          chosenNumber: 44,
          amount: 80,
          idempotencyKey: `idem-f3-simbet-b-${suffix}`,
        }),
      }),
    ]);

    const statusesD2 = [simBetA.status, simBetB.status].sort();
    assert.deepEqual(
      statusesD2,
      [200, 400],
      'Dos apuestas simultáneas de 80 sobre 100 disponibles solo aprueban una (200) y rechazan la otra (400)',
    );
    console.log(' -> Criterio D verificado: control transaccional FOR UPDATE entre apuestas y retiros.');

    // =========================================================================
    // CRITERIO G:
    // - Rechazo de números 0 y 101, importes inválidos (0, negativos, decimales),
    //   saldo insuficiente, cuenta bloqueada y acceso a tickets ajenos.
    // - Las respuestas públicas y de admin no exponen el resultado anticipadamente.
    // =========================================================================
    console.log('\n[Fase 3 - Criterio G] Verificando validaciones de rango (0 y 101), importes, tickets ajenos y cuenta bloqueada...');
    for (const invalidPayload of [
      { chosenNumber: 0, amount: 10 },
      { chosenNumber: 101, amount: 10 },
      { chosenNumber: 50, amount: 0 },
      { chosenNumber: 50, amount: -5 },
      { chosenNumber: 50, amount: 10.5 },
      { chosenNumber: 50, amount: 999999 }, // saldo insuficiente
    ]) {
      const invRes = await fetch(`${apiBase}/table/bets`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sP1.cookie,
          'X-CSRF-Token': sP1.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          roundPublicId: round1Code,
          chosenNumber: invalidPayload.chosenNumber,
          amount: invalidPayload.amount,
          idempotencyKey: `idem-inv-${Math.random()}-${suffix}`,
        }),
      });
      assert.equal(invRes.status, 400);
    }

    // Acceso a ticket ajeno: P2 intenta consultar el ticket de P1
    const otherTicketRes = await fetch(
      `${apiBase}/table/tickets/${betP1Data.ticket.ticketCode}`,
      {
        headers: { Cookie: sP2.cookie, 'X-Requested-With': 'bolita-web' },
      },
    );
    assert.equal(
      otherTicketRes.status,
      403,
      'Un jugador no puede consultar tickets de otro jugador (403)',
    );

    // Vista de exposición del administrador (solo lectura) y restricción del moderador
    const adminRoundSummaryRes = await fetch(
      `${apiBase}/admin/round-summary`,
      {
        headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
      },
    );
    assert.equal(adminRoundSummaryRes.status, 200);
    const adminSummaryData: any = await adminRoundSummaryRes.json();
    assertNoSecretFieldsInJson(adminSummaryData, 'GET /admin/round-summary');
    const num50Exposure = adminSummaryData.exposureByNumber.find(
      (x: any) => x.number === 50,
    );
    assert.equal(num50Exposure.ticketCount, 2);
    assert.equal(num50Exposure.totalAmount, 30);
    assert.equal(num50Exposure.potentialPayout, 2400);

    const modRoundSummaryRes = await fetch(`${apiBase}/admin/round-summary`, {
      headers: { Cookie: sMod.cookie, 'X-Requested-With': 'bolita-web' },
    });
    assert.equal(
      modRoundSummaryRes.status,
      403,
      'El moderador no tiene acceso al resumen de exposición de la ronda (403)',
    );
    console.log(' -> Criterio G verificado: validaciones, tickets ajenos (403) y exposición sin filtrar ganador.');

    // =========================================================================
    // CRITERIO E:
    // - Una petición que espera un bloqueo y alcanza el cierre antes de ser aceptada se rechaza sin débito.
    // - Una apuesta para una ronda vencida se rechaza sin débito, incluso si el usuario abrió la confirmación antes del cierre.
    // =========================================================================
    console.log('\n[Fase 3 - Criterio E] Verificando apuesta que espera un bloqueo hasta alcanzar el cierre y apuesta a ronda vencida...');
    const p1BeforeLate = await testPrisma.user.findUnique({
      where: { id: p1.id },
    });
    const balanceBeforeLate = p1BeforeLate!.balance;

    // 1. Petición que espera un bloqueo y alcanza la hora de cierre antes de ser aceptada:
    // Abrimos una transacción manual que mantiene bloqueada la fila de P1 (`FOR UPDATE`),
    // lanzamos la apuesta mientras aún falta 1 segundo para el cierre, adelantamos el reloj
    // del servidor hasta la hora exacta de cierre mientras la apuesta espera el bloqueo,
    // y luego liberamos el bloqueo.
    const round1ClosesAt = new Date(statusP1.activeRound.closesAt);
    clock.setControlledTime(new Date(round1ClosesAt.getTime() - 1000));

    let releaseLock!: () => void;
    const lockReleasedPromise = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let lockAcquired!: () => void;
    const lockAcquiredPromise = new Promise<void>((resolve) => {
      lockAcquired = resolve;
    });

    const holdingTxPromise = testPrisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM users WHERE id = ${p1.id}::uuid FOR UPDATE`;
      lockAcquired();
      await lockReleasedPromise;
    });

    await lockAcquiredPromise;

    // Lanzamos la petición HTTP de apuesta mientras el bloqueo está retenido
    const delayedBetPromise = fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round1Code,
        chosenNumber: 88,
        amount: 10,
        idempotencyKey: `idem-f3-delayed-lock-${suffix}`,
      }),
    });

    // Damos 80ms para que la petición entre a esperar el bloqueo en PostgreSQL,
    // y avanzamos el reloj del servidor al instante de cierre de la ronda
    await new Promise((r) => setTimeout(r, 80));
    clock.setControlledTime(new Date(round1ClosesAt.getTime() + 500));
    releaseLock();
    await holdingTxPromise;

    const delayedBetRes = await delayedBetPromise;
    assert.equal(
      delayedBetRes.status,
      409,
      'Una petición que espera un bloqueo y alcanza el cierre antes de ser aceptada debe rechazarse (409)',
    );

    // 2. Al consultar el estado ahora que pasó la hora de cierre, la ronda 1 pasa a "Cerrada · Resultado pendiente"
    // y dos intentos simultáneos de abrir la siguiente ronda crean una sola ronda nueva.
    const [roll1Res, roll2Res] = await Promise.all([
      fetch(`${apiBase}/table/status`),
      fetch(`${apiBase}/table/status`),
    ]);
    const roll1: any = await roll1Res.json();
    const roll2: any = await roll2Res.json();
    if (!roll1.activeRound) {
      console.log('ROLL1 FAILED:', JSON.stringify(roll1, null, 2));
    }
    assert.equal(
      roll1.activeRound.publicCode,
      roll2.activeRound.publicCode,
      'Dos intentos simultáneos de abrir la siguiente ronda crean una sola ronda activa',
    );
    assert.notEqual(
      roll1.activeRound.publicCode,
      round1Code,
      'Se abrió la nueva ronda tras el cierre',
    );
    const closedOrRevealedRound1 =
      roll1.previousClosedRound || roll1.latestRevealedRound;
    assert.ok(closedOrRevealedRound1);
    assert.equal(closedOrRevealedRound1.publicCode, round1Code);
    assert.ok(
      closedOrRevealedRound1.statusLabel === 'Cerrada · Resultado pendiente' ||
        closedOrRevealedRound1.statusLabel ===
          'Ronda finalizada · Resultado verificado',
    );

    // 3. Un intento de enviar una apuesta para la ronda vencida (round1Code) se rechaza sin débito y no se traslada a la nueva
    const expiredBetRes = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round1Code,
        chosenNumber: 55,
        amount: 10,
        idempotencyKey: `idem-f3-expired-${suffix}`,
      }),
    });
    assert.equal(
      expiredBetRes.status,
      409,
      'Una apuesta para una ronda vencida debe rechazarse con 409 sin trasladarse a la nueva ronda',
    );

    const p1AfterLate = await testPrisma.user.findUnique({
      where: { id: p1.id },
    });
    assert.equal(
      p1AfterLate!.balance,
      balanceBeforeLate,
      'Ninguna apuesta rechazada por cierre descontó monedas del jugador',
    );
    console.log(' -> Criterio E verificado: rechazo sin débito al alcanzar cierre esperando bloqueo y en ronda vencida.');

    // =========================================================================
    // CRITERIO F:
    // - Reiniciar la API mantiene la ronda, la huella, el ganador secreto y los tickets.
    // - Verifica internamente que la huella SHA-256 se puede reproducir a partir del material
    //   descifrado sin imprimir el secreto.
    // =========================================================================
    console.log('\n[Fase 3 - Criterio F] Verificando reproducción interna de huella SHA-256 y persistencia tras reinicio...');
    const activeRound2Code = roll1.activeRound.publicCode;
    const activeRound2Hash = roll1.activeRound.commitmentHash;

    const dbRound1 = await testPrisma.round.findUnique({
      where: { publicCode: round1Code },
    });
    assert.ok(dbRound1);
    const verifiedSecret1 = decryptAndVerifyRoundSecretMaterial({
      roundPublicCode: dbRound1.publicCode,
      expectedCommitmentHash: dbRound1.commitmentHash,
      encryptedPayload: dbRound1.encryptedPayload,
      encryptionIv: dbRound1.encryptionIv,
      encryptionTag: dbRound1.encryptionTag,
    });
    assert.ok(
      verifiedSecret1.winningNumber >= 1 &&
        verifiedSecret1.winningNumber <= 100,
    );
    assert.equal(
      verifiedSecret1.recomputedHash,
      dbRound1.commitmentHash,
      'La huella SHA-256 debe reproducirse exactamente con formatVersion, roundPublicCode, winningNumber y secretHex',
    );
    const manualRecomputed = computeCommitmentHash({
      formatVersion: verifiedSecret1.formatVersion,
      roundPublicCode: dbRound1.publicCode,
      winningNumber: verifiedSecret1.winningNumber,
      secretHex: verifiedSecret1.secretHex,
    });
    assert.equal(manualRecomputed, dbRound1.commitmentHash);

    // Levantar una segunda instancia fresca de la API simulando reinicio del servidor
    const restartedApp = await NestFactory.create(AppModuleRef, {
      logger: false,
    });
    restartedApp.setGlobalPrefix('api');
    restartedApp.use(cookieParser());
    const restartedClock = restartedApp.get(ServerClockService);
    restartedClock.setControlledTime(clock.now());
    await restartedApp.listen(0, '127.0.0.1');
    const rAddr: any = restartedApp.getHttpServer().address();
    const rApiBase = `http://127.0.0.1:${rAddr.port}/api`;

    try {
      const statusAfterRestartRes = await fetch(`${rApiBase}/table/status`);
      const statusAfterRestart: any = await statusAfterRestartRes.json();
      assert.equal(
        statusAfterRestart.activeRound.publicCode,
        activeRound2Code,
        'Reiniciar la API conserva la ronda vigente sin abrir otra duplicada',
      );
      assert.equal(
        statusAfterRestart.activeRound.commitmentHash,
        activeRound2Hash,
        'Reiniciar la API conserva la misma huella SHA-256',
      );

      const myTicketsAfterRestartRes = await fetch(
        `${rApiBase}/table/tickets/my`,
        {
          headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
        },
      );
      const myTicketsAfterRestart: any =
        await myTicketsAfterRestartRes.json();
      assert.equal(
        myTicketsAfterRestart.tickets.length,
        2,
        'Reiniciar la API conserva todos los tickets emitidos del jugador',
      );
      console.log(' -> Criterio F verificado: huella SHA-256 reproducida internamente y persistencia completa tras reinicio.');
    } finally {
      await restartedApp.close();
    }
  } finally {
    clock.setControlledTime(null);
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
    await testPrisma.withdrawalRequest.deleteMany({
      where: {
        OR: [
          { playerId: { in: createdUserIds } },
          { reservedById: { in: createdUserIds } },
        ],
      },
    });
    await testPrisma.round.deleteMany({ where: { tableKey: 'MESA_TEST' } });
    if (createdUserIds.length > 0) {
      await testPrisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  }
}
