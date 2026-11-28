import { PrismaClient, UserRole, UserStatus } from '@prisma/client';
import { spawnSync } from 'child_process';
import {
  maskDatabaseUrl,
  requireTestDatabaseEnv,
} from '../config/env';

async function main() {
  const { testDatabaseUrl, testDirectUrl, mainDatabaseUrl } =
    requireTestDatabaseEnv();

  console.log('=== Preparando Modo Demo de Bolita Online en bolita_test ===');
  console.log(` -> Base principal protegida (sin tocar): ${maskDatabaseUrl(mainDatabaseUrl)}`);
  console.log(` -> Base de demostración activa:          ${maskDatabaseUrl(testDatabaseUrl)}`);

  // Verificar destino efectivo con current_database() antes de tocar nada
  const testPrisma = new PrismaClient({
    datasources: { db: { url: testDatabaseUrl } },
  });
  await testPrisma.$connect();

  const rows = await testPrisma.$queryRawUnsafe<Array<{ db_name: string }>>(
    'SELECT current_database() AS db_name',
  );
  const effectiveDb = rows[0]?.db_name || '';

  if (effectiveDb !== 'bolita_test') {
    await testPrisma.$disconnect();
    console.error(
      `ERROR CRÍTICO DE SEGURIDAD: El destino efectivo es "${effectiveDb}" y no "bolita_test". Abortando modo demo para proteger neondb.`,
    );
    process.exit(1);
  }

  console.log(` -> Destino efectivo verificado: current_database() = "${effectiveDb}"`);

  // Aplicar migraciones pendientes exclusivamente en bolita_test
  const migrateResult = spawnSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'inherit',
    shell: true,
    env: {
      ...process.env,
      DATABASE_URL: testDatabaseUrl,
      DIRECT_URL: testDirectUrl,
    },
  });

  if (migrateResult.status !== 0) {
    await testPrisma.$disconnect();
    process.exit(migrateResult.status ?? 1);
  }

  await testPrisma.$disconnect();

  // Si se pasaron argumentos para crear/actualizar una cuenta demo (ej. --create-admin), delegamos a create-admin con BOLITA_DEMO_MODE=true
  const extraArgs = process.argv.slice(2);
  if (extraArgs.length > 0) {
    const adminRes = spawnSync(
      'npx',
      ['tsx', 'src/cli/create-admin.ts', ...extraArgs],
      {
        stdio: 'inherit',
        shell: true,
        env: {
          ...process.env,
          BOLITA_DEMO_MODE: 'true',
          DATABASE_URL: testDatabaseUrl,
          DIRECT_URL: testDirectUrl,
        },
      },
    );
    process.exit(adminRes.status ?? 0);
  }
}

main().catch((err) => {
  console.error('Error al preparar el modo demo:', err?.message || err);
  process.exit(1);
});
