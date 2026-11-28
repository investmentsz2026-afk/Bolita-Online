import { loadWorkspaceEnv } from '../config/env';

const DEFAULT_TIMEZONE = 'America/New_York';

export function getOperationTimezone(): string {
  loadWorkspaceEnv();
  const tz = process.env.OPERATION_TIMEZONE?.trim() || DEFAULT_TIMEZONE;
  try {
    Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

/**
 * Devuelve la fecha del día operativo actual en formato YYYY-MM-DD
 * según el reloj del servidor y la zona horaria de operación configurada.
 */
export function getCurrentOperationDay(now: Date = new Date()): {
  operationDay: string;
  timezone: string;
  serverTimeIso: string;
} {
  const timezone = getOperationTimezone();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value || '2026';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';

  return {
    operationDay: `${year}-${month}-${day}`,
    timezone,
    serverTimeIso: now.toISOString(),
  };
}
