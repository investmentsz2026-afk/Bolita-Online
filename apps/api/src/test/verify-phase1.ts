import { NestFactory } from '@nestjs/core';
import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { spawnSync } from 'child_process';
import cookieParser from 'cookie-parser';
import assert from 'node:assert/strict';
import { AppModule } from '../app.module';
import {
  maskDatabaseUrl,
  requireTestDatabaseEnv,
} from '../config/env';
import { runPhase3Tests } from './verify-phase3';
import { runPhase4Tests } from './verify-phase4';
import { runPhase5Tests } from './verify-phase5';
import { runPhase6Tests } from './verify-phase6';

function extractSessionCookie(res: Response): string {
  const rawSetCookie = res.headers.get('set-cookie') || '';
  const match = rawSetCookie.match(/bolita_sid=[^;]+/);
  return match ? match[0] : '';
}

async function getDatabaseIdentity(prisma: PrismaClient): Promise<{
  dbName: string;
  schemaName: string;
  serverAddr: string;
}> {
  const rows = await prisma.$queryRawUnsafe<
    Array<{ db_name: string; schema_name: string; srv: string | null }>
  >(
    'SELECT current_database() AS db_name, current_schema() AS schema_name, CAST(inet_server_addr() AS text) AS srv',
  );
  return {
    dbName: rows[0]?.db_name || '',
    schemaName: rows[0]?.schema_name || '',
    serverAddr: rows[0]?.srv || '',
  };
}

async function runTests() {
  process.env.NODE_ENV = 'test';
  console.log(
    '=== Verificación Automatizada Fase 1 + Fase 2 en Base de Pruebas Neon (bolita_test) ===',
  );

  // 1. Validar que falta de DATABASE_URL lanza error claro y nunca hace fallback local
  console.log('\n[1. Validación de Entorno] Comprobando fallo claro si falta DATABASE_URL...');
  const savedDbUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  let missingUrlFailedClearly = false;
  try {
    const { requireDatabaseEnv } = await import('../config/env');
    requireDatabaseEnv();
  } catch (err: any) {
    if (
      String(err?.message).includes('Falta la variable de entorno DATABASE_URL')
    ) {
      missingUrlFailedClearly = true;
    }
  } finally {
    process.env.DATABASE_URL = savedDbUrl;
  }
  assert.equal(
    missingUrlFailedClearly,
    true,
    'Si falta DATABASE_URL debe mostrar un error claro y nunca cambiar a base local',
  );
  console.log(' -> Error claro ante ausencia de DATABASE_URL verificado.');

  // 2. Comprobación reforzada del destino efectivo de las conexiones antes de migrar, escribir o limpiar
  console.log('\n[2. Verificación Reforzada de Destino Efectivo en Neon]');
  const { testDatabaseUrl, testDirectUrl, mainDatabaseUrl } =
    requireTestDatabaseEnv();

  console.log(` -> URL Principal (enmascarada): ${maskDatabaseUrl(mainDatabaseUrl)}`);
  console.log(` -> URL Pruebas (enmascarada):   ${maskDatabaseUrl(testDatabaseUrl)}`);

  const mainPrisma = new PrismaClient({
    datasources: { db: { url: mainDatabaseUrl } },
  });
  const testPrisma = new PrismaClient({
    datasources: { db: { url: testDatabaseUrl } },
  });

  await mainPrisma.$connect();
  await testPrisma.$connect();

  const mainIdentity = await getDatabaseIdentity(mainPrisma);
  const testIdentity = await getDatabaseIdentity(testPrisma);

  console.log(
    ` -> Destino efectivo Principal: current_database()="${mainIdentity.dbName}", current_schema()="${mainIdentity.schemaName}"`,
  );
  console.log(
    ` -> Destino efectivo Pruebas:   current_database()="${testIdentity.dbName}", current_schema()="${testIdentity.schemaName}"`,
  );

  // Dos URLs distintas podrían apuntar a la misma base si el path fuera igual; verificamos que current_database() sea distinto y que pruebas sea bolita_test
  assert.notEqual(
    testIdentity.dbName,
    mainIdentity.dbName,
    'SEGURIDAD CRÍTICA: El destino efectivo (current_database()) de pruebas no puede coincidir con la base principal.',
  );
  assert.equal(
    testIdentity.dbName,
    'bolita_test',
    'Las pruebas deben ejecutarse exclusivamente sobre la base bolita_test.',
  );

  const mainUsersBefore = await mainPrisma.user.count();
  const mainSessionsBefore = await mainPrisma.session.count();

  // 3. Aplicar migraciones versionadas en bolita_test
  console.log('\n[3. Migraciones en bolita_test] Aplicando prisma migrate deploy...');
  const migrateResult = spawnSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL: testDatabaseUrl,
      DIRECT_URL: testDirectUrl,
    },
  });
  assert.equal(migrateResult.status, 0, 'prisma migrate deploy en bolita_test debe ser exitoso');

  // Redirigir el entorno del proceso actual a bolita_test antes de levantar NestJS
  process.env.DATABASE_URL = testDatabaseUrl;
  process.env.DIRECT_URL = testDirectUrl;

  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api');
  app.use(cookieParser());
  await app.listen(0, '127.0.0.1');
  const serverAddress: any = app.getHttpServer().address();
  const apiBase = `http://127.0.0.1:${serverAddress.port}/api`;

  const suffix = Date.now();
  const playerEmail = `jugador.f2.${suffix}@bolita.test`;
  const playerPassword = 'ClaveJugadorF2_123!';
  const adminEmail = `admin.f2.${suffix}@bolita.test`;
  const adminPassword = 'ClaveAdminF2_123!';
  const modEmail = `mod.f2.${suffix}@bolita.test`;
  const modPassword = 'ClaveModF2_123!';

  const createdUserIds: string[] = [];

  try {
    // =========================================================================
    // FASE 1: Registro, Inicio de sesión, ID único y protección de rol público
    // =========================================================================
    console.log('\n[Fase 1] Verificando registro público, sesión y protección de rol...');
    const regRes = await fetch(`${apiBase}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        displayName: 'Jugador Prueba Fase 2',
        email: playerEmail,
        password: playerPassword,
        role: 'ADMINISTRADOR',
        balance: 50000,
      }),
    });
    assert.equal(regRes.status, 201);
    const regData: any = await regRes.json();
    const playerId = regData.user.id;
    const playerPublicId = regData.user.publicId;
    createdUserIds.push(playerId);

    assert.equal(regData.user.role, 'JUGADOR');
    assert.equal(regData.user.reservedBalance, 0);
    // Protección contra escalación de saldo (no debe tomar 50000), y otorga bono de bienvenida oficial de 20 monedas (primeros 200)
    assert.equal(regData.user.balance, 20, 'El registro oficial dentro de los primeros 200 recibe bono de bienvenida de 20 monedas');
    assert.equal(regData.bonus?.type, 'WELCOME');
    assert.equal(regData.bonus?.amount, 20);

    // =========================================================================
    // VERIFICACIÓN DE BONO POR REFERIDO (20 + 20, MÁX. 3 COMPARTIDAS = 60 MONEDAS)
    // =========================================================================
    console.log('\n[Bonos y Referidos] Verificando lookup público de referido, bono 20+20 y tope de 3 compartidas (60 monedas)...');
    const refLookupRes = await fetch(
      `${apiBase}/auth/referral/${encodeURIComponent(playerPublicId)}`,
    );
    assert.equal(refLookupRes.status, 200);
    const refLookup: any = await refLookupRes.json();
    assert.equal(refLookup.valid, true);
    assert.equal(refLookup.bonusAmount, 20);
    assert.equal(refLookup.bonusAvailable, true);
    assert.equal(refLookup.remainingRewardSlots, 3);
    assert.equal(refLookup.referrer.publicId, playerPublicId);
    assert.equal(refLookup.referrer.displayName, 'Jugador Prueba Fase 2');
    assert.equal(refLookup.referrer.email, undefined, 'No debe exponer correo del referente');

    // Registrar 3 amigos con el enlace compartido (cada uno da +20 al amigo y +20 al referente = +60 total)
    let lastInvitedPublicId = '';
    for (let idx = 1; idx <= 3; idx++) {
      const invRes = await fetch(`${apiBase}/auth/register`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          displayName: `Amigo Invitado ${idx}`,
          email: `invitado.ref.${idx}.${suffix}@bolita.test`,
          password: playerPassword,
          referralCode: playerPublicId,
        }),
      });
      assert.equal(invRes.status, 201);
      const invData: any = await invRes.json();
      createdUserIds.push(invData.user.id);
      lastInvitedPublicId = invData.user.publicId;

      assert.equal(invData.user.balance, 20, `El invitado #${idx} debe recibir 20 monedas por referido`);
      assert.equal(invData.bonus?.type, 'REFERRAL');
      assert.equal(invData.bonus?.amount, 20);
    }

    // El referente (playerId) tenía 20 de bienvenida + 60 de 3 referidos = 80
    const referrerAfter3 = await testPrisma.user.findUnique({
      where: { id: playerId },
      select: { balance: true },
    });
    assert.equal(referrerAfter3?.balance, 80, 'Tras 3 compartidas el referente debe sumar exactamente +60 monedas (total 80)');

    // El 4.º amigo puede seguir usando el enlace compartido, pero ya NO entrega monedas a ninguno
    const refLookupAfter3Res = await fetch(
      `${apiBase}/auth/referral/${encodeURIComponent(playerPublicId)}`,
    );
    const refLookupAfter3: any = await refLookupAfter3Res.json();
    assert.equal(refLookupAfter3.valid, true);
    assert.equal(refLookupAfter3.bonusAvailable, false);
    assert.equal(refLookupAfter3.remainingRewardSlots, 0);

    const invited4Res = await fetch(`${apiBase}/auth/register`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        displayName: 'Amigo Invitado 4 Sin Bono',
        email: `invitado.ref.4.${suffix}@bolita.test`,
        password: playerPassword,
        referralCode: playerPublicId,
      }),
    });
    assert.equal(invited4Res.status, 201);
    const invited4Data: any = await invited4Res.json();
    createdUserIds.push(invited4Data.user.id);
    assert.equal(invited4Data.user.balance, 0, 'A partir del 4.º compartido ya no se entregan monedas');
    assert.equal(invited4Data.bonus, null);

    const referrerAfter4 = await testPrisma.user.findUnique({
      where: { id: playerId },
      select: { balance: true },
    });
    assert.equal(referrerAfter4?.balance, 80, 'El referente no debe ganar más de 60 monedas por referidos tras el 4.º amigo');

    // Verificar que /auth/me del referente reporta sus referralStats correctamente
    const refLoginRes = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({ email: playerEmail, password: playerPassword }),
    });
    const refCookie = extractSessionCookie(refLoginRes);
    const refMeRes = await fetch(`${apiBase}/auth/me`, {
      headers: { Cookie: refCookie, 'X-Requested-With': 'bolita-web' },
    });
    const refMe: any = await refMeRes.json();
    assert.equal(refMe.referralStats?.invitedCount, 4);
    assert.equal(refMe.referralStats?.rewardedCount, 3);
    assert.equal(refMe.referralStats?.remainingRewardSlots, 0);
    assert.equal(refMe.referralStats?.totalEarned, 60);
    assert.equal(refMe.referralStats?.maxTotalReward, 60);
    assert.equal(refMe.referralStats?.recentReferrals?.[0]?.publicId, invited4Data.user.publicId);
    assert.equal(refMe.referralStats?.recentReferrals?.[0]?.rewardAmount, 0);
    assert.equal(refMe.referralStats?.recentReferrals?.[1]?.publicId, lastInvitedPublicId);
    assert.equal(refMe.referralStats?.recentReferrals?.[1]?.rewardAmount, 20);

    // Verificar tope estricto de 200 bonos de bienvenida:
    // Simular temporalmente 200 usuarios con welcomeBonusGranted = true y comprobar que el #201 recibe 0
    const existingWelcomeCount = await testPrisma.user.count({
      where: { welcomeBonusGranted: true },
    });
    const neededToReach200 = Math.max(0, 200 - existingWelcomeCount);
    const tempFlagUserIds: string[] = [];
    if (neededToReach200 > 0) {
      const fillerUsers = await testPrisma.user.findMany({
        where: { welcomeBonusGranted: false, id: { notIn: createdUserIds } },
        select: { id: true },
        take: neededToReach200,
      });
      if (fillerUsers.length === neededToReach200) {
        tempFlagUserIds.push(...fillerUsers.map((u) => u.id));
        await testPrisma.user.updateMany({
          where: { id: { in: tempFlagUserIds } },
          data: { welcomeBonusGranted: true },
        });

        const user201Email = `usuario201.${suffix}@bolita.test`;
        const user201Res = await fetch(`${apiBase}/auth/register`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            displayName: 'Jugador 201 Oficial',
            email: user201Email,
            password: playerPassword,
          }),
        });
        assert.equal(user201Res.status, 201);
        const user201Data: any = await user201Res.json();
        createdUserIds.push(user201Data.user.id);
        assert.equal(user201Data.user.balance, 0, 'A partir del usuario #201 ya no se entrega bono de bienvenida de 20');
        assert.equal(user201Data.bonus, null);

        // Restaurar banderas temporales inmediatamente
        await testPrisma.user.updateMany({
          where: { id: { in: tempFlagUserIds } },
          data: { welcomeBonusGranted: false },
        });
      }
    }
    console.log(' -> Bonos verificados: +20 oficial (tope 200) y +20/+20 por referido (tope 3 compartidas = 60 monedas, 4.º sin monedas).');

    // Reiniciar el saldo y movimientos de playerId a 0 para preservar exactas las aserciones de caja de Fase 2 (0 -> +500 -> 500)
    await testPrisma.movement.deleteMany({
      where: { OR: [{ playerId }, { operatorId: playerId }] },
    });
    await testPrisma.user.update({
      where: { id: playerId },
      data: { balance: 0, reservedBalance: 0 },
    });

    // Crear cuenta ADMINISTRADOR en bolita_test para operar la caja
    const adminHash = await argon2.hash(adminPassword, { type: argon2.argon2id });
    const adminUser = await testPrisma.user.create({
      data: {
        publicId: `BL-A${String(suffix).slice(-5)}`,
        displayName: 'Admin Caja Pruebas',
        email: adminEmail,
        passwordHash: adminHash,
        role: UserRole.ADMINISTRADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
        reservedBalance: 0,
      },
    });
    createdUserIds.push(adminUser.id);

    const adminLoginRes = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({ email: adminEmail, password: adminPassword }),
    });
    assert.equal(adminLoginRes.status, 200);
    const adminLoginData: any = await adminLoginRes.json();
    const adminCookie = extractSessionCookie(adminLoginRes);
    const adminCsrf = adminLoginData.csrfToken;

    const playerLoginRes = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({ email: playerEmail, password: playerPassword }),
    });
    assert.equal(playerLoginRes.status, 200);
    const playerLoginData: any = await playerLoginRes.json();
    const playerCookie = extractSessionCookie(playerLoginRes);
    const playerCsrf = playerLoginData.csrfToken;

    // =========================================================================
    // CRITERIO A: Con saldo inicial 0, abrir WhatsApp deja saldo en 0.
    // Cuando el administrador confirma la recarga de 500, el jugador ve 500
    // y un solo movimiento, incluso si el administrador pulsa dos veces.
    // =========================================================================
    console.log('\n[Criterio A] Verificando recarga de 500 e idempotencia ante doble pulsación...');
    const waText = encodeURIComponent(
      `Hola, quiero recargar 500 monedas. Mi ID de jugador es ${playerPublicId}`,
    );
    const waUrl = `https://wa.me/17577141110?text=${waText}`;
    assert.ok(waUrl.startsWith('https://wa.me/17577141110?text='));

    const meBeforeRes = await fetch(`${apiBase}/auth/me`, {
      headers: { Cookie: playerCookie, 'X-Requested-With': 'bolita-web' },
    });
    const meBefore: any = await meBeforeRes.json();
    assert.equal(meBefore.user.balance, 0, 'Abrir WhatsApp deja el saldo en 0');

    // Simular doble toque simultáneo del administrador con la misma idempotencyKey y comprobante
    const rechargeKey = `idem-recarga-500-${suffix}`;
    const rechargePayload = {
      publicId: playerPublicId,
      amount: 500,
      reference: `COMP-500-${suffix}`,
      internalNote: 'Nota interna solo para staff',
      idempotencyKey: rechargeKey,
    };

    const [rec1, rec2] = await Promise.all([
      fetch(`${apiBase}/admin/cashier/recharges`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify(rechargePayload),
      }),
      fetch(`${apiBase}/admin/cashier/recharges`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify(rechargePayload),
      }),
    ]);

    assert.equal(rec1.status, 200);
    assert.equal(rec2.status, 200);

    // También comprobar que si intenta usar el mismo comprobante con otra idempotencyKey, lo rechaza (409)
    const dupReceiptRes = await fetch(`${apiBase}/admin/cashier/recharges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        ...rechargePayload,
        idempotencyKey: `idem-otra-clave-${suffix}`,
      }),
    });
    assert.equal(
      dupReceiptRes.status,
      409,
      'El mismo comprobante de recarga no puede acreditarse dos veces',
    );

    const meAfterRechargeRes = await fetch(`${apiBase}/auth/me`, {
      headers: { Cookie: playerCookie, 'X-Requested-With': 'bolita-web' },
    });
    const meAfterRecharge: any = await meAfterRechargeRes.json();
    assert.equal(meAfterRecharge.user.balance, 500, 'El jugador ve 500 disponibles');
    assert.equal(
      meAfterRecharge.movements.length,
      1,
      'Existe un solo movimiento a pesar del doble toque',
    );
    assert.equal(
      meAfterRecharge.movements[0].internalNote,
      undefined,
      'Las notas internas nunca se exponen al jugador',
    );
    console.log(' -> Criterio A verificado: saldo=500 y 1 único movimiento tras doble pulsación.');

    // =========================================================================
    // CRITERIO B: Con 500 disponibles, reservar un retiro de 200 deja 300 disponibles
    // y 200 reservados. Si se paga, quedan 300 disponibles y 0 reservados.
    // En una prueba independiente, cancelarlo devuelve los 500 disponibles.
    // =========================================================================
    console.log('\n[Criterio B] Verificando ciclo de retiro (Reserva -> Pago y Reserva -> Cancelación)...');
    const reserve1Res = await fetch(
      `${apiBase}/admin/cashier/withdrawals/reserve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 200,
          requestReference: 'Retiro WhatsApp #1',
          idempotencyKey: `idem-res1-${suffix}`,
        }),
      },
    );
    assert.equal(reserve1Res.status, 200);
    const reserve1Data: any = await reserve1Res.json();
    assert.equal(reserve1Data.player.balance, 300);
    assert.equal(reserve1Data.player.reservedBalance, 200);

    // Confirmar el pago del retiro #1
    const pay1Res = await fetch(
      `${apiBase}/admin/cashier/withdrawals/${reserve1Data.withdrawal.id}/pay`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          paymentReference: `PAGO-200-${suffix}`,
          idempotencyKey: `idem-pay1-${suffix}`,
        }),
      },
    );
    assert.equal(pay1Res.status, 200);
    const pay1Data: any = await pay1Res.json();
    assert.equal(pay1Data.player.balance, 300, 'Quedan 300 disponibles');
    assert.equal(pay1Data.player.reservedBalance, 0, 'Quedan 0 reservados');

    // Prueba independiente de cancelación: recargamos 200 para volver a 500, reservamos 200 y cancelamos
    await fetch(`${apiBase}/admin/cashier/recharges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: playerPublicId,
        amount: 200,
        reference: `COMP-REP-200-${suffix}`,
        idempotencyKey: `idem-rep200-${suffix}`,
      }),
    });

    const reserve2Res = await fetch(
      `${apiBase}/admin/cashier/withdrawals/reserve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 200,
          requestReference: 'Retiro WhatsApp #2 (a cancelar)',
          idempotencyKey: `idem-res2-${suffix}`,
        }),
      },
    );
    assert.equal(reserve2Res.status, 200);
    const reserve2Data: any = await reserve2Res.json();
    assert.equal(reserve2Data.player.balance, 300);
    assert.equal(reserve2Data.player.reservedBalance, 200);

    const cancel2Res = await fetch(
      `${apiBase}/admin/cashier/withdrawals/${reserve2Data.withdrawal.id}/cancel`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          cancelReason: 'Cancelado a petición del jugador',
          idempotencyKey: `idem-cancel2-${suffix}`,
        }),
      },
    );
    assert.equal(cancel2Res.status, 200);
    const cancel2Data: any = await cancel2Res.json();
    assert.equal(cancel2Data.player.balance, 500, 'Cancelar devuelve los 500 disponibles');
    assert.equal(cancel2Data.player.reservedBalance, 0, 'Quedan 0 reservados');
    console.log(' -> Criterio B verificado: reserva, confirmación de pago y cancelación exactas.');

    // =========================================================================
    // PRUEBA ADICIONAL 1: Doble confirmación de pago simultánea sobre el mismo retiro
    // - Con la misma idempotencyKey (doble toque): ambas devuelven 200 idempotente, se consume la reserva 1 sola vez.
    // - Con distinta idempotencyKey en paralelo sobre el mismo retiro: una devuelve 200 y la otra 409 Conflict.
    // =========================================================================
    console.log('\n[Concurrencia en Retiro 1] Probando doble confirmación de pago simultánea sobre el mismo retiro...');
    // Recargamos 200 para tener 700 y reservamos un retiro de 200 (quedan 500 disp, 200 res)
    await fetch(`${apiBase}/admin/cashier/recharges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: playerPublicId,
        amount: 200,
        reference: `COMP-DBL-PAY-${suffix}`,
        idempotencyKey: `idem-rec-dblpay-${suffix}`,
      }),
    });

    const resDblPay = await fetch(
      `${apiBase}/admin/cashier/withdrawals/reserve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 200,
          requestReference: 'Retiro Prueba Doble Pago',
          idempotencyKey: `idem-res-dblpay-${suffix}`,
        }),
      },
    );
    assert.equal(resDblPay.status, 200);
    const resDblPayData: any = await resDblPay.json();
    const dblPayWithdrawalId = resDblPayData.withdrawal.id;

    // Lanzamos dos confirmaciones de pago simultáneas con claves distintas sobre el mismo retiro
    const [paySimA, paySimB] = await Promise.all([
      fetch(
        `${apiBase}/admin/cashier/withdrawals/${dblPayWithdrawalId}/pay`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: adminCookie,
            'X-CSRF-Token': adminCsrf,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            paymentReference: `REF-PAY-A-${suffix}`,
            idempotencyKey: `idem-paysim-a-${suffix}`,
          }),
        },
      ),
      fetch(
        `${apiBase}/admin/cashier/withdrawals/${dblPayWithdrawalId}/pay`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: adminCookie,
            'X-CSRF-Token': adminCsrf,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            paymentReference: `REF-PAY-B-${suffix}`,
            idempotencyKey: `idem-paysim-b-${suffix}`,
          }),
        },
      ),
    ]);

    const dblPayStatuses = [paySimA.status, paySimB.status].sort();
    assert.deepEqual(
      dblPayStatuses,
      [200, 409],
      'En doble confirmación de pago simultánea, exactamente una se confirma (200) y la segunda recibe 409 Conflict',
    );
    const playerAfterDblPay = await testPrisma.user.findUnique({
      where: { id: playerId },
    });
    assert.equal(playerAfterDblPay?.balance, 500, 'El disponible sigue intacto en 500');
    assert.equal(playerAfterDblPay?.reservedBalance, 0, 'La reserva de 200 se consumió exactamente una vez (0)');
    console.log(' -> Doble confirmación de pago simultánea verificada (200 y 409, reserva consumida 1 sola vez).');

    // =========================================================================
    // PRUEBA ADICIONAL 2: Confirmación de pago contra Cancelación simultáneas sobre el mismo retiro
    // - Solo una de las dos operaciones puede ganar el candado FOR UPDATE (200) y la otra debe rechazarse (409).
    // =========================================================================
    console.log('\n[Concurrencia en Retiro 2] Probando Pago contra Cancelación simultáneos sobre el mismo retiro...');
    // Recargamos 200 (700) y reservamos 200 (quedan 500 disp, 200 res)
    await fetch(`${apiBase}/admin/cashier/recharges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: playerPublicId,
        amount: 200,
        reference: `COMP-RACE-PC-${suffix}`,
        idempotencyKey: `idem-rec-racepc-${suffix}`,
      }),
    });

    const resRacePc = await fetch(
      `${apiBase}/admin/cashier/withdrawals/reserve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 200,
          requestReference: 'Retiro Carrera Pago vs Cancelación',
          idempotencyKey: `idem-res-racepc-${suffix}`,
        }),
      },
    );
    assert.equal(resRacePc.status, 200);
    const resRacePcData: any = await resRacePc.json();
    const raceWithdrawalId = resRacePcData.withdrawal.id;

    const [racePayRes, raceCancelRes] = await Promise.all([
      fetch(
        `${apiBase}/admin/cashier/withdrawals/${raceWithdrawalId}/pay`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: adminCookie,
            'X-CSRF-Token': adminCsrf,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            paymentReference: `REF-RACE-PAY-${suffix}`,
            idempotencyKey: `idem-race-pay-${suffix}`,
          }),
        },
      ),
      fetch(
        `${apiBase}/admin/cashier/withdrawals/${raceWithdrawalId}/cancel`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Cookie: adminCookie,
            'X-CSRF-Token': adminCsrf,
            'X-Requested-With': 'bolita-web',
          },
          body: JSON.stringify({
            cancelReason: 'Intento simultáneo de cancelación',
            idempotencyKey: `idem-race-cancel-${suffix}`,
          }),
        },
      ),
    ]);

    const raceStatuses = [racePayRes.status, raceCancelRes.status].sort();
    assert.deepEqual(
      raceStatuses,
      [200, 409],
      'Entre Pago y Cancelación simultáneos sobre el mismo retiro, exactamente uno gana (200) y el otro recibe 409 Conflict',
    );

    const finalWithdrawalRow = await testPrisma.withdrawalRequest.findUnique({
      where: { id: raceWithdrawalId },
    });
    const playerAfterRace = await testPrisma.user.findUnique({
      where: { id: playerId },
    });
    assert.equal(playerAfterRace?.reservedBalance, 0, 'El saldo reservado debe quedar en 0 en ambos casos');

    if (finalWithdrawalRow?.status === 'PAGADO') {
      assert.equal(playerAfterRace?.balance, 500, 'Si ganó PAGADO, el disponible queda en 500');
      console.log(' -> Carrera Pago vs Cancelación verificada: ganó PAGADO (200) y CANCELAR fue rechazado (409). Saldo: 500 disp, 0 res.');
    } else {
      assert.equal(finalWithdrawalRow?.status, 'CANCELADO');
      assert.equal(playerAfterRace?.balance, 700, 'Si ganó CANCELADO, el disponible regresó a 700');
      // Ajustamos de nuevo a 500 para que el Criterio C siguiente parta exactamente de 500 disponibles
      await fetch(`${apiBase}/admin/cashier/corrections`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          direction: 'QUITAR',
          amount: 200,
          reason: 'Normalización tras prueba de carrera donde ganó cancelación',
          idempotencyKey: `idem-norm-race-${suffix}`,
        }),
      });
      console.log(' -> Carrera Pago vs Cancelación verificada: ganó CANCELADO (200) y PAGAR fue rechazado (409).');
    }

    // =========================================================================
    // CRITERIO C: Dos retiros simultáneos de 400 sobre un saldo de 500
    // no pueden aprobarse ambos.
    // =========================================================================
    console.log('\n[Criterio C] Lanzando dos retiros simultáneos de 400 sobre un saldo de 500...');
    const [simW1, simW2] = await Promise.all([
      fetch(`${apiBase}/admin/cashier/withdrawals/reserve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 400,
          requestReference: 'Retiro Concurrente A',
          idempotencyKey: `idem-conc-w1-${suffix}`,
        }),
      }),
      fetch(`${apiBase}/admin/cashier/withdrawals/reserve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 400,
          requestReference: 'Retiro Concurrente B',
          idempotencyKey: `idem-conc-w2-${suffix}`,
        }),
      }),
    ]);

    const statusesC = [simW1.status, simW2.status].sort();
    assert.deepEqual(
      statusesC,
      [200, 400],
      'Exactamente un retiro de 400 debe aprobarse (200) y el otro rechazarse (400)',
    );

    const playerAfterSimW = await testPrisma.user.findUnique({
      where: { id: playerId },
    });
    assert.equal(playerAfterSimW?.balance, 100, 'Quedan 100 disponibles');
    assert.equal(playerAfterSimW?.reservedBalance, 400, 'Quedan 400 reservados');
    console.log(' -> Criterio C verificado: solo 1 de los 2 retiros simultáneos de 400 fue aprobado.');

    // =========================================================================
    // CRITERIO D: Un moderador con límite de 10 000 y consumo de 9 500
    // no puede acreditar dos recargas simultáneas de 500. Solo una se confirma.
    // Un jugador y un moderador tampoco pueden ejecutar operaciones exclusivas del administrador.
    // =========================================================================
    console.log('\n[Criterio D] Verificando límite diario de MODERADOR (10 000, consumo 9 500) bajo concurrencia...');
    const createModRes = await fetch(`${apiBase}/admin/staff`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        displayName: 'Moderador Cupo 10k',
        email: modEmail,
        password: modPassword,
        role: 'MODERADOR',
        dailyRechargeLimit: 10000,
      }),
    });
    assert.equal(createModRes.status, 201);
    const createModData: any = await createModRes.json();
    createdUserIds.push(createModData.staffMember.id);

    const modLoginRes = await fetch(`${apiBase}/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({ email: modEmail, password: modPassword }),
    });
    assert.equal(modLoginRes.status, 200);
    const modLoginData: any = await modLoginRes.json();
    const modCookie = extractSessionCookie(modLoginRes);
    const modCsrf = modLoginData.csrfToken;

    // El moderador acredita primero 9 500 monedas
    const rec9500Res = await fetch(`${apiBase}/admin/cashier/recharges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: modCookie,
        'X-CSRF-Token': modCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: playerPublicId,
        amount: 9500,
        reference: `MOD-9500-${suffix}`,
        idempotencyKey: `idem-mod-9500-${suffix}`,
      }),
    });
    assert.equal(rec9500Res.status, 200);
    const rec9500Data: any = await rec9500Res.json();
    assert.equal(rec9500Data.quota.consumedToday, 9500);
    assert.equal(rec9500Data.quota.remainingToday, 500);

    // Comprobar que rechaza 501
    const rec501Res = await fetch(`${apiBase}/admin/cashier/recharges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: modCookie,
        'X-CSRF-Token': modCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: playerPublicId,
        amount: 501,
        reference: `MOD-501-${suffix}`,
        idempotencyKey: `idem-mod-501-${suffix}`,
      }),
    });
    assert.equal(rec501Res.status, 403, 'Debe rechazar 501 cuando quedan 500 de cupo');

    // Lanzar dos recargas simultáneas de 500 con el moderador (solo 1 puede confirmarse)
    const [modSim1, modSim2] = await Promise.all([
      fetch(`${apiBase}/admin/cashier/recharges`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: modCookie,
          'X-CSRF-Token': modCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 500,
          reference: `MOD-SIM-A-${suffix}`,
          idempotencyKey: `idem-mod-sima-${suffix}`,
        }),
      }),
      fetch(`${apiBase}/admin/cashier/recharges`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: modCookie,
          'X-CSRF-Token': modCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 500,
          reference: `MOD-SIM-B-${suffix}`,
          idempotencyKey: `idem-mod-simb-${suffix}`,
        }),
      }),
    ]);

    const modSimStatuses = [modSim1.status, modSim2.status].sort();
    assert.deepEqual(
      modSimStatuses,
      [200, 403],
      'Solo una de las dos recargas simultáneas de 500 del moderador puede confirmarse (200) y la otra debe rechazarse (403)',
    );

    // Verificar que ni el JUGADOR ni el MODERADOR pueden ejecutar operaciones exclusivas del ADMINISTRADOR
    const modTryWithdraw = await fetch(
      `${apiBase}/admin/cashier/withdrawals/reserve`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: modCookie,
          'X-CSRF-Token': modCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 100,
          idempotencyKey: `idem-mod-forb-w-${suffix}`,
        }),
      },
    );
    assert.equal(modTryWithdraw.status, 403);

    const modTryCorrection = await fetch(
      `${apiBase}/admin/cashier/corrections`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: modCookie,
          'X-CSRF-Token': modCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          direction: 'QUITAR',
          amount: 50,
          reason: 'Intento de moderador',
          idempotencyKey: `idem-mod-forb-c-${suffix}`,
        }),
      },
    );
    assert.equal(modTryCorrection.status, 403);

    const playerTryRecharge = await fetch(
      `${apiBase}/admin/cashier/recharges`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: playerCookie,
          'X-CSRF-Token': playerCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          publicId: playerPublicId,
          amount: 100,
          reference: 'INTENTO-JUGADOR',
          idempotencyKey: `idem-plr-forb-${suffix}`,
        }),
      },
    );
    assert.equal(playerTryRecharge.status, 403);
    console.log(' -> Criterio D verificado: cupo diario bajo concurrencia y restricciones de rol.');

    // =========================================================================
    // CRITERIO E: Corregir un saldo deja constancia del operador y del motivo.
    // Las correcciones no reponen el cupo del moderador ni tocan monedas reservadas.
    // Bloquear al jugador corta el acceso sin alterar su saldo.
    // =========================================================================
    console.log('\n[Criterio E] Verificando corrección justificada y bloqueo sin alterar saldo...');
    // Actualmente el jugador tiene: 100 (tras retiro 400) + 9500 + 500 = 10 100 disponibles y 400 reservados.
    const corrRes = await fetch(`${apiBase}/admin/cashier/corrections`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        'X-CSRF-Token': adminCsrf,
        'X-Requested-With': 'bolita-web',
      },
      body: JSON.stringify({
        publicId: playerPublicId,
        direction: 'QUITAR',
        amount: 100,
        reason: 'Ajuste auditable por diferencia en captura',
        idempotencyKey: `idem-corr-100-${suffix}`,
      }),
    });
    assert.equal(corrRes.status, 200);
    const corrData: any = await corrRes.json();
    assert.equal(corrData.player.balance, 10000);
    assert.equal(corrData.player.reservedBalance, 400);
    assert.equal(corrData.movement.reason, 'Ajuste auditable por diferencia en captura');
    assert.equal(corrData.movement.operator.publicId, adminUser.publicId);

    // Verificar que la corrección de resta NO repuso el cupo del moderador (sigue en 10 000 consumidos, 0 restantes)
    const modAccessAfterCorr = await fetch(`${apiBase}/admin/staff-access`, {
      headers: { Cookie: modCookie, 'X-Requested-With': 'bolita-web' },
    });
    const modAccessData: any = await modAccessAfterCorr.json();
    assert.equal(
      modAccessData.quota.remainingToday,
      0,
      'Las correcciones posteriores no reponen el cupo diario del moderador',
    );

    // Bloquear al jugador y verificar que pierde acceso inmediatamente pero conserva sus 10 000 disponibles y 400 reservados
    const blockRes = await fetch(
      `${apiBase}/admin/players/${playerPublicId}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: adminCookie,
          'X-CSRF-Token': adminCsrf,
          'X-Requested-With': 'bolita-web',
        },
        body: JSON.stringify({
          status: 'BLOQUEADO',
          reason: 'Revisión de seguridad Fase 2',
        }),
      },
    );
    assert.equal(blockRes.status, 200);
    const blockData: any = await blockRes.json();
    assert.equal(blockData.player.status, 'BLOQUEADO');
    assert.equal(blockData.player.balance, 10000, 'El bloqueo conserva intacto el saldo disponible');
    assert.equal(blockData.player.reservedBalance, 400, 'El bloqueo conserva intacto el saldo reservado');

    const blockedMeRes = await fetch(`${apiBase}/auth/me`, {
      headers: { Cookie: playerCookie, 'X-Requested-With': 'bolita-web' },
    });
    assert.ok(
      blockedMeRes.status === 401 || blockedMeRes.status === 403,
      'El jugador bloqueado pierde acceso de inmediato (401/403)',
    );
    console.log(' -> Criterio E verificado: constancia de operador/motivo y bloqueo sin alterar saldos.');

    // =========================================================================
    // FASE 3: Mesa compartida, Rondas, Huella SHA-256 cifrada, Apuestas y Tickets (Criterios A-G)
    // =========================================================================
    await runPhase3Tests({
      app,
      apiBase,
      testPrisma,
      AppModuleRef: AppModule,
    });

    // =========================================================================
    // FASE 4: Revelación verificable, Ruleta en vivo, Premios automáticos e Historial (Criterios A-F)
    // =========================================================================
    await runPhase4Tests({
      app,
      apiBase,
      testPrisma,
    });

    // =========================================================================
    // FASE 5: Panel de Conciliación para Edy, Seguridad de Cron y Recuperación tras Redespliegue
    // =========================================================================
    await runPhase5Tests({
      app,
      apiBase,
      testPrisma,
      AppModuleRef: AppModule,
    });

    // =========================================================================
    // FASE 6: Cierre Técnico Estricto, Control de Exposición y Killswitch
    // =========================================================================
    await runPhase6Tests({
      app,
      apiBase,
      testPrisma,
    });

    // =========================================================================
    // CRITERIO F (Fase 2): Reiniciar la API conserva saldos, reservas, límites consumidos e historial.
    // =========================================================================
    console.log('\n[Criterio F] Reiniciando instancia de la API y verificando persistencia...');
    await app.close();

    const appRestarted = await NestFactory.create(AppModule, { logger: false });
    appRestarted.setGlobalPrefix('api');
    appRestarted.use(cookieParser());
    await appRestarted.listen(0, '127.0.0.1');
    const restartedAddr: any = appRestarted.getHttpServer().address();
    const restartedApiBase = `http://127.0.0.1:${restartedAddr.port}/api`;

    try {
      const lookupAfterRestartRes = await fetch(
        `${restartedApiBase}/admin/cashier/player/${playerPublicId}`,
        {
          headers: { Cookie: adminCookie, 'X-Requested-With': 'bolita-web' },
        },
      );
      assert.equal(lookupAfterRestartRes.status, 200);
      const lookupAfterRestart: any = await lookupAfterRestartRes.json();
      assert.equal(lookupAfterRestart.player.balance, 10000);
      assert.equal(lookupAfterRestart.player.reservedBalance, 400);
      assert.ok(lookupAfterRestart.recentMovements.length >= 5);

      const modAfterRestartRes = await fetch(
        `${restartedApiBase}/admin/staff-access`,
        {
          headers: { Cookie: modCookie, 'X-Requested-With': 'bolita-web' },
        },
      );
      assert.equal(modAfterRestartRes.status, 200);
      const modAfterRestart: any = await modAfterRestartRes.json();
      assert.equal(modAfterRestart.quota.consumedToday, 10000);
      assert.equal(modAfterRestart.quota.remainingToday, 0);
      console.log(' -> Criterio F verificado: saldos, reservas, límites consumidos e historial conservados tras reiniciar la API.');
    } finally {
      await appRestarted.close();
    }
  } finally {
    // Limpiar movimientos, retiros y usuarios creados en bolita_test
    if (createdUserIds.length > 0) {
      await testPrisma.movement.deleteMany({
        where: {
          OR: [
            { playerId: { in: createdUserIds } },
            { operatorId: { in: createdUserIds } },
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
      await testPrisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await app.close();
    await testPrisma.$disconnect();
  }

  // Confirmar que la base principal neondb no sufrió ninguna modificación
  const mainUsersAfter = await mainPrisma.user.count();
  const mainSessionsAfter = await mainPrisma.session.count();
  await mainPrisma.$disconnect();

  assert.equal(mainUsersAfter, mainUsersBefore);
  assert.equal(mainSessionsAfter, mainSessionsBefore);
  console.log(
    `\n[Aislamiento Confirmado] Base principal "${mainIdentity.dbName}" intacta (${mainUsersAfter} usuarios).`,
  );
  console.log('\n=== TODOS LOS CRITERIOS DE ACEPTACIÓN DE FASE 1 Y FASE 2 PASARON CON ÉXITO ===');
}

runTests().catch((err) => {
  console.error('Fallo en la verificación:', err?.message || err);
  process.exit(1);
});
