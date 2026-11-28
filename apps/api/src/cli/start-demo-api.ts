import { spawn } from 'child_process';
import {
  maskDatabaseUrl,
  requireTestDatabaseEnv,
} from '../config/env';

const { testDatabaseUrl, testDirectUrl } = requireTestDatabaseEnv();

console.log(
  `[MODO DEMO ACTIVO] API conectada exclusivamente a bolita_test: ${maskDatabaseUrl(testDatabaseUrl)}`,
);

const child = spawn('npx', ['nest', 'start', '--watch'], {
  stdio: 'inherit',
  shell: true,
  env: {
    ...process.env,
    BOLITA_DEMO_MODE: 'true',
    DATABASE_URL: testDatabaseUrl,
    DIRECT_URL: testDirectUrl,
  },
});

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
