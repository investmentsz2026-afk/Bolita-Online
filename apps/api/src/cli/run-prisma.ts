import { spawnSync } from 'child_process';
import { requireDatabaseEnv } from '../config/env';

const args = process.argv.slice(2);

// Prohibir comandos destructivos como migrate reset o db push --force-reset
const joinedArgs = args.join(' ').toLowerCase();
if (
  joinedArgs.includes('reset') ||
  joinedArgs.includes('--force-reset')
) {
  console.error(
    'ERROR DE SEGURIDAD: El comando reset está deshabilitado para proteger los datos existentes en Neon.',
  );
  process.exit(1);
}

let envVars: { databaseUrl: string; directUrl: string };
try {
  envVars = requireDatabaseEnv();
} catch (err: any) {
  console.error(err?.message || err);
  process.exit(1);
}

const result = spawnSync('npx', ['prisma', ...args], {
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    DATABASE_URL: envVars.databaseUrl,
    DIRECT_URL: envVars.directUrl,
  },
});

process.exit(result.status ?? 0);
