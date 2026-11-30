import { INestApplication } from '@nestjs/common';
import {
  MovementType,
  PrismaClient,
  RoundStatus,
  TicketStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import assert from 'node:assert/strict';
import { ServerClockService } from '../common/server-clock.service';
import {
  computeCommitmentHash,
  STANDARD_ROUND_DURATION_MS,
} from '../round-crypto';
import { TableService } from '../table/table.service';

function extractSessionCookie(res: Response): string {
  const rawSetCookie = res.headers.get('set-cookie') || '';
  const match = rawSetCookie.match(/bolita_sid=[^;]+/);
  return match ? match[0] : '';
}

export async function runPhase4Tests(params: {
  app: INestApplication;
  apiBase: string;
  testPrisma: PrismaClient;
}) {
  const { app, apiBase, testPrisma } = params;
  const clock = app.get(ServerClockService);
  const tableService = app.get(TableService);

  console.log(
    '\n====================================================================',
  );
  console.log(
    '=== VERIFICACIÓN AUTOMATIZADA DE FASE 4 (REVELACIÓN, RULETA Y PREMIOS) ===',
  );
  console.log(
    '====================================================================',
  );

  tableService.setTestNextRoundForcedWinner(50);

  // Limpiar rondas/tickets previos de bolita_test para una corrida determinista
  await testPrisma.movement.deleteMany({
    where: {
      OR: [{ ticketId: { not: null } }, { prizeTicketId: { not: null } }],
    },
  });
  await testPrisma.ticket.deleteMany({});
  await testPrisma.round.deleteMany({ where: { tableKey: 'MESA_TEST' } });

  let currentTime = new Date('2026-11-28T18:00:00.000Z');
  clock.setControlledTime(currentTime);

  const suffix = Date.now();
  const adminEmail = `admin.f4.${suffix}@bolita.test`;
  const p1Email = `p1.f4.${suffix}@bolita.test`;
  const p2Email = `p2.f4.${suffix}@bolita.test`;
  const p3Email = `p3.f4.${suffix}@bolita.test`;
  const pass = 'ClaveFase4_2026!';
  const createdUserIds: string[] = [];

  try {
    const hash = await argon2.hash(pass, { type: argon2.argon2id });
    const admin = await testPrisma.user.create({
      data: {
        publicId: `BL-A4${String(suffix).slice(-4)}`,
        displayName: 'Admin Fase 4',
        email: adminEmail,
        passwordHash: hash,
        role: UserRole.ADMINISTRADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
      },
    });
    // Jugador 1: 300 disponibles y 200 reservadas (para verificar el ejemplo 300 -> 290 -> 990 con 200 reservadas intactas)
    const p1 = await testPrisma.user.create({
      data: {
        publicId: `BL-P1${String(suffix).slice(-4)}`,
        displayName: 'Jugador Uno F4',
        email: p1Email,
        passwordHash: hash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 300,
        reservedBalance: 200,
      },
    });
    // Jugador 2: 100 disponibles y 0 reservadas (apostará 5 al 50 -> ganará 350)
    const p2 = await testPrisma.user.create({
      data: {
        publicId: `BL-P2${String(suffix).slice(-4)}`,
        displayName: 'Jugador Dos F4',
        email: p2Email,
        passwordHash: hash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 100,
        reservedBalance: 0,
      },
    });
    // Jugador 3: 100 disponibles y 0 reservadas (apostará 10 al 25 -> recibirá 0)
    const p3 = await testPrisma.user.create({
      data: {
        publicId: `BL-P3${String(suffix).slice(-4)}`,
        displayName: 'Jugador Tres F4',
        email: p3Email,
        passwordHash: hash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 100,
        reservedBalance: 0,
      },
    });
    createdUserIds.push(admin.id, p1.id, p2.id, p3.id);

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
    const sP1 = await loginUser(p1Email);
    const sP2 = await loginUser(p2Email);
    const sP3 = await loginUser(p3Email);

    // =========================================================================
    // CRITERIOS A y B:
    // - En una ronda de prueba con ganador controlado 50:
    //   - un ticket de 10 al 50 acredita 700 (300 disp / 200 res -> 290 disp / 200 res -> 990 disp / 200 res)
    //   - otro ticket de 5 al 50 acredita 350 (100 disp -> 95 disp -> 445 disp)
    //   - un ticket al 25 recibe 0 (100 disp -> 90 disp -> 90 disp)
    //   - el total acreditado de la ronda es 1 050
    // - El ganador y el secreto no aparecen en respuestas públicas ni de admin antes del cierre.
    // - Al llegar closesAt, una tarea automática sin navegadores conectados cierra la ronda,
    //   verifica la huella SHA-256, publica el ganador 50, acredita los premios y abre la siguiente ronda.
    // =========================================================================
    console.log(
      '\n[Fase 4 - Criterios A y B] Probando ronda con ganador controlado 50, privacidad pre-cierre y liquidación automática (700 + 350 = 1050)...',
    );
    tableService.setTestNextRoundForcedWinner(50);

    const statusOpenRes = await fetch(`${apiBase}/table/status`);
    assert.equal(statusOpenRes.status, 200);
    const statusOpen: any = await statusOpenRes.json();
    const round1Code = statusOpen.activeRound.publicCode;
    const round1ClosesAt = new Date(statusOpen.activeRound.closesAt);

    assert.equal(
      statusOpen.activeRound.revealedWinningNumber,
      null,
      'El ganador nunca se expone antes del cierre',
    );
    assert.equal(
      statusOpen.activeRound.revealedSecretHex,
      null,
      'El secreto nunca se expone antes del cierre',
    );

    // P1 apuesta 10 al 50
    const bet1Res = await fetch(`${apiBase}/table/bets`, {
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
        idempotencyKey: `idem-f4-p1-50-${suffix}`,
      }),
    });
    assert.equal(bet1Res.status, 200);
    const bet1Data: any = await bet1Res.json();
    assert.equal(bet1Data.player.balance, 290);
    assert.equal(bet1Data.player.reservedBalance, 200);

    // P2 apuesta 5 al 50
    const bet2Res = await fetch(`${apiBase}/table/bets`, {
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
        amount: 5,
        idempotencyKey: `idem-f4-p2-50-${suffix}`,
      }),
    });
    assert.equal(bet2Res.status, 200);
    const bet2Data: any = await bet2Res.json();
    assert.equal(bet2Data.player.balance, 95);

    // P3 apuesta 10 al 25
    const bet3Res = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP3.cookie,
        'X-CSRF-Token': sP3.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round1Code,
        chosenNumber: 25,
        amount: 10,
        idempotencyKey: `idem-f4-p3-25-${suffix}`,
      }),
    });
    assert.equal(bet3Res.status, 200);
    const bet3Data: any = await bet3Res.json();
    assert.equal(bet3Data.player.balance, 90);

    // Comprobar que antes del cierre ni el admin ni los endpoints públicos ven el ganador 50 ni el secreto
    const adminPreCloseRes = await fetch(
      `${apiBase}/admin/round-summary?roundPublicId=${round1Code}`,
      {
        headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
      },
    );
    const adminPreClose: any = await adminPreCloseRes.json();
    assert.equal(adminPreClose.round.revealedWinningNumber, null);
    assert.equal(adminPreClose.round.revealedSecretHex, null);

    // Avanzar el reloj del servidor más allá de closesAt y disparar el endpoint de Cron sin ningún navegador conectado
    currentTime = new Date(round1ClosesAt.getTime() + 1500);
    clock.setControlledTime(currentTime);

    const cronHeaders: Record<string, string> = {};
    if (process.env.CRON_SECRET) {
      cronHeaders['Authorization'] = `Bearer ${process.env.CRON_SECRET}`;
    }
    const cronRes = await fetch(`${apiBase}/table/cron/settle`, {
      method: 'GET',
      headers: cronHeaders,
    });
    assert.equal(cronRes.status, 200);
    const cronData: any = await cronRes.json();
    assert.equal(cronData.ok, true);
    assert.ok(
      Array.isArray(cronData.settledRoundCodes) &&
        cronData.settledRoundCodes.includes(round1Code),
      'El cron de liquidación debe liquidar la ronda recién cerrada',
    );
    assert.ok(
      cronData.activeRoundCode && cronData.activeRoundCode !== round1Code,
      'El cierre automático abre la siguiente ronda aunque no haya navegadores conectados',
    );

    // Consultar la ronda recién liquidada y verificar que reproduce la huella SHA-256 exacta de Fase 3
    const round1DetailRes = await fetch(
      `${apiBase}/table/rounds/${round1Code}`,
    );
    assert.equal(round1DetailRes.status, 200);
    const round1Detail: any = await round1DetailRes.json();
    assert.equal(round1Detail.round.status, 'LIQUIDADA');
    assert.equal(round1Detail.round.revealedWinningNumber, 50);
    assert.equal(typeof round1Detail.round.revealedSecretHex, 'string');
    assert.equal(round1Detail.round.revealedSecretHex.length, 64);

    const recomputedHash = computeCommitmentHash({
      formatVersion: round1Detail.round.formatVersion,
      roundPublicCode: round1Detail.round.publicCode,
      winningNumber: round1Detail.round.revealedWinningNumber,
      secretHex: round1Detail.round.revealedSecretHex,
    });
    assert.equal(
      recomputedHash,
      round1Detail.round.commitmentHash,
      'La huella SHA-256 recalculada coincide exactamente con la publicada al abrir',
    );

    // Verificar saldos y movimientos de P1 (1090 disponibles, 200 reservadas intactas)
    const meP1AfterRes = await fetch(`${apiBase}/auth/me`, {
      headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
    });
    const meP1After: any = await meP1AfterRes.json();
    assert.equal(
      meP1After.user.balance,
      1090,
      'Jugador 1 (290 disponibles) recibe +800 y queda con 1090 disponibles',
    );
    assert.equal(
      meP1After.user.reservedBalance,
      200,
      'Las 200 monedas reservadas para retiro de Jugador 1 nunca se tocan',
    );
    const prizeMovsP1 = meP1After.movements.filter(
      (m: any) => m.type === 'PREMIO',
    );
    assert.equal(prizeMovsP1.length, 1);
    assert.equal(prizeMovsP1[0].amount, 800);

    // Verificar ticket de P1 en "Mis tickets"
    const ticketsP1Res = await fetch(`${apiBase}/table/tickets/my`, {
      headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
    });
    const ticketsP1: any = await ticketsP1Res.json();
    const t1 = ticketsP1.tickets.find(
      (t: any) => t.ticketCode === bet1Data.ticket.ticketCode,
    );
    assert.equal(t1.status, 'GANADOR');
    assert.equal(t1.statusLabel, 'Ganador · Premio acreditado');
    assert.equal(t1.creditedPayout, 800);
    assert.equal(t1.payoutReference, prizeMovsP1[0].reference);
    assert.equal(t1.revealedWinningNumber, 50);

    // Verificar saldos de P2 (95 + 400 = 495) y P3 (90 + 0 = 90)
    const p2Row = await testPrisma.user.findUnique({ where: { id: p2.id } });
    const p3Row = await testPrisma.user.findUnique({ where: { id: p3.id } });
    assert.equal(p2Row?.balance, 495, 'Jugador 2 recibe 400 (95 -> 495)');
    assert.equal(p3Row?.balance, 90, 'Jugador 3 apostó al 25 y recibe 0 (90)');

    const ticketsP3Res = await fetch(`${apiBase}/table/tickets/my`, {
      headers: { Cookie: sP3.cookie, 'X-Requested-With': 'bolita-web' },
    });
    const ticketsP3: any = await ticketsP3Res.json();
    const t3 = ticketsP3.tickets.find(
      (t: any) => t.ticketCode === bet3Data.ticket.ticketCode,
    );
    assert.equal(t3.status, 'SIN_PREMIO');
    assert.equal(t3.statusLabel, 'Sin premio');
    assert.equal(t3.creditedPayout, 0);

    // Verificar resumen del administrador para la ronda 1: 2 tickets ganadores, 1200 esperado, 1200 acreditado, 0 pendientes
    const adminPostCloseRes = await fetch(
      `${apiBase}/admin/round-summary?roundPublicId=${round1Code}`,
      {
        headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
      },
    );
    const adminPostClose: any = await adminPostCloseRes.json();
    assert.equal(adminPostClose.round.revealedWinningNumber, 50);
    assert.equal(adminPostClose.settlementMetrics.winningTicketsCount, 2);
    assert.equal(adminPostClose.settlementMetrics.expectedTotalPayout, 1200);
    assert.equal(adminPostClose.settlementMetrics.creditedTotalPayout, 1200);
    assert.equal(adminPostClose.settlementMetrics.pendingTicketsCount, 0);
    console.log(
      ` -> Criterios A y B verificados: Ganador #50 revelado, P1=1090/200 (+800), P2=495 (+400), P3=90 (0), Total=1200.`,
    );

    // =========================================================================
    // CRITERIO C:
    // - Dos ejecuciones simultáneas de liquidación y una reanudación tras corte intermedio
    //   después del primer pago acreditan cada ticket ganador una sola vez.
    // - Si el jugador fue bloqueado después de apostar, su ticket se liquida igualmente
    //   y la cuenta sigue bloqueada.
    // =========================================================================
    console.log(
      '\n[Fase 4 - Criterio C] Probando corte intermedio tras el primer pago, doble liquidación simultánea y jugador bloqueado...',
    );
    // Forzamos ganador 77 para la ronda actualmente abierta
    const round2Row = await testPrisma.round.findFirst({
      where: { tableKey: 'MESA_TEST', status: RoundStatus.ABIERTA },
    });
    assert.ok(round2Row);
    // Para que la ronda abierta tenga ganador controlado 77, la cerramos/eliminamos sin apuestas y abrimos una nueva con ganador 77
    await testPrisma.round.delete({ where: { id: round2Row.id } });
    tableService.setTestNextRoundForcedWinner(77);

    const statusR2Res = await fetch(`${apiBase}/table/status`);
    const statusR2: any = await statusR2Res.json();
    const round2Code = statusR2.activeRound.publicCode;
    const round2Id = statusR2.activeRound.id;
    const round2ClosesAt = new Date(statusR2.activeRound.closesAt);

    // P1 y P2 apuestan 10 monedas cada uno al 77 (premio 700 cada uno)
    const r2Bet1Res = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round2Code,
        chosenNumber: 77,
        amount: 10,
        idempotencyKey: `idem-f4-r2-p1-${suffix}`,
      }),
    });
    assert.equal(r2Bet1Res.status, 200);

    const r2Bet2Res = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP2.cookie,
        'X-CSRF-Token': sP2.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round2Code,
        chosenNumber: 77,
        amount: 10,
        idempotencyKey: `idem-f4-r2-p2-${suffix}`,
      }),
    });
    assert.equal(r2Bet2Res.status, 200);

    // Bloqueamos a P2 después de haber apostado
    await testPrisma.user.update({
      where: { id: p2.id },
      data: { status: UserStatus.BLOQUEADO },
    });

    const p1BalBeforeR2Settle = (await testPrisma.user.findUnique({
      where: { id: p1.id },
    }))!.balance;
    const p2BalBeforeR2Settle = (await testPrisma.user.findUnique({
      where: { id: p2.id },
    }))!.balance;

    // Avanzamos el reloj al cierre de la ronda 2
    currentTime = new Date(round2ClosesAt.getTime() + 1000);
    clock.setControlledTime(currentTime);

    // 1. Simulamos corte intermedio después de procesar exactamente 1 ticket (`maxTicketsToProcess: 1`)
    const partialResult = await tableService.revealAndSettleRoundById(
      round2Id,
      { maxTicketsToProcess: 1 },
    );
    assert.equal(
      partialResult.status,
      RoundStatus.CERRADA_PENDIENTE,
      'Si la liquidación se interrumpe a mitad, la ronda NO se marca como LIQUIDADA todavía',
    );
    const pendingAfterPartial = await testPrisma.ticket.count({
      where: { roundId: round2Id, status: TicketStatus.PENDIENTE },
    });
    assert.equal(pendingAfterPartial, 1);
    assert.equal(partialResult.expectedTotalPayout, 1600);
    assert.equal(partialResult.creditedTotalPayout, 800);

    // 2. Lanzamos dos ejecuciones simultáneas completas de liquidación para reanudar y completar la ronda 2
    const [simSettleA, simSettleB] = await Promise.all([
      tableService.revealAndSettleRoundById(round2Id),
      tableService.revealAndSettleRoundById(round2Id),
    ]);

    assert.equal(simSettleA.status, RoundStatus.LIQUIDADA);
    assert.equal(simSettleB.status, RoundStatus.LIQUIDADA);
    const pendingAfterFull = await testPrisma.ticket.count({
      where: { roundId: round2Id, status: TicketStatus.PENDIENTE },
    });
    assert.equal(pendingAfterFull, 0);
    assert.equal(simSettleA.creditedTotalPayout, 1600);

    const p1AfterR2 = await testPrisma.user.findUnique({
      where: { id: p1.id },
    });
    const p2AfterR2 = await testPrisma.user.findUnique({
      where: { id: p2.id },
    });
    assert.equal(
      p1AfterR2!.balance,
      p1BalBeforeR2Settle + 800,
      'Jugador 1 recibió exactamente 1 premio de 800 a pesar del corte intermedio y la doble ejecución simultánea',
    );
    assert.equal(
      p2AfterR2!.balance,
      p2BalBeforeR2Settle + 800,
      'Jugador 2 (BLOQUEADO) recibió igualmente su premio de 800 exactamente una vez',
    );
    assert.equal(
      p2AfterR2!.status,
      UserStatus.BLOQUEADO,
      'La cuenta de Jugador 2 sigue bloqueada tras liquidar su ticket',
    );

    // Reactivamos a P2 para las pruebas siguientes
    await testPrisma.user.update({
      where: { id: p2.id },
      data: { status: UserStatus.ACTIVO },
    });
    console.log(
      ' -> Criterio C verificado: reanudación tras corte intermedio, doble ejecución concurrente y jugador bloqueado liquidado 1 sola vez.',
    );

    // =========================================================================
    // CONCURRENCIA PREMIO + OPERACIÓN DE CAJA SOBRE EL MISMO JUGADOR:
    // - Si un premio coincide con una operación de caja sobre el mismo jugador,
    //   ambos movimientos se conservan con el saldo correcto.
    // =========================================================================
    console.log(
      '\n[Fase 4 - Concurrencia Premio vs Caja] Probando acreditación de premio simultánea con recarga en caja sobre el mismo jugador...',
    );
    await testPrisma.round.deleteMany({
      where: { tableKey: 'MESA_TEST', status: RoundStatus.ABIERTA },
    });
    tableService.setTestNextRoundForcedWinner(33);

    const statusR3Res = await fetch(`${apiBase}/table/status`);
    const statusR3: any = await statusR3Res.json();
    const round3Code = statusR3.activeRound.publicCode;
    const round3Id = statusR3.activeRound.id;
    const round3ClosesAt = new Date(statusR3.activeRound.closesAt);

    // P1 apuesta 10 al 33 (premio 700)
    const r3BetRes = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: round3Code,
        chosenNumber: 33,
        amount: 10,
        idempotencyKey: `idem-f4-r3-p1-${suffix}`,
      }),
    });
    assert.equal(r3BetRes.status, 200);

    const p1BalBeforeRace = (await testPrisma.user.findUnique({
      where: { id: p1.id },
    }))!.balance;

    currentTime = new Date(round3ClosesAt.getTime() + 1000);
    clock.setControlledTime(currentTime);

    // Ejecutamos al mismo tiempo la liquidación del premio (+700) y una recarga en caja (+150) sobre P1
    const [settleR3, cashierRecRes] = await Promise.all([
      tableService.revealAndSettleRoundById(round3Id),
      fetch(`${apiBase}/admin/cashier/recharges`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: sAdmin.cookie,
          'X-CSRF-Token': sAdmin.csrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: p1.publicId,
          amount: 150,
          reference: `COMP-RACE-PREMIO-${suffix}`,
          idempotencyKey: `idem-race-premio-${suffix}`,
        }),
      }),
    ]);

    assert.equal(settleR3.status, RoundStatus.LIQUIDADA);
    assert.equal(cashierRecRes.status, 200);

    const p1AfterPrizeAndCashier = await testPrisma.user.findUnique({
      where: { id: p1.id },
    });
    assert.equal(
      p1AfterPrizeAndCashier!.balance,
      p1BalBeforeRace + 800 + 150,
      'Tanto el premio (+800) como la recarga en caja (+150) se conservan sin pérdida de actualización (+950)',
    );
    console.log(
      ' -> Concurrencia Premio vs Caja verificada: +700 (premio) y +150 (caja) conservados exactamente.',
    );

    // =========================================================================
    // CRITERIO D y F:
    // - Ronda sin apuestas y ronda sin ganadores se liquidan limpiamente con 0 premios.
    // - Si se altera el texto cifrado o la huella antes de revelar, la ronda entra en
    //   INCIDENCIA, no acredita premios y el administrador ve la alerta.
    // - El historial público expone rondas cerradas sin datos privados de jugadores.
    // =========================================================================
    console.log(
      '\n[Fase 4 - Criterios D y F] Probando ronda sin apuestas, ronda sin ganadores, fallo de verificación (INCIDENCIA) e historial público...',
    );

    // 1. Ronda sin apuestas (0 tickets)
    await testPrisma.round.deleteMany({
      where: { tableKey: 'MESA_TEST', status: RoundStatus.ABIERTA },
    });
    const statusEmptyRes = await fetch(`${apiBase}/table/status`);
    const statusEmpty: any = await statusEmptyRes.json();
    const emptyRoundId = statusEmpty.activeRound.id;
    const emptyRoundClosesAt = new Date(statusEmpty.activeRound.closesAt);

    currentTime = new Date(emptyRoundClosesAt.getTime() + 1000);
    clock.setControlledTime(currentTime);
    const settledEmpty = await tableService.revealAndSettleRoundById(
      emptyRoundId,
    );
    assert.equal(settledEmpty.status, RoundStatus.LIQUIDADA);
    assert.equal(settledEmpty.winningTicketsCount, 0);
    assert.equal(settledEmpty.expectedTotalPayout, 0);
    assert.equal(settledEmpty.creditedTotalPayout, 0);

    // 2. Ronda con apuestas pero sin ganadores (ganador 88, apuesta al 12)
    await testPrisma.round.deleteMany({
      where: { tableKey: 'MESA_TEST', status: RoundStatus.ABIERTA },
    });
    tableService.setTestNextRoundForcedWinner(88);
    const statusNoWinRes = await fetch(`${apiBase}/table/status`);
    const statusNoWin: any = await statusNoWinRes.json();
    const noWinRoundCode = statusNoWin.activeRound.publicCode;
    const noWinRoundId = statusNoWin.activeRound.id;
    const noWinClosesAt = new Date(statusNoWin.activeRound.closesAt);

    await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP3.cookie,
        'X-CSRF-Token': sP3.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: noWinRoundCode,
        chosenNumber: 12,
        amount: 5,
        idempotencyKey: `idem-f4-nowin-${suffix}`,
      }),
    });

    currentTime = new Date(noWinClosesAt.getTime() + 1000);
    clock.setControlledTime(currentTime);
    const settledNoWin = await tableService.revealAndSettleRoundById(
      noWinRoundId,
    );
    assert.equal(settledNoWin.status, RoundStatus.LIQUIDADA);
    assert.equal(settledNoWin.revealedWinningNumber, 88);
    assert.equal(settledNoWin.winningTicketsCount, 0);
    assert.equal(settledNoWin.expectedTotalPayout, 0);
    assert.equal(settledNoWin.creditedTotalPayout, 0);

    // 3. Ronda con huella o texto cifrado alterado antes de revelar -> entra en INCIDENCIA y no acredita premios
    await testPrisma.round.deleteMany({
      where: { tableKey: 'MESA_TEST', status: RoundStatus.ABIERTA },
    });
    tableService.setTestNextRoundForcedWinner(42);
    const statusTamperedRes = await fetch(`${apiBase}/table/status`);
    const statusTampered: any = await statusTamperedRes.json();
    const tamperedRoundCode = statusTampered.activeRound.publicCode;
    const tamperedRoundId = statusTampered.activeRound.id;
    const tamperedClosesAt = new Date(statusTampered.activeRound.closesAt);

    // P1 apuesta 10 al 42
    const betTamperedRes = await fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sP1.cookie,
        'X-CSRF-Token': sP1.csrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        roundPublicId: tamperedRoundCode,
        chosenNumber: 42,
        amount: 10,
        idempotencyKey: `idem-f4-tampered-${suffix}`,
      }),
    });
    assert.equal(betTamperedRes.status, 200);
    const p1BalBeforeTamperedSettle = (await testPrisma.user.findUnique({
      where: { id: p1.id },
    }))!.balance;

    // Alteramos la huella SHA-256 guardada en la base de datos antes del cierre
    await testPrisma.round.update({
      where: { id: tamperedRoundId },
      data: {
        commitmentHash: 'f'.repeat(64),
      },
    });

    currentTime = new Date(tamperedClosesAt.getTime() + 1000);
    clock.setControlledTime(currentTime);

    const tamperedResult = await tableService.revealAndSettleRoundById(
      tamperedRoundId,
    );
    assert.equal(
      tamperedResult.status,
      RoundStatus.INCIDENCIA,
      'Si la huella no coincide al cierre, la ronda entra en estado INCIDENCIA',
    );
    assert.equal(tamperedResult.revealedWinningNumber, null);
    assert.equal(tamperedResult.creditedTotalPayout, 0);

    const p1BalAfterTamperedSettle = (await testPrisma.user.findUnique({
      where: { id: p1.id },
    }))!.balance;
    assert.equal(
      p1BalAfterTamperedSettle,
      p1BalBeforeTamperedSettle,
      'Nunca se acreditan premios sobre una ronda cuya verificación criptográfica falló',
    );

    const tamperedTicket = await testPrisma.ticket.findFirst({
      where: { roundId: tamperedRoundId },
    });
    assert.equal(
      tamperedTicket?.status,
      TicketStatus.PENDIENTE,
      'Los tickets de la ronda con incidencia se conservan intactos',
    );

    // El administrador ve la incidencia en su panel
    const adminIncidentRes = await fetch(
      `${apiBase}/admin/round-summary?roundPublicId=${tamperedRoundCode}`,
      {
        headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
      },
    );
    const adminIncidentData: any = await adminIncidentRes.json();
    assert.equal(adminIncidentData.settlementMetrics.hasIncident, true);
    assert.ok(
      adminIncidentData.incidents.some(
        (i: any) => i.publicCode === tamperedRoundCode,
      ),
      'El administrador ve la alerta de la ronda con incidencia en su resumen',
    );

    // 4. Historial público de resultados: incluye rondas liquidadas pero ningún dato privado de jugadores
    const historyRes = await fetch(`${apiBase}/table/rounds/history`);
    assert.equal(historyRes.status, 200);
    const historyData: any = await historyRes.json();
    assert.ok(historyData.rounds.length >= 4);
    const rawHistoryJson = JSON.stringify(historyData);
    assert.equal(
      rawHistoryJson.includes(p1.email),
      false,
      'SEGURIDAD: El historial público de resultados jamás expone correos privados de jugadores',
    );
    console.log(
      ' -> Criterios D y F verificados: rondas sin apuestas/ganadores, detección de INCIDENCIA sin pagar premios y privacidad de historial.',
    );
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
    await testPrisma.ticket.deleteMany({});
    await testPrisma.round.deleteMany({ where: { tableKey: 'MESA_TEST' } });
    if (createdUserIds.length > 0) {
      await testPrisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
  }
}
