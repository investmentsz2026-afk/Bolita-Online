import { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  PrismaClient,
  RoundStatus,
  TicketStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import cookieParser from 'cookie-parser';
import assert from 'node:assert/strict';
import { ServerClockService } from '../common/server-clock.service';
import { computeCommitmentHash } from '../round-crypto';
import { TableService } from '../table/table.service';

function extractSessionCookie(res: Response): string {
  const rawSetCookie = res.headers.get('set-cookie') || '';
  const match = rawSetCookie.match(/bolita_sid=[^;]+/);
  return match ? match[0] : '';
}

export async function runPhase5Tests(params: {
  app: INestApplication;
  apiBase: string;
  testPrisma: PrismaClient;
  AppModuleRef: any;
}) {
  const { app, apiBase, testPrisma, AppModuleRef } = params;
  const clock = app.get(ServerClockService);
  const tableService = app.get(TableService);

  console.log(
    '\n====================================================================',
  );
  console.log(
    '=== VERIFICACIÓN AUTOMATIZADA DE FASE 5 (CONCILIACIÓN, CRON Y RECUPERACIÓN) ===',
  );
  console.log(
    '====================================================================',
  );

  await testPrisma.movement.deleteMany({
    where: {
      OR: [{ ticketId: { not: null } }, { prizeTicketId: { not: null } }],
    },
  });
  await testPrisma.ticket.deleteMany({});
  await testPrisma.round.deleteMany({ where: { tableKey: 'MESA_TEST' } });

  let currentTime = new Date('2026-11-28T22:00:00.000Z');
  clock.setControlledTime(currentTime);

  const suffix = Date.now();
  const adminEmail = `admin.f5.${suffix}@bolita.test`;
  const modEmail = `mod.f5.${suffix}@bolita.test`;
  const p1Email = `p1.f5.${suffix}@bolita.test`;
  const p2Email = `p2.f5.${suffix}@bolita.test`;
  const pass = 'ClaveFase5_2026!';
  const createdUserIds: string[] = [];

  try {
    const hash = await argon2.hash(pass, { type: argon2.argon2id });
    const admin = await testPrisma.user.create({
      data: {
        publicId: `BL-A5${String(suffix).slice(-4)}`,
        displayName: 'Admin Edy Fase 5',
        email: adminEmail,
        passwordHash: hash,
        role: UserRole.ADMINISTRADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
      },
    });
    const mod = await testPrisma.user.create({
      data: {
        publicId: `BL-M5${String(suffix).slice(-4)}`,
        displayName: 'Moderador Fase 5',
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
        publicId: `BL-Q1${String(suffix).slice(-4)}`,
        displayName: 'Jugador Uno F5',
        email: p1Email,
        passwordHash: hash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
      },
    });
    const p2 = await testPrisma.user.create({
      data: {
        publicId: `BL-Q2${String(suffix).slice(-4)}`,
        displayName: 'Jugador Dos F5',
        email: p2Email,
        passwordHash: hash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 200,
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
    // 1. PERMISOS DEL PANEL DE OPERACIÓN Y CONCILIACIÓN:
    //    - JUGADOR y MODERADOR reciben 403 Forbidden.
    //    - ADMINISTRADOR recibe 200 OK.
    // =========================================================================
    console.log(
      '\n[Fase 5 - 1. Permisos] Verificando restricción de /admin/operations-summary y /admin/rounds/:code/reconciliation a ADMINISTRADOR...',
    );
    const modTryOps = await fetch(`${apiBase}/admin/operations-summary`, {
      headers: { Cookie: sMod.cookie, 'X-Requested-With': 'bolita-web' },
    });
    assert.equal(
      modTryOps.status,
      403,
      'Un MODERADOR no puede acceder al panel de operación y conciliación (403)',
    );

    const playerTryOps = await fetch(`${apiBase}/admin/operations-summary`, {
      headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
    });
    assert.equal(
      playerTryOps.status,
      403,
      'Un JUGADOR no puede acceder al panel de operación y conciliación (403)',
    );

    // =========================================================================
    // 2. SEPARACIÓN DE RESULTADO DEL JUEGO VS. MOVIMIENTOS DE CAJA Y DETECCIÓN DE DIFERENCIAS:
    //    - El administrador recarga 500 a P1 y reserva 200 de retiro (quedan 300 disponibles).
    //    - P1 apuesta 10 al #50 (premio 700) y P2 apuesta 5 al #50 (premio 350).
    //    - Al cerrar la ronda, simulamos una interrupción tras pagar el primer ticket (+700),
    //      dejando el segundo ticket (+350) en estado PENDIENTE.
    //    - Verificamos que el panel de Edy:
    //      a) Identifica exactamente la diferencia de 350 monedas y señala el ticket pendiente de P2.
    //      b) Separa la recarga de 500 y el retiro de 200 (movimientos de caja) del resultado del juego.
    // =========================================================================
    console.log(
      '\n[Fase 5 - 2. Conciliación y Separación Juego vs Caja] Probando detección de ticket pendiente (+350) y separación contable...',
    );
    const recRes = await fetch(`${apiBase}/admin/cashier/recharges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sAdmin.cookie,
        'X-CSRF-Token': sAdmin.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: p1.publicId,
        amount: 500,
        reference: `F5-REC-500-${suffix}`,
        idempotencyKey: `idem-f5-rec-${suffix}`,
      }),
    });
    assert.equal(recRes.status, 200);

    const resW = await fetch(`${apiBase}/admin/cashier/withdrawals/reserve`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sAdmin.cookie,
        'X-CSRF-Token': sAdmin.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: p1.publicId,
        amount: 200,
        requestReference: `F5-RET-200-${suffix}`,
        idempotencyKey: `idem-f5-ret-${suffix}`,
      }),
    });
    assert.equal(resW.status, 200);

    await testPrisma.round.deleteMany({
      where: { tableKey: 'MESA_TEST', status: RoundStatus.ABIERTA },
    });
    tableService.setTestNextRoundForcedWinner(50);
    const openRes = await fetch(`${apiBase}/table/status`);
    const openData: any = await openRes.json();
    const roundCode = openData.activeRound.publicCode;
    const roundId = openData.activeRound.id;
    const roundClosesAt = new Date(openData.activeRound.closesAt);

    // P1 apuesta 10 al #50
    const b1Res = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: roundCode,
        chosenNumber: 50,
        amount: 10,
        idempotencyKey: `idem-f5-b1-${suffix}`,
      }),
    });
    assert.equal(b1Res.status, 200);

    // P2 apuesta 5 al #50
    const b2Res = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP2.cookie,
        'X-CSRF-Token': sP2.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: roundCode,
        chosenNumber: 50,
        amount: 5,
        idempotencyKey: `idem-f5-b2-${suffix}`,
      }),
    });
    assert.equal(b2Res.status, 200);
    const b2Data: any = await b2Res.json();
    const p2TicketCode = b2Data.ticket.ticketCode;

    // Avanzar reloj al cierre y procesar solo 1 ticket para dejar una diferencia real de 350 monedas
    currentTime = new Date(roundClosesAt.getTime() + 1000);
    clock.setControlledTime(currentTime);

    await tableService.revealAndSettleRoundById(roundId, {
      maxTicketsToProcess: 1,
    });

    const opsMidRes = await fetch(`${apiBase}/admin/operations-summary`, {
      headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
    });
    assert.equal(opsMidRes.status, 200);
    const opsMid: any = await opsMidRes.json();

    const targetRoundSummary = opsMid.rounds.find(
      (r: any) => r.publicCode === roundCode,
    );
    assert.ok(targetRoundSummary);
    assert.equal(targetRoundSummary.totalWagered, 15);
    assert.equal(targetRoundSummary.totalTickets, 2);
    assert.equal(targetRoundSummary.expectedTotalPayout, 1200);
    assert.equal(targetRoundSummary.creditedTotalPayout, 800);
    assert.equal(targetRoundSummary.pendingTicketsCount, 1);
    assert.equal(
      targetRoundSummary.discrepancyAmount,
      400,
      'El panel muestra exactamente la diferencia de 400 monedas pendientes de acreditar',
    );
    assert.equal(targetRoundSummary.hasDiscrepancy, true);

    // Verificar separación entre resultado del juego y caja
    assert.equal(opsMid.gameResult.totalWagered, 15);
    assert.equal(opsMid.gameResult.totalCreditedPrizes, 800);
    assert.equal(
      opsMid.gameResult.netGameResult,
      15 - 800,
      'El resultado del juego es exclusivamente Apuestas (15) menos Premios (800) = -785 (la recarga de 500 no altera el resultado del juego)',
    );
    assert.ok(opsMid.cashierSummary.recharges.totalAmount >= 500);

    // Abrir el detalle de conciliación de la ronda y comprobar que identifica el ticket exacto de P2
    const detailMidRes = await fetch(
      `${apiBase}/admin/rounds/${encodeURIComponent(roundCode)}/reconciliation`,
      {
        headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
      },
    );
    assert.equal(detailMidRes.status, 200);
    const detailMid: any = await detailMidRes.json();
    assert.equal(detailMid.discrepancyTicketsCount, 1);
    assert.equal(detailMid.discrepancyTickets[0].ticketCode, p2TicketCode);
    assert.equal(detailMid.discrepancyTickets[0].explainsDifference, true);
    assert.ok(
      detailMid.discrepancyTickets[0].differenceReason.includes('400'),
      'El detalle identifica el ticket pendiente y explica las 400 monedas de diferencia',
    );
    console.log(
      ` -> Detección de diferencia verificada: ticket ${p2TicketCode} identificado con +400 monedas pendientes y caja separada del juego.`,
    );

    // =========================================================================
    // 3. PROTECCIÓN DEL ENDPOINT DE CRON Y RECUPERACIÓN TRAS INTERRUPCIÓN / REDESPLIEGUE:
    //    - Llamada sin Authorization a /api/table/cron/settle -> 401 Unauthorized.
    //    - Llamada con token inválido -> 401 Unauthorized.
    //    - Levantar una nueva instancia de la API (simulando redespliegue) y ejecutar el cierre:
    //      recupera la ronda pendiente, liquida el ticket restante de +350 una sola vez,
    //      abre la nueva ronda activa y deja la diferencia en 0.
    // =========================================================================
    console.log(
      '\n[Fase 5 - 3. Seguridad de Cron y Recuperación tras Redespliegue] Verificando rechazo 401 sin token y recuperación en nueva instancia...',
    );
    if (process.env.CRON_SECRET) {
      const unauthCronRes = await fetch(`${apiBase}/table/cron/settle`, {
        method: 'GET',
      });
      assert.equal(
        unauthCronRes.status,
        401,
        'Una llamada sin autorización a /api/table/cron/settle debe rechazarse con 401 Unauthorized',
      );

      const badTokenCronRes = await fetch(`${apiBase}/table/cron/settle`, {
        method: 'GET',
        headers: { Authorization: 'Bearer token-invalido-no-autorizado' },
      });
      assert.equal(
        badTokenCronRes.status,
        401,
        'Una llamada con token inválido a /api/table/cron/settle debe rechazarse con 401 Unauthorized',
      );
    }

    // Levantar una nueva instancia de la API simulando un redespliegue mientras `roundCode` sigue a mitad de liquidación
    const redeployedApp = await NestFactory.create(AppModuleRef, {
      logger: false,
    });
    redeployedApp.setGlobalPrefix('api');
    redeployedApp.use(cookieParser());
    const redeployedClock = redeployedApp.get(ServerClockService);
    redeployedClock.setControlledTime(currentTime);
    await redeployedApp.listen(0, '127.0.0.1');
    const rAddr: any = redeployedApp.getHttpServer().address();
    const rApiBase = `http://127.0.0.1:${rAddr.port}/api`;

    try {
      const cronHeaders: Record<string, string> = {};
      if (process.env.CRON_SECRET) {
        cronHeaders['Authorization'] = `Bearer ${process.env.CRON_SECRET}`;
      }

      const recoveryCronRes = await fetch(`${rApiBase}/table/cron/settle`, {
        method: 'GET',
        headers: cronHeaders,
      });
      assert.equal(recoveryCronRes.status, 200);
      const recoveryCronData: any = await recoveryCronRes.json();
      assert.ok(recoveryCronData.settledRoundCodes.includes(roundCode));
      assert.ok(recoveryCronData.activeRoundCode);

      // Comprobar en el panel de conciliación que la diferencia pasó de 350 a 0 y cada ganador cobró 1 sola vez
      const detailAfterRes = await fetch(
        `${rApiBase}/admin/rounds/${encodeURIComponent(roundCode)}/reconciliation`,
        {
          headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
        },
      );
      assert.equal(detailAfterRes.status, 200);
      const detailAfter: any = await detailAfterRes.json();
      assert.equal(detailAfter.round.status, 'LIQUIDADA');
      assert.equal(detailAfter.round.expectedTotalPayout, 1200);
      assert.equal(detailAfter.round.creditedTotalPayout, 1200);
      assert.equal(detailAfter.round.pendingTicketsCount, 0);
      assert.equal(detailAfter.round.discrepancyAmount, 0);
      assert.equal(detailAfter.discrepancyTicketsCount, 0);

      // Verificar que la ronda liquidada sigue siendo comprobable criptográficamente
      const publicRoundRes = await fetch(
        `${rApiBase}/table/rounds/${encodeURIComponent(roundCode)}`,
      );
      assert.equal(publicRoundRes.status, 200);
      const publicRoundData: any = await publicRoundRes.json();
      const recomputed = computeCommitmentHash({
        formatVersion: publicRoundData.round.formatVersion,
        roundPublicCode: publicRoundData.round.publicCode,
        winningNumber: publicRoundData.round.revealedWinningNumber,
        secretHex: publicRoundData.round.revealedSecretHex,
      });
      assert.equal(recomputed, publicRoundData.round.commitmentHash);
      console.log(
        ' -> Seguridad 401 de Cron y recuperación posredespliegue verificadas (diferencia 350 -> 0, pago único y huella verificable).',
      );
    } finally {
      await redeployedApp.close();
    }
  } finally {
    clock.setControlledTime(null);
    tableService.setTestNextRoundForcedWinner(null);
    await testPrisma.movement.deleteMany({
      where: {
        OR: [
          { playerId: { in: createdUserIds } },
          { operatorId: { in: createdUserIds } },
          { ticketId: { not: null } },
          { prizeTicketId: { not: null } },
        ],
      },
    });
    await testPrisma.withdrawalRequest.deleteMany({
      where: {
        OR: [
          { playerId: { in: createdUserIds } },
          { reservedById: { in: createdUserIds } },
        ],
      },
    });
    await testPrisma.ticket.deleteMany({});
    await testPrisma.round.deleteMany({ where: { tableKey: 'MESA_TEST' } });
    if (createdUserIds.length > 0) {
      await testPrisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  }
}
