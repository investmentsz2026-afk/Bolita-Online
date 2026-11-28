import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as path from 'path';

let envLoaded = false;

export function loadWorkspaceEnv(): void {
  if (envLoaded) return;

  const candidates = [
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '../../.env'),
    path.resolve(__dirname, '../../../../.env'),
    path.resolve(__dirname, '../../../.env'),
    path.resolve(__dirname, '../../.env'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      dotenv.config({ path: candidate });
    }
  }

  envLoaded = true;
}

/**
 * Deriva la URL directa de Neon (sin `-pooler`) únicamente cuando se proporciona
 * una URL de pool de Neon de la misma cuenta/instancia y DIRECT_URL no fue definida.
 * NUNCA cambia ni hace fallback a una base de datos local.
 */
export function deriveNeonDirectUrl(pooledUrl: string): string {
  try {
    const parsed = new URL(pooledUrl);
    if (parsed.hostname.includes('-pooler.')) {
      parsed.hostname = parsed.hostname.replace('-pooler.', '.');
      return parsed.toString();
    }
  } catch {
    // Si no es una URL válida, se retornará tal cual para que falle en la validación
  }
  return pooledUrl;
}

export function isDemoModeEnabled(): boolean {
  loadWorkspaceEnv();
  return (
    process.env.BOLITA_DEMO_MODE === 'true' ||
    process.env.BOLITA_DEMO_MODE === '1'
  );
}

/**
 * Verifica que DATABASE_URL esté configurada explícitamente.
 * Cuando BOLITA_DEMO_MODE=true, obliga a usar TEST_DATABASE_URL (bolita_test)
 * y comprueba que jamás apunte a la base principal neondb.
 */
export function requireDatabaseEnv(): {
  databaseUrl: string;
  directUrl: string;
  isDemoMode: boolean;
} {
  loadWorkspaceEnv();

  if (isDemoModeEnabled()) {
    const { testDatabaseUrl, testDirectUrl } = requireTestDatabaseEnv();
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.DIRECT_URL = testDirectUrl;
    return {
      databaseUrl: testDatabaseUrl,
      directUrl: testDirectUrl,
      isDemoMode: true,
    };
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error(
      'ERROR DE CONFIGURACIÓN: Falta la variable de entorno DATABASE_URL. ' +
        'Configura la URL de conexión con pool de Neon en el archivo .env (consulta .env.example). ' +
        'Bolita Online no utiliza ni cambia automáticamente a una base de datos PostgreSQL local.',
    );
  }

  let directUrl = process.env.DIRECT_URL?.trim();
  if (!directUrl) {
    directUrl = deriveNeonDirectUrl(databaseUrl);
    process.env.DIRECT_URL = directUrl;
  }

  return { databaseUrl, directUrl, isDemoMode: false };
}

/**
 * Verifica que TEST_DATABASE_URL esté configurada y sea distinta de la base principal,
 * garantizando que las pruebas automatizadas y el modo demo jamás modifiquen neondb.
 */
export function requireTestDatabaseEnv(): {
  testDatabaseUrl: string;
  testDirectUrl: string;
  mainDatabaseUrl: string;
} {
  loadWorkspaceEnv();

  const mainDatabaseUrl =
    process.env.MAIN_DATABASE_URL?.trim() ||
    process.env.DATABASE_URL?.trim() ||
    '';
  const testDatabaseUrl =
    process.env.TEST_DATABASE_URL?.trim() ||
    (mainDatabaseUrl.includes('/bolita_test') ? mainDatabaseUrl : '') ||
    mainDatabaseUrl;

  if (!testDatabaseUrl) {
    throw new Error(
      'ERROR DE CONFIGURACIÓN DE PRUEBAS/DEMO: Falta TEST_DATABASE_URL o DATABASE_URL. ' +
        'Configura la URL de Neon en tus variables de entorno.',
    );
  }

  if (
    testDatabaseUrl === mainDatabaseUrl &&
    !mainDatabaseUrl.includes('/bolita_test')
  ) {
    throw new Error(
      'ERROR DE SEGURIDAD EN PRUEBAS/DEMO: TEST_DATABASE_URL no puede ser idéntica a DATABASE_URL. ' +
        'Usa la base de pruebas bolita_test en Neon para no modificar neondb.',
    );
  }

  const testDirectUrl =
    process.env.TEST_DIRECT_URL?.trim() || deriveNeonDirectUrl(testDatabaseUrl);

  return { testDatabaseUrl, testDirectUrl, mainDatabaseUrl };
}

export function maskDatabaseUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.password) {
      parsed.password = '********';
    }
    if (parsed.username) {
      parsed.username = '***';
    }
    return parsed.toString();
  } catch {
    return '***URL_PROTEGIDA***';
  }
}
