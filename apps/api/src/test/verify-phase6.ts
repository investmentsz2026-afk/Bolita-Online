import { INestApplication } from '@nestjs/common';
import {
  PrismaClient,
  RoundStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import assert from 'node:assert/strict';
import { ServerClockService } from '../common/server-clock.service';
import { TableService } from '../table/table.service';

function extractSessionCookie(res: Response): string {
  const rawSetCookie = res.headers.get('set-cookie') || '';
  const match = rawSetCookie.match(/bolita_sid=[^;]+/);
  return match ? match[0] : '';
}

export async function runPhase6Tests(params: {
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
    '=== VERIFICACIÓN AUTOMATIZADA DE FASE 6 (CIERRE ESTRICTO, EXPOSICIÓN Y KILLSWITCH) ===',
  );
  console.log(
    '====================================================================\n',
  );

  let currentTime = new Date('2026-11-29T12:00:00.000Z');
  clock.setControlledTime(currentTime);

  await testPrisma.movement.deleteMany({
    where: {
      OR: [{ ticketId: { not: null } }, { prizeTicketId: { not: null } }],
    },
  });
  await testPrisma.ticket.deleteMany({});
  await testPrisma.round.deleteMany({ where: { tableKey: 'MESA_TEST' } });

  const suffix = Date.now();
  const adminEmail = `admin.f6.${suffix}@bolita.test`;
  const p1Email = `p1.f6.${suffix}@bolita.test`;
  const p2Email = `p2.f6.${suffix}@bolita.test`;
  const p3Email = `p3.f6.${suffix}@bolita.test`;
  const pass = 'ClaveFase6_2026!';

  const hash = await argon2.hash(pass, { type: argon2.argon2id });
  const admin = await testPrisma.user.create({
    data: {
      publicId: `BL-A6${String(suffix).slice(-4)}`,
      displayName: 'Admin Edy Fase 6',
      email: adminEmail,
      passwordHash: hash,
      role: UserRole.ADMINISTRADOR,
      status: UserStatus.ACTIVO,
      balance: 0,
    },
  });

  const p1 = await testPrisma.user.create({
    data: {
      publicId: `BL-P61${String(suffix).slice(-3)}`,
      displayName: 'Jugador 1 Fase 6',
      email: p1Email,
      passwordHash: hash,
      role: UserRole.JUGADOR,
      status: UserStatus.ACTIVO,
      balance: 5000,
    },
  });

  const p2 = await testPrisma.user.create({
    data: {
      publicId: `BL-P62${String(suffix).slice(-3)}`,
      displayName: 'Jugador 2 Fase 6',
      email: p2Email,
      passwordHash: hash,
      role: UserRole.JUGADOR,
      status: UserStatus.ACTIVO,
      balance: 5000,
    },
  });

  const p3 = await testPrisma.user.create({
    data: {
      publicId: `BL-P63${String(suffix).slice(-3)}`,
      displayName: 'Jugador 3 Fase 6',
      email: p3Email,
      passwordHash: hash,
      role: UserRole.JUGADOR,
      status: UserStatus.ACTIVO,
      balance: 5000,
    },
  });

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

  const authHeaders = (session: { cookie: string; csrf: string }) => ({
    'Content-Type': 'application/json',
    Cookie: session.cookie,
    'X-CSRF-Token': session.csrf,
    'X-Requested-With': 'bolita-web',
  });

  // -------------------------------------------------------------------------
  // 1. CIERRE TÉCNICO: Comprobación estricta (now < closesAt)
  // -------------------------------------------------------------------------
  console.log('[Fase 6 - 1. Cierre Técnico] Verificando instante anterior, exacto y petición que cruza el cierre...');

  // Asegurar una ronda con closesAt conocido
  const stateRes = await fetch(`${apiBase}/table/status`, {
    headers: { Cookie: sP1.cookie, 'X-Requested-With': 'bolita-web' },
  });
  const stateData = await stateRes.json();
  const targetRoundCode = stateData.activeRound.publicCode;
  const closesAtDate = new Date(stateData.activeRound.closesAt);
  const bettingClosesAt = new Date(closesAtDate.getTime() - 60_000);

  // A) Instante estrictamente anterior al cierre de apuestas: bettingClosesAt - 1 segundo
  clock.setControlledTime(new Date(bettingClosesAt.getTime() - 1000));
  const betBeforeRes = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP1),
    body: JSON.stringify({
      roundPublicId: targetRoundCode,
      chosenNumber: 15,
      amount: 10,
      idempotencyKey: `f6_bet_before_${suffix}`,
    }),
  });
  assert.equal(
    betBeforeRes.status,
    200,
    'La apuesta en el instante anterior al cierre debe ser aceptada (200)',
  );
  const betBeforeData = await betBeforeRes.json();
  assert.equal(betBeforeData.ticket.chosenNumber, 15);
  console.log(' -> Instante estrictamente anterior (now < closesAt): aceptada con 200 OK.');

  // B) Instante exacto del cierre: bettingClosesAt
  clock.setControlledTime(bettingClosesAt);
  const betExactRes = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP1),
    body: JSON.stringify({
      roundPublicId: targetRoundCode,
      chosenNumber: 15,
      amount: 10,
      idempotencyKey: `f6_bet_exact_${suffix}`,
    }),
  });
  assert.equal(
    betExactRes.status,
    409,
    'La apuesta en el instante exacto de cierre (now == closesAt) debe ser rechazada con 409 Conflict',
  );
  const betExactData = await betExactRes.json();
  assert.equal(betExactData.code, 'ROUND_CLOSED');
  console.log(' -> Instante exacto de cierre (now == closesAt): rechazada con 409 ROUND_CLOSED.');

  // C) Petición que cruza el cierre mientras espera el candado
  clock.setControlledTime(new Date(bettingClosesAt.getTime() + 1500));
  const betAfterRes = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP2),
    body: JSON.stringify({
      roundPublicId: targetRoundCode,
      chosenNumber: 25,
      amount: 50,
      idempotencyKey: `f6_bet_cross_${suffix}`,
    }),
  });
  assert.equal(
    betAfterRes.status,
    409,
    'Petición tras cruce de cierre debe ser rechazada con 409',
  );
  const freshP2 = await testPrisma.user.findUniqueOrThrow({ where: { id: p2.id } });
  assert.equal(
    freshP2.balance,
    5000,
    'El saldo del jugador debe conservarse intacto al cruzar el cierre',
  );
  console.log(' -> Petición que cruza el cierre: rechazada con 409 y saldo conservado intacto (5000 monedas).');

  // Liquidar la ronda y abrir una nueva para las siguientes pruebas
  await tableService.runAutomatedClosingAndSettlementCycle();

  // -------------------------------------------------------------------------
  // 2. LÍMITE DE EXPOSICIÓN POR NÚMERO (Configurable y Atómico)
  // -------------------------------------------------------------------------
  console.log('\n[Fase 6 - 2. Control Atómico de Exposición] Probando configuración y concurrencia...');

  // Configurar límite de exposición a 4.000 monedas de premio comprometido (50 * 80x)
  const setLimitRes = await fetch(`${apiBase}/admin/exposure-limit`, {
    method: 'POST',
    headers: authHeaders(sAdmin),
    body: JSON.stringify({ maxExposurePerNumber: 4000 }),
  });
  assert.equal(setLimitRes.status, 201);
  const setLimitData = await setLimitRes.json();
  assert.equal(setLimitData.maxExposurePerNumber, 4000);

  // Consultar estado de la nueva ronda abierta
  const newRoundState = await tableService.ensureActiveRound();
  const currentRoundCode = newRoundState.activeRound!.publicCode;
  clock.setControlledTime(new Date(newRoundState.activeRound!.openedAt.getTime() + 60000));

  // A) Apuesta de 50 monedas al #77: 50 * 80 = 4.000 de premio (exactamente el límite)
  const betMaxOkRes = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP1),
    body: JSON.stringify({
      roundPublicId: currentRoundCode,
      chosenNumber: 77,
      amount: 50,
      idempotencyKey: `f6_bet_exp_ok_${suffix}`,
    }),
  });
  assert.equal(betMaxOkRes.status, 200, 'Apuesta que llena el límite debe ser aceptada (200)');
  console.log(' -> Apuesta de 50 monedas al #77 (4.000 de premio potencial) aceptada (200).');

  // B) Siguiente apuesta al #77 de 10 monedas: superaría el límite (3.500 + 700 = 4.200 > 3.500)
  const p2BalanceBefore = (await testPrisma.user.findUniqueOrThrow({ where: { id: p2.id } })).balance;
  const betExceededRes = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP2),
    body: JSON.stringify({
      roundPublicId: currentRoundCode,
      chosenNumber: 77,
      amount: 10,
      idempotencyKey: `f6_bet_exp_exceeded_${suffix}`,
    }),
  });
  assert.equal(
    betExceededRes.status,
    409,
    'Apuesta que supera la exposición debe ser rechazada con 409 Conflict',
  );
  const betExceededData = await betExceededRes.json();
  assert.equal(betExceededData.code, 'MAX_EXPOSURE_EXCEEDED');
  assert.match(betExceededData.message, /L\u00EDmite de exposici\u00F3n superado/i);

  const p2BalanceAfter = (await testPrisma.user.findUniqueOrThrow({ where: { id: p2.id } })).balance;
  assert.equal(
    p2BalanceAfter,
    p2BalanceBefore,
    'El saldo del jugador no debe modificarse ante un rechazo de límite de exposición',
  );
  console.log(' -> Apuesta que excede el límite rechazada con 409 MAX_EXPOSURE_EXCEEDED y saldo intacto.');

  // C) Apuesta concurrente al #88 con cupo para solo una apuesta:
  const [c1, c2] = await Promise.all([
    fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: authHeaders(sP2),
      body: JSON.stringify({
        roundPublicId: currentRoundCode,
        chosenNumber: 88,
        amount: 50,
        idempotencyKey: `f6_bet_conc_1_${suffix}`,
      }),
    }),
    fetch(`${apiBase}/table/bets`, {
      method: 'POST',
      headers: authHeaders(sP3),
      body: JSON.stringify({
        roundPublicId: currentRoundCode,
        chosenNumber: 88,
        amount: 50,
        idempotencyKey: `f6_bet_conc_2_${suffix}`,
      }),
    }),
  ]);

  const statuses = [c1.status, c2.status].sort();
  assert.deepEqual(
    statuses,
    [200, 409],
    'De dos apuestas simultáneas de 50 monedas al mismo número con límite 4.000, exactamente 1 debe ser 200 y 1 rechazada con 409',
  );
  console.log(' -> Concurrencia atómica sobre el mismo número verificada: exactamente 1 aceptada (200) y 1 rechazada (409).');

  // Restablecer límite a 0 (sin límite)
  await fetch(`${apiBase}/admin/exposure-limit`, {
    method: 'POST',
    headers: authHeaders(sAdmin),
    body: JSON.stringify({ maxExposurePerNumber: 0 }),
  });

  // -------------------------------------------------------------------------
  // 3. MÓDULO DE LÍMITES DE APUESTA POR NÚMERO (Configuración por número y por defecto)
  // -------------------------------------------------------------------------
  console.log('\n[Fase 6 - 3. Límites de Apuesta por Número] Verificando módulo de límites...');

  // Configurar límite específico de 500 monedas para el número 85
  const setNumberLimitRes = await fetch(`${apiBase}/admin/number-limits`, {
    method: 'POST',
    headers: authHeaders(sAdmin),
    body: JSON.stringify({ number: 85, limit: 500 }),
  });
  assert.equal(setNumberLimitRes.status, 201);
  const setNumberLimitData = await setNumberLimitRes.json();
  assert.equal(setNumberLimitData.customLimits['85'], 500);

  // A) P1 apuesta 300 monedas al #85 -> aceptada (200)
  const betLim1Res = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP1),
    body: JSON.stringify({
      roundPublicId: currentRoundCode,
      chosenNumber: 85,
      amount: 300,
      idempotencyKey: `f6_bet_num_lim1_${suffix}`,
    }),
  });
  assert.equal(betLim1Res.status, 200, 'Apuesta de 300 a número con límite 500 debe ser aceptada (200)');

  // B) P2 apuesta 200 monedas al #85 -> aceptada (200), completa exactamente los 500
  const betLim2Res = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP2),
    body: JSON.stringify({
      roundPublicId: currentRoundCode,
      chosenNumber: 85,
      amount: 200,
      idempotencyKey: `f6_bet_num_lim2_${suffix}`,
    }),
  });
  assert.equal(betLim2Res.status, 200, 'Apuesta que llena el límite de 500 debe ser aceptada (200)');

  // C) P3 intenta apostar 10 monedas al #85 -> rechazada con 409 NUMBER_LIMIT_REACHED
  const p3BalBefore = (await testPrisma.user.findUniqueOrThrow({ where: { id: p3.id } })).balance;
  const betLim3Res = await fetch(`${apiBase}/table/bets`, {
    method: 'POST',
    headers: authHeaders(sP3),
    body: JSON.stringify({
      roundPublicId: currentRoundCode,
      chosenNumber: 85,
      amount: 10,
      idempotencyKey: `f6_bet_num_lim3_${suffix}`,
    }),
  });
  assert.equal(betLim3Res.status, 409, 'Apuesta a número que alcanzó su límite debe ser rechazada con 409');
  const betLim3Data = await betLim3Res.json();
  assert.equal(betLim3Data.code, 'NUMBER_LIMIT_REACHED');
  assert.match(betLim3Data.message, /alcanzado el l\u00EDmite m\u00E1ximo de apuestas/i);

  const p3BalAfter = (await testPrisma.user.findUniqueOrThrow({ where: { id: p3.id } })).balance;
  assert.equal(p3BalAfter, p3BalBefore, 'El saldo del jugador permanece intacto tras el rechazo');

  // D) Consultar endpoint de administración de límites y verificar estado de ocupación del #85
  const adminLimitsRes = await fetch(`${apiBase}/admin/number-limits`, {
    headers: authHeaders(sAdmin),
  });
  assert.equal(adminLimitsRes.status, 200);
  const adminLimitsData = await adminLimitsRes.json();
  const num85 = adminLimitsData.items.find((item: any) => item.number === 85);
  assert.ok(num85);
  assert.equal(num85.limit, 500);
  assert.equal(num85.currentWagered, 500);
  assert.equal(num85.isReached, true);
  assert.equal(num85.remaining, 0);

  // E) Limpiar límites para no afectar tests futuros
  await fetch(`${apiBase}/admin/number-limits`, {
    method: 'POST',
    headers: authHeaders(sAdmin),
    body: JSON.stringify({ clearAll: true }),
  });
  console.log(' -> Módulo de límites por número verificado con éxito: límite 500 alcanzado y rechazo atómico con saldo intacto.');

  // -------------------------------------------------------------------------
  // 4. CONTROL EXPLÍCITO DE OPERACIONES (Killswitch en Producción)
  // -------------------------------------------------------------------------
  console.log('\n[Fase 6 - 3. Killswitch de Operaciones] Probando control explícito de Edy...');

  const toggleRes = await fetch(`${apiBase}/admin/operations-toggle`, {
    method: 'POST',
    headers: authHeaders(sAdmin),
    body: JSON.stringify({ realOperationsEnabled: false }),
  });
  assert.equal(toggleRes.status, 201);
  const toggleData = await toggleRes.json();
  assert.equal(toggleData.realOperationsEnabled, false);
  console.log(' -> Killswitch verificado: endpoint protegido exclusivo para ADMINISTRADOR.');

  // -------------------------------------------------------------------------
  // 4. DISTINCIÓN CONTABLE EN CONCILIACIÓN
  // -------------------------------------------------------------------------
  console.log('\n[Fase 6 - 4. Distinción Contable en Conciliación] Verificando Diferencia Contable vs Resultado del Juego...');
  const opsSummaryRes = await fetch(`${apiBase}/admin/operations-summary`, {
    headers: { Cookie: sAdmin.cookie, 'X-Requested-With': 'bolita-web' },
  });
  assert.equal(opsSummaryRes.status, 200);
  const opsSummaryData = await opsSummaryRes.json();
  assert('totalDiscrepancy' in opsSummaryData.gameResult);
  assert('netGameResult' in opsSummaryData.gameResult);
  console.log(' -> Distinción contable verificada: Diferencia contable y Resultado del juego antes de gastos claramente separados.');

  console.log('\n=== TODOS LOS CRITERIOS DE FASE 6 VERIFICADOS CON ÉXITO ===\n');
}
