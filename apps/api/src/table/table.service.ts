import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import {
  MovementStatus,
  MovementType,
  Prisma,
  Round,
  RoundStatus,
  Ticket,
  TicketStatus,
  User,
  UserRole,
  UserStatus,
} from '@prisma/client';
import * as crypto from 'crypto';
import { getCurrentOperationDay } from '../common/operation-time';
import { ServerClockService } from '../common/server-clock.service';
import { isDemoModeEnabled } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildCommitmentPreimage,
  COMMITMENT_FORMAT_VERSION,
  computeCommitmentHash,
  decryptAndVerifyRoundSecretMaterial,
  DEFAULT_PAYOUT_MULTIPLIER,
  encryptRoundSecretMaterial,
  generateRoundSecretMaterial,
  STANDARD_ROUND_DURATION_MS,
} from '../round-crypto';
import { PlaceBetInput } from './table.schemas';

export const SHARED_TABLE_KEY = 'MESA_PRINCIPAL';
export function getSharedTableKey(): string {
  return process.env.NODE_ENV === 'test' ? 'MESA_TEST' : SHARED_TABLE_KEY;
}
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROULETTE_SPIN_DURATION_MS = 10_000; // 10 segundos de giro en vivo al revelar resultado

function generateCodeWithPrefix(prefix: string, length = 6): string {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${code}`;
}

export interface PublicRoundDto {
  id: string;
  publicCode: string;
  status: RoundStatus;
  statusLabel: string;
  formatVersion: string;
  commitmentHash: string;
  payoutMultiplier: number;
  openedAt: string;
  closesAt: string;
  closedAt: string | null;
  revealedWinningNumber: number | null;
  revealedSecretHex: string | null;
  revealedAt: string | null;
  spinStartedAt: string | null;
  spinDurationMs: number;
  settledAt: string | null;
  winningTicketsCount: number | null;
  expectedTotalPayout: number | null;
  creditedTotalPayout: number | null;
  incidentReason: string | null;
  verificationPreimage: string | null;
}

export interface PlayerTicketDto {
  id: string;
  ticketCode: string;
  roundId: string;
  roundPublicId: string;
  roundStatus: RoundStatus;
  roundStatusLabel: string;
  chosenNumber: number;
  amount: number;
  multiplier: number;
  possiblePayout: number;
  status: TicketStatus;
  statusLabel: string;
  creditedPayout: number;
  payoutReference: string | null;
  resolvedAt: string | null;
  commitmentHash: string;
  acceptedAt: string;
  closesAt: string;
  revealedWinningNumber: number | null;
  revealedSecretHex: string | null;
  formatVersion: string;
}

export interface NumberLimitItem {
  number: number;
  limit: number;
  isCustom: boolean;
  currentWagered: number;
  ticketsCount: number;
  remaining: number | null;
  percent: number;
  isReached: boolean;
}

export interface AdminNumberLimitsResponse {
  activeRoundCode: string | null;
  defaultLimit: number;
  customLimits: Record<number, number>;
  totalCustomLimits: number;
  saturatedCount: number;
  items: NumberLimitItem[];
}

@Injectable()
export class TableService implements OnModuleInit, OnModuleDestroy {
  private backgroundTimer: NodeJS.Timeout | null = null;
  /**
   * Controles exclusivos para pruebas automatizadas (en memoria, fuera de la API y del panel).
   */
  private testNextRoundForcedWinner: number | null = null;
  private roundRowLockMode: 'FOR_SHARE' | 'FOR_UPDATE' =
    process.env.ROUND_LOCK_MODE === 'FOR_UPDATE' ? 'FOR_UPDATE' : 'FOR_SHARE';
  private lastSuccessfulAutoCloseAt: Date | null = null;
  private lastAutoCloseSource: 'CRON' | 'TIMER' | 'ROLLOVER' | null = null;
  private activeCyclePromise: Promise<{
    activeRound: Round | null;
    latestSettledOrClosedRound: Round | null;
    incidentRound: Round | null;
    serverNow: Date;
    settledRoundCodes: string[];
  }> | null = null;

  get tableKey(): string {
    return getSharedTableKey();
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: ServerClockService,
  ) {}

  onModuleInit() {
    // En entornos serverless (Vercel) o pruebas automatizadas (test) las funciones no usan setInterval en segundo plano
    if (process.env.VERCEL || process.env.NODE_ENV === 'test') {
      return;
    }
    // En desarrollo / demo ejecuta el ciclo automático cada 5s para cerrar, revelar y liquidar
    // rondas vencidas incluso si ningún navegador está conectado (complementa a Vercel Cron).
    this.backgroundTimer = setInterval(() => {
      if (this.clock.isControlled()) {
        return;
      }
      this.runAutomatedClosingAndSettlementCycle('TIMER').catch(
        () => undefined,
      );
    }, 5000);
    if (this.backgroundTimer.unref) {
      this.backgroundTimer.unref();
    }
  }

  onModuleDestroy() {
    if (this.backgroundTimer) {
      clearInterval(this.backgroundTimer);
      this.backgroundTimer = null;
    }
  }

  /**
   * Método interno usado exclusivamente por `verify-phase4.ts` y `load-test-200.ts` para fijar
   * el ganador de la próxima ronda en pruebas. No tiene ruta HTTP ni botón en el panel administrativo.
   */
  setTestNextRoundForcedWinner(winningNumber: number | null) {
    this.testNextRoundForcedWinner = winningNumber;
  }

  /**
   * Permite comparar en la prueba de carga de Fase 5 el bloqueo exclusivo (`FOR UPDATE`) frente
   * al bloqueo compartido (`FOR SHARE`) sobre la fila de `rounds`, manteniendo la comprobación
   * de `closesAt` dentro de la transacción.
   */
  setRoundRowLockMode(mode: 'FOR_SHARE' | 'FOR_UPDATE') {
    this.roundRowLockMode = mode;
  }

  /**
   * Límite de exposición máxima por número (Fase 6):
   * Retorna cuánto premio total acepta comprometer Edy para un número en la ronda (0 = sin límite).
   */
  async getMaxExposurePerNumber(client?: any): Promise<number> {
    const prismaClient = client || this.prisma;
    try {
      const setting = await prismaClient.systemSetting.findUnique({
        where: { key: 'MAX_EXPOSURE_PER_NUMBER' },
      });
      if (setting?.value) {
        const val = parseInt(setting.value, 10);
        return isNaN(val) ? 0 : Math.max(0, val);
      }
    } catch {
      // Si la tabla aún no estuviera lista o en migraciones
    }
    return 0;
  }

  async setMaxExposurePerNumber(limit: number): Promise<number> {
    const safeLimit = Math.max(0, Math.floor(limit));
    await this.prisma.systemSetting.upsert({
      where: { key: 'MAX_EXPOSURE_PER_NUMBER' },
      create: {
        key: 'MAX_EXPOSURE_PER_NUMBER',
        value: String(safeLimit),
        description:
          'Límite máximo de premio comprometido por número en monedas (0 = ilimitado)',
      },
      update: {
        value: String(safeLimit),
      },
    });
    return safeLimit;
  }

  /**
   * Control explícito del operador (Killswitch de producción · Fase 6):
   * Mantiene la apertura de apuestas y recargas reales bajo control de Edy.
   */
  async getRealOperationsStatus(client?: any): Promise<{
    realOperationsEnabled: boolean;
    realBetsEnabled: boolean;
    realRechargesEnabled: boolean;
  }> {
    const prismaClient = client || this.prisma;
    try {
      const [opsSetting, betsSetting, rechargesSetting] = await Promise.all([
        prismaClient.systemSetting.findUnique({
          where: { key: 'REAL_OPERATIONS_ENABLED' },
        }),
        prismaClient.systemSetting.findUnique({
          where: { key: 'REAL_BETS_ENABLED' },
        }),
        prismaClient.systemSetting.findUnique({
          where: { key: 'REAL_RECHARGES_ENABLED' },
        }),
      ]);
      const realOperationsEnabled = opsSetting?.value === 'true';
      const realBetsEnabled =
        realOperationsEnabled && betsSetting?.value === 'true';
      const realRechargesEnabled =
        realOperationsEnabled && rechargesSetting?.value === 'true';
      return {
        realOperationsEnabled,
        realBetsEnabled,
        realRechargesEnabled,
      };
    } catch {
      return {
        realOperationsEnabled: false,
        realBetsEnabled: false,
        realRechargesEnabled: false,
      };
    }
  }

  async setRealOperationsStatus(input: {
    realOperationsEnabled: boolean;
    realBetsEnabled?: boolean;
    realRechargesEnabled?: boolean;
  }): Promise<{
    realOperationsEnabled: boolean;
    realBetsEnabled: boolean;
    realRechargesEnabled: boolean;
  }> {
    const opsVal = input.realOperationsEnabled ? 'true' : 'false';
    const betsVal =
      input.realBetsEnabled !== undefined
        ? input.realBetsEnabled
          ? 'true'
          : 'false'
        : opsVal;
    const rechargesVal =
      input.realRechargesEnabled !== undefined
        ? input.realRechargesEnabled
          ? 'true'
          : 'false'
        : opsVal;

    await Promise.all([
      this.prisma.systemSetting.upsert({
        where: { key: 'REAL_OPERATIONS_ENABLED' },
        create: {
          key: 'REAL_OPERATIONS_ENABLED',
          value: opsVal,
          description: 'Habilitar operaciones reales',
        },
        update: { value: opsVal },
      }),
      this.prisma.systemSetting.upsert({
        where: { key: 'REAL_BETS_ENABLED' },
        create: {
          key: 'REAL_BETS_ENABLED',
          value: betsVal,
          description: 'Habilitar apuestas reales',
        },
        update: { value: betsVal },
      }),
      this.prisma.systemSetting.upsert({
        where: { key: 'REAL_RECHARGES_ENABLED' },
        create: {
          key: 'REAL_RECHARGES_ENABLED',
          value: rechargesVal,
          description: 'Habilitar recargas reales',
        },
        update: { value: rechargesVal },
      }),
    ]);

    return {
      realOperationsEnabled: opsVal === 'true',
      realBetsEnabled: betsVal === 'true',
      realRechargesEnabled: rechargesVal === 'true',
    };
  }

  async isDemoEnvironment(): Promise<boolean> {
    if (isDemoModeEnabled()) return true;
    try {
      const dbRows = await this.prisma.$queryRaw<
        Array<{ current_database: string }>
      >`
        SELECT current_database() as current_database
      `;
      const dbName = dbRows[0]?.current_database || '';
      return dbName.toLowerCase() === 'bolita_test';
    } catch {
      return false;
    }
  }

  /**
   * Obtiene la configuración de límites de apuesta por número.
   * - BET_LIMIT_DEFAULT_PER_NUMBER: límite por defecto para todos los números (0 = ilimitado).
   * - BET_LIMITS_PER_NUMBER: JSON con límites específicos por número, ej: {"85": 500}.
   */
  async getNumberBetLimitsConfig(client?: any): Promise<{
    defaultLimit: number;
    customLimits: Record<number, number>;
  }> {
    const prismaClient = client || this.prisma;
    try {
      const [defaultSetting, customSetting] = await Promise.all([
        prismaClient.systemSetting.findUnique({
          where: { key: 'BET_LIMIT_DEFAULT_PER_NUMBER' },
        }),
        prismaClient.systemSetting.findUnique({
          where: { key: 'BET_LIMITS_PER_NUMBER' },
        }),
      ]);

      let defaultLimit = 0;
      if (defaultSetting?.value) {
        const val = parseInt(defaultSetting.value, 10);
        if (!isNaN(val) && val >= 0) defaultLimit = val;
      }

      const customLimits: Record<number, number> = {};
      if (customSetting?.value) {
        try {
          const parsed = JSON.parse(customSetting.value);
          if (typeof parsed === 'object' && parsed !== null) {
            for (const [k, v] of Object.entries(parsed)) {
              const num = parseInt(k, 10);
              const lim = typeof v === 'number' ? v : parseInt(String(v), 10);
              if (num >= 1 && num <= 100 && !isNaN(lim) && lim >= 0) {
                if (lim > 0) {
                  customLimits[num] = lim;
                }
              }
            }
          }
        } catch {
          // Si el JSON fuera inválido, continúa con objeto vacío
        }
      }

      return { defaultLimit, customLimits };
    } catch {
      return { defaultLimit: 0, customLimits: {} };
    }
  }

  /**
   * Guarda o actualiza límites de apuesta por número.
   */
  async setNumberBetLimitsConfig(input: {
    defaultLimit?: number;
    number?: number;
    limit?: number;
    customLimits?: Record<number, number>;
    clearAll?: boolean;
  }): Promise<{
    defaultLimit: number;
    customLimits: Record<number, number>;
  }> {
    if (input.clearAll) {
      await Promise.all([
        this.prisma.systemSetting.upsert({
          where: { key: 'BET_LIMIT_DEFAULT_PER_NUMBER' },
          create: {
            key: 'BET_LIMIT_DEFAULT_PER_NUMBER',
            value: '0',
            description: 'Límite por defecto de apuesta por número en monedas (0 = ilimitado)',
          },
          update: { value: '0' },
        }),
        this.prisma.systemSetting.upsert({
          where: { key: 'BET_LIMITS_PER_NUMBER' },
          create: {
            key: 'BET_LIMITS_PER_NUMBER',
            value: '{}',
            description: 'Límites específicos de apuesta por número en JSON',
          },
          update: { value: '{}' },
        }),
      ]);
      return { defaultLimit: 0, customLimits: {} };
    }

    const current = await this.getNumberBetLimitsConfig();
    let newDefault = current.defaultLimit;
    const newCustom = { ...current.customLimits };

    if (input.defaultLimit !== undefined) {
      newDefault = Math.max(0, Math.floor(input.defaultLimit));
      await this.prisma.systemSetting.upsert({
        where: { key: 'BET_LIMIT_DEFAULT_PER_NUMBER' },
        create: {
          key: 'BET_LIMIT_DEFAULT_PER_NUMBER',
          value: String(newDefault),
          description: 'Límite por defecto de apuesta por número en monedas (0 = ilimitado)',
        },
        update: { value: String(newDefault) },
      });
    }

    if (input.customLimits !== undefined) {
      for (const [k, v] of Object.entries(input.customLimits)) {
        const num = parseInt(k, 10);
        const lim = Math.max(0, Math.floor(Number(v)));
        if (num >= 1 && num <= 100) {
          if (lim > 0) {
            newCustom[num] = lim;
          } else {
            delete newCustom[num];
          }
        }
      }
      await this.prisma.systemSetting.upsert({
        where: { key: 'BET_LIMITS_PER_NUMBER' },
        create: {
          key: 'BET_LIMITS_PER_NUMBER',
          value: JSON.stringify(newCustom),
          description: 'Límites específicos de apuesta por número en JSON',
        },
        update: { value: JSON.stringify(newCustom) },
      });
    } else if (input.number !== undefined && input.limit !== undefined) {
      const num = Math.floor(input.number);
      const lim = Math.max(0, Math.floor(input.limit));
      if (num >= 1 && num <= 100) {
        if (lim > 0) {
          newCustom[num] = lim;
        } else {
          delete newCustom[num];
        }
        await this.prisma.systemSetting.upsert({
          where: { key: 'BET_LIMITS_PER_NUMBER' },
          create: {
            key: 'BET_LIMITS_PER_NUMBER',
            value: JSON.stringify(newCustom),
            description: 'Límites específicos de apuesta por número en JSON',
          },
          update: { value: JSON.stringify(newCustom) },
        });
      }
    }

    return { defaultLimit: newDefault, customLimits: newCustom };
  }

  /**
   * Resumen administrativo de los 100 números con su límite y ocupación en la ronda.
   */
  async getAdminNumberLimitsSummary(roundPublicId?: string): Promise<AdminNumberLimitsResponse> {
    const { activeRound } = await this.ensureActiveRound();
    const targetRound = roundPublicId
      ? await this.prisma.round.findUnique({ where: { publicCode: roundPublicId } })
      : activeRound;

    const { defaultLimit, customLimits } = await this.getNumberBetLimitsConfig();

    const wageredMap = new Map<number, { count: number; wagered: number }>();

    if (targetRound) {
      const rows = await this.prisma.$queryRaw<
        Array<{ chosen_number: number; tickets_count: number; total_wagered: number }>
      >`
        SELECT chosen_number, COUNT(*)::int as tickets_count, COALESCE(SUM(amount), 0)::int as total_wagered
        FROM tickets
        WHERE round_id = ${targetRound.id}::uuid
        GROUP BY chosen_number
      `;
      for (const row of rows) {
        wageredMap.set(row.chosen_number, {
          count: row.tickets_count,
          wagered: row.total_wagered,
        });
      }
    }

    let saturatedCount = 0;
    const items: NumberLimitItem[] = [];

    for (let num = 1; num <= 100; num++) {
      const isCustom = customLimits[num] !== undefined;
      const limit = isCustom ? customLimits[num] : defaultLimit;
      const stat = wageredMap.get(num) || { count: 0, wagered: 0 };
      const currentWagered = stat.wagered;
      const ticketsCount = stat.count;
      const isReached = limit > 0 && currentWagered >= limit;
      if (isReached) saturatedCount++;

      const remaining = limit > 0 ? Math.max(0, limit - currentWagered) : null;
      const percent = limit > 0 ? Math.min(100, Math.round((currentWagered / limit) * 100)) : 0;

      items.push({
        number: num,
        limit,
        isCustom,
        currentWagered,
        ticketsCount,
        remaining,
        percent,
        isReached,
      });
    }

    return {
      activeRoundCode: targetRound?.publicCode || null,
      defaultLimit,
      customLimits,
      totalCustomLimits: Object.keys(customLimits).length,
      saturatedCount,
      items,
    };
  }

  /**
   * Consulta pública simplificada de números saturados en la ronda activa para jugadores.
   */
  async getPublicNumberLimits() {
    const { activeRound } = await this.ensureActiveRound();
    const { defaultLimit, customLimits } = await this.getNumberBetLimitsConfig();
    const saturatedNumbers: number[] = [];

    if (activeRound && (defaultLimit > 0 || Object.keys(customLimits).length > 0)) {
      const betRows = await this.prisma.$queryRaw<
        Array<{ chosen_number: number; total_wagered: number }>
      >`
        SELECT chosen_number, COALESCE(SUM(amount), 0)::int as total_wagered
        FROM tickets
        WHERE round_id = ${activeRound.id}::uuid
        GROUP BY chosen_number
      `;
      for (const row of betRows) {
        const lim = customLimits[row.chosen_number] !== undefined
          ? customLimits[row.chosen_number]
          : defaultLimit;
        if (lim > 0 && row.total_wagered >= lim) {
          saturatedNumbers.push(row.chosen_number);
        }
      }
    }

    return {
      roundPublicCode: activeRound?.publicCode || null,
      defaultLimit,
      customLimitsCount: Object.keys(customLimits).length,
      saturatedNumbers,
    };
  }


  getRoundRowLockMode(): 'FOR_SHARE' | 'FOR_UPDATE' {
    return this.roundRowLockMode;
  }

  formatRoundStatusLabel(status: RoundStatus): string {
    switch (status) {
      case RoundStatus.ABIERTA:
        return 'Ronda abierta · Recibiendo jugadas';
      case RoundStatus.CERRADA_PENDIENTE:
        return 'Apuestas cerradas · Liquidando resultados';
      case RoundStatus.LIQUIDADA:
        return 'Ronda finalizada · Resultado verificado';
      case RoundStatus.INCIDENCIA:
        return 'Incidencia de verificación · Tickets protegidos';
    }
  }

  formatTicketStatusLabel(status: TicketStatus): string {
    switch (status) {
      case TicketStatus.PENDIENTE:
        return 'Pendiente de sorteo';
      case TicketStatus.GANADOR:
        return 'Ganador · Premio acreditado';
      case TicketStatus.SIN_PREMIO:
        return 'Sin premio';
    }
  }

  /**
   * Convierte una fila de `Round` en un DTO público seguro:
   * - Mientras la ronda está `ABIERTA` o en `INCIDENCIA`, jamás expone el ganador ni el secreto.
   * - Una vez que la ronda cerró y superó la verificación de la huella SHA-256 (`revealedAt != null`),
   *   publica `revealedWinningNumber`, `revealedSecretHex`, `spinStartedAt` y la cadena exacta
   *   `verificationPreimage` para que cualquier navegador pueda recalcular y verificar SHA-256.
   */
  toPublicRoundDto(round: Round): PublicRoundDto {
    const isRevealed =
      round.status !== RoundStatus.ABIERTA &&
      round.status !== RoundStatus.INCIDENCIA &&
      round.revealedWinningNumber !== null &&
      round.revealedSecretHex !== null;

    const verificationPreimage = isRevealed
      ? buildCommitmentPreimage({
          formatVersion: round.formatVersion,
          roundPublicCode: round.publicCode,
          winningNumber: round.revealedWinningNumber!,
          secretHex: round.revealedSecretHex!,
        })
      : null;

    return {
      id: round.id,
      publicCode: round.publicCode,
      status: round.status,
      statusLabel: this.formatRoundStatusLabel(round.status),
      formatVersion: round.formatVersion,
      commitmentHash: round.commitmentHash,
      payoutMultiplier: round.payoutMultiplier,
      openedAt: round.openedAt.toISOString(),
      closesAt: round.closesAt.toISOString(),
      closedAt: round.closedAt ? round.closedAt.toISOString() : null,
      revealedWinningNumber: isRevealed ? round.revealedWinningNumber : null,
      revealedSecretHex: isRevealed ? round.revealedSecretHex : null,
      revealedAt:
        isRevealed && round.revealedAt ? round.revealedAt.toISOString() : null,
      spinStartedAt:
        isRevealed && round.spinStartedAt
          ? round.spinStartedAt.toISOString()
          : null,
      spinDurationMs: ROULETTE_SPIN_DURATION_MS,
      settledAt: round.settledAt ? round.settledAt.toISOString() : null,
      winningTicketsCount: isRevealed ? round.winningTicketsCount : null,
      expectedTotalPayout: isRevealed ? round.expectedTotalPayout : null,
      creditedTotalPayout: isRevealed ? round.creditedTotalPayout : null,
      incidentReason: round.incidentReason,
      verificationPreimage,
    };
  }

  toPlayerTicketDto(ticket: Ticket & { round: Round }): PlayerTicketDto {
    const roundDto = this.toPublicRoundDto(ticket.round);
    return {
      id: ticket.id,
      ticketCode: ticket.ticketCode,
      roundId: ticket.roundId,
      roundPublicId: ticket.roundPublicId,
      roundStatus: ticket.round.status,
      roundStatusLabel: roundDto.statusLabel,
      chosenNumber: ticket.chosenNumber,
      amount: ticket.amount,
      multiplier: ticket.multiplier,
      possiblePayout: ticket.possiblePayout,
      status: ticket.status,
      statusLabel: this.formatTicketStatusLabel(ticket.status),
      creditedPayout: ticket.creditedPayout,
      payoutReference: ticket.payoutReference,
      resolvedAt: ticket.resolvedAt ? ticket.resolvedAt.toISOString() : null,
      commitmentHash: ticket.commitmentHash,
      acceptedAt: ticket.acceptedAt.toISOString(),
      closesAt: ticket.round.closesAt.toISOString(),
      revealedWinningNumber: roundDto.revealedWinningNumber,
      revealedSecretHex: roundDto.revealedSecretHex,
      formatVersion: ticket.round.formatVersion,
    };
  }

  private async generateUniqueRoundCode(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    for (let i = 0; i < 15; i++) {
      const candidate = generateCodeWithPrefix('RD', 6);
      const exists = await tx.round.findUnique({
        where: { publicCode: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    throw new ConflictException('No se pudo asignar un código único de ronda.');
  }

  private async generateUniqueTicketCode(
    tx: Prisma.TransactionClient,
  ): Promise<string> {
    for (let i = 0; i < 15; i++) {
      const candidate = generateCodeWithPrefix('TK', 6);
      const exists = await tx.ticket.findUnique({
        where: { ticketCode: candidate },
        select: { id: true },
      });
      if (!exists) return candidate;
    }
    throw new ConflictException(
      'No se pudo asignar un código único de ticket.',
    );
  }

  private async verifyRoundIntegrityOrFlagIncident(
    round: Round,
  ): Promise<Round> {
    try {
      decryptAndVerifyRoundSecretMaterial({
        roundPublicCode: round.publicCode,
        expectedCommitmentHash: round.commitmentHash,
        encryptedPayload: round.encryptedPayload,
        encryptionIv: round.encryptionIv,
        encryptionTag: round.encryptionTag,
      });
      return round;
    } catch {
      const reason =
        'Incidencia de verificación: no se pudo validar el material cifrado con la huella SHA-256 publicada. Tus tickets y movimientos están protegidos.';
      if (round.status !== RoundStatus.INCIDENCIA) {
        return this.prisma.round.update({
          where: { id: round.id },
          data: {
            status: RoundStatus.INCIDENCIA,
            incidentReason: reason,
          },
        });
      }
      return round;
    }
  }

  /**
   * Revela y liquida una ronda cerrada (`CERRADA_PENDIENTE`) de forma segura, idempotente y reanudable:
   * 1. Recupera y descifra el ganador y el secreto originales.
   * 2. Recalcula la huella SHA-256 con el formato exacto de la Fase 3 (`computeCommitmentHash`)
   *    y comprueba que coincide con `commitmentHash` publicada al abrir.
   * 3. Si falla el descifrado o la huella no coincide, marca la ronda en `INCIDENCIA`,
   *    conserva intactos los tickets y movimientos y NO genera otro ganador ni acredita premios.
   * 4. Publica `revealedWinningNumber`, `revealedSecretHex`, `revealedAt` y `spinStartedAt`.
   * 5. Procesa cada ticket aún `PENDIENTE` en su propia transacción atómica:
   *    - Si `chosenNumber === revealedWinningNumber`: bloquea la fila del jugador (`SELECT ... FOR UPDATE`),
   *      acredita `possiblePayout` a su `balance` disponible (sin tocar `reservedBalance`, incluso si el jugador
   *      está desconectado o tiene acceso `BLOQUEADO`), crea el movimiento de tipo `PREMIO` con `prizeTicketId`
   *      (protegido por índice único `movements_prize_ticket_id_key` en PostgreSQL) y marca el ticket `GANADOR`.
   *    - Si no acertó: marca el ticket `SIN_PREMIO` con `creditedPayout = 0` sin ningún segundo débito.
   * 6. Si el proceso se interrumpe después de abonar el primer ticket (p. ej. `maxTicketsToProcess` en pruebas
   *    o caída del servidor), la siguiente ejecución continúa exactamente desde los tickets restantes `PENDIENTE`.
   * 7. Marca la ronda como `LIQUIDADA` únicamente cuando `pendingTicketsCount === 0` y la suma total
   *    acreditada coincide exactamente con la suma de premios esperados de todos los tickets ganadores.
   */
  async revealAndSettleRoundById(
    roundId: string,
    options?: { maxTicketsToProcess?: number },
  ): Promise<Round> {
    const decisionNow = this.clock.now();

    // Paso 1: Bloquear la ronda y verificar criptográficamente el ganador y la huella SHA-256
    const step1Round = await this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          public_code: string;
          status: RoundStatus;
          format_version: string;
          commitment_hash: string;
          encrypted_payload: string;
          encryption_iv: string;
          encryption_tag: string;
          closes_at: Date;
          revealed_winning_number: number | null;
          revealed_secret_hex: string | null;
          revealed_at: Date | null;
          spin_started_at: Date | null;
        }>
      >`SELECT id, public_code, status, format_version, commitment_hash, encrypted_payload, encryption_iv, encryption_tag, closes_at, revealed_winning_number, revealed_secret_hex, revealed_at, spin_started_at FROM rounds WHERE id = ${roundId}::uuid FOR UPDATE`;

      const row = locked[0];
      if (!row) {
        throw new NotFoundException('No se encontró la ronda a liquidar.');
      }

      if (
        row.status === RoundStatus.LIQUIDADA ||
        row.status === RoundStatus.INCIDENCIA
      ) {
        return tx.round.findUniqueOrThrow({ where: { id: row.id } });
      }

      // Si aún estaba ABIERTA pero ya alcanzó closesAt, cerrarla
      if (
        row.status === RoundStatus.ABIERTA &&
        new Date(row.closes_at).getTime() > decisionNow.getTime()
      ) {
        return tx.round.findUniqueOrThrow({ where: { id: row.id } });
      }

      let verified: {
        formatVersion: string;
        winningNumber: number;
        secretHex: string;
        recomputedHash: string;
      };
      try {
        verified = decryptAndVerifyRoundSecretMaterial({
          roundPublicCode: row.public_code,
          expectedCommitmentHash: row.commitment_hash,
          encryptedPayload: row.encrypted_payload,
          encryptionIv: row.encryption_iv,
          encryptionTag: row.encryption_tag,
        });

        const explicitCheck = computeCommitmentHash({
          formatVersion: row.format_version,
          roundPublicCode: row.public_code,
          winningNumber: verified.winningNumber,
          secretHex: verified.secretHex,
        });
        if (explicitCheck !== row.commitment_hash) {
          throw new Error('La huella SHA-256 recalculada no coincide.');
        }
      } catch {
        // Registrar incidencia visible para el administrador; conservar tickets y no acreditar premios
        return tx.round.update({
          where: { id: row.id },
          data: {
            status: RoundStatus.INCIDENCIA,
            closedAt: row.closes_at,
            incidentReason:
              'Incidencia crítica: la huella SHA-256 o el descifrado del resultado no coincidieron con la huella original publicada al abrir. Se conservaron todos los tickets y movimientos sin acreditar premios.',
          },
        });
      }

      // Calcular totales esperados de tickets ganadores
      const winningAgg = await tx.ticket.aggregate({
        where: {
          roundId: row.id,
          chosenNumber: verified.winningNumber,
        },
        _count: { id: true },
        _sum: { possiblePayout: true },
      });

      const winningCount = winningAgg._count.id;
      const expectedPayout = winningAgg._sum.possiblePayout ?? 0;

      return tx.round.update({
        where: { id: row.id },
        data: {
          status: RoundStatus.CERRADA_PENDIENTE,
          closedAt: row.closes_at,
          revealedWinningNumber: verified.winningNumber,
          revealedSecretHex: verified.secretHex,
          revealedAt: row.revealed_at ?? decisionNow,
          spinStartedAt: row.spin_started_at ?? decisionNow,
          winningTicketsCount: winningCount,
          expectedTotalPayout: expectedPayout,
        },
      });
    });

    if (
      step1Round.status === RoundStatus.INCIDENCIA ||
      step1Round.status === RoundStatus.LIQUIDADA ||
      step1Round.revealedWinningNumber === null
    ) {
      return step1Round;
    }

    const winningNumber = step1Round.revealedWinningNumber;

    // Paso 2: Resolver cada ticket PENDIENTE de la ronda (soporta reanudación si se interrumpió a mitad)
    if (options?.maxTicketsToProcess !== undefined) {
      const pendingTickets = await this.prisma.ticket.findMany({
        where: {
          roundId: step1Round.id,
          status: TicketStatus.PENDIENTE,
        },
        orderBy: { acceptedAt: 'asc' },
      });

      const limit = Math.max(0, options.maxTicketsToProcess);
      const ticketsToProcess = pendingTickets.slice(0, limit);

      for (const pending of ticketsToProcess) {
        await this.settleSingleTicketAtomically(
          pending.id,
          step1Round,
          winningNumber,
        );
      }
    } else {
      // Liquidación optimizada para alta concurrencia (200+ jugadores):
      // 1) Resuelve de una vez los tickets perdedores (no acreditan saldo ni crean movimiento).
      await this.prisma.ticket.updateMany({
        where: {
          roundId: step1Round.id,
          status: TicketStatus.PENDIENTE,
          chosenNumber: { not: winningNumber },
        },
        data: {
          status: TicketStatus.SIN_PREMIO,
          creditedPayout: 0,
          resolvedAt: this.clock.now(),
        },
      });

      // 2) Liquida cada ticket ganador con su propia transacción atómica `FOR UPDATE`,
      //    agrupando por jugador para que tickets de distintos jugadores se procesen en lotes paralelos.
      const pendingWinners = await this.prisma.ticket.findMany({
        where: {
          roundId: step1Round.id,
          status: TicketStatus.PENDIENTE,
          chosenNumber: winningNumber,
        },
        orderBy: { acceptedAt: 'asc' },
      });

      const ticketsByPlayer = new Map<string, typeof pendingWinners>();
      for (const tk of pendingWinners) {
        const list = ticketsByPlayer.get(tk.playerId) || [];
        list.push(tk);
        ticketsByPlayer.set(tk.playerId, list);
      }

      const playerQueues = Array.from(ticketsByPlayer.values());
      const CONCURRENCY = 8;
      for (let i = 0; i < playerQueues.length; i += CONCURRENCY) {
        const batch = playerQueues.slice(i, i + CONCURRENCY);
        await Promise.all(
          batch.map(async (playerTickets) => {
            for (const tk of playerTickets) {
              await this.settleSingleTicketAtomically(
                tk.id,
                step1Round,
                winningNumber,
              );
            }
          }),
        );
      }
    }

    // Paso 3: Comprobar si TODOS los tickets de la ronda están resueltos y la suma acreditada coincide
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<
        Array<{
          id: string;
          status: RoundStatus;
          expected_total_payout: number;
        }>
      >`SELECT id, status, expected_total_payout FROM rounds WHERE id = ${step1Round.id}::uuid FOR UPDATE`;

      const r = locked[0];
      if (!r || r.status === RoundStatus.INCIDENCIA) {
        return tx.round.findUniqueOrThrow({ where: { id: step1Round.id } });
      }

      const remainingPendingCount = await tx.ticket.count({
        where: {
          roundId: step1Round.id,
          status: TicketStatus.PENDIENTE,
        },
      });

      const creditedTicketsAgg = await tx.ticket.aggregate({
        where: {
          roundId: step1Round.id,
          status: TicketStatus.GANADOR,
        },
        _sum: { creditedPayout: true },
        _count: { id: true },
      });

      const prizeMovementsAgg = await tx.movement.aggregate({
        where: {
          type: MovementType.PREMIO,
          prizeTicket: {
            roundId: step1Round.id,
          },
        },
        _sum: { amount: true },
      });

      const creditedByTickets = creditedTicketsAgg._sum.creditedPayout ?? 0;
      const creditedByMovements = prizeMovementsAgg._sum.amount ?? 0;

      // Solo marcamos la ronda como LIQUIDADA cuando 0 tickets quedan pendientes
      // y el total acreditado en tickets y movimientos coincide con expected_total_payout
      if (
        remainingPendingCount === 0 &&
        creditedByTickets === r.expected_total_payout &&
        creditedByMovements === r.expected_total_payout
      ) {
        return tx.round.update({
          where: { id: step1Round.id },
          data: {
            status: RoundStatus.LIQUIDADA,
            creditedTotalPayout: creditedByMovements,
            settledAt: this.clock.now(),
          },
        });
      }

      return tx.round.update({
        where: { id: step1Round.id },
        data: {
          creditedTotalPayout: creditedByMovements,
        },
      });
    });
  }

  /**
   * Liquida un único ticket dentro de una transacción serializada con `SELECT ... FOR UPDATE`:
   * - Si otra instancia concurrente ya resolvió este ticket, retorna sin duplicar nada.
   * - Si es ganador, bloquea la fila del jugador (`SELECT ... FOR UPDATE` sobre `users`, el mismo
   *   candado que usa Caja) para que un premio y una operación de caja simultáneos conserven ambos
   *   movimientos y el saldo exacto.
   */
  private async settleSingleTicketAtomically(
    ticketId: string,
    round: Round,
    winningNumber: number,
  ): Promise<void> {
    const now = this.clock.now();
    const { operationDay } = getCurrentOperationDay(now);

    try {
      await this.prisma.$transaction(async (tx) => {
        const lockedTickets = await tx.$queryRaw<
          Array<{
            id: string;
            ticket_code: string;
            round_id: string;
            round_public_id: string;
            player_id: string;
            chosen_number: number;
            amount: number;
            multiplier: number;
            possible_payout: number;
            status: TicketStatus;
          }>
        >`SELECT id, ticket_code, round_id, round_public_id, player_id, chosen_number, amount, multiplier, possible_payout, status FROM tickets WHERE id = ${ticketId}::uuid FOR UPDATE`;

        const tk = lockedTickets[0];
        if (!tk || tk.status !== TicketStatus.PENDIENTE) {
          return; // Ya fue resuelto por otro trabajador concurrente
        }

        const isWinner = tk.chosen_number === winningNumber;

        if (!isWinner) {
          // Ticket perdedor: queda resuelto como SIN_PREMIO sin ningún segundo débito
          await tx.ticket.update({
            where: { id: tk.id },
            data: {
              status: TicketStatus.SIN_PREMIO,
              creditedPayout: 0,
              resolvedAt: now,
            },
          });
          return;
        }

        // Ticket ganador: verificar que no exista ya un movimiento de premio vinculado a este ticket
        const existingPrizeMov = await tx.movement.findUnique({
          where: { prizeTicketId: tk.id },
          select: { id: true },
        });
        if (existingPrizeMov) {
          return;
        }

        // Bloquear fila del jugador con FOR UPDATE (serializa con recargas, retiros y correcciones de Caja)
        const lockedUsers = await tx.$queryRaw<
          Array<{
            id: string;
            balance: number;
            reserved_balance: number;
          }>
        >`SELECT id, balance, reserved_balance FROM users WHERE id = ${tk.player_id}::uuid FOR UPDATE`;

        const playerRow = lockedUsers[0];
        if (!playerRow) {
          throw new NotFoundException(
            `No se encontró al jugador del ticket ${tk.ticket_code}.`,
          );
        }

        const prizeAmount = tk.possible_payout;
        const balanceBefore = playerRow.balance;
        const balanceAfter = balanceBefore + prizeAmount;
        const reservedBefore = playerRow.reserved_balance;
        const reservedAfter = reservedBefore;
        const payoutRef = `Premio Ticket ${tk.ticket_code} (Ronda ${round.publicCode} · #${winningNumber})`;

        await tx.user.update({
          where: { id: playerRow.id },
          data: {
            balance: balanceAfter,
          },
        });

        await tx.movement.create({
          data: {
            playerId: playerRow.id,
            operatorId: playerRow.id,
            type: MovementType.PREMIO,
            status: MovementStatus.CONFIRMADO,
            concept: `Premio ganado al #${winningNumber} · Ronda ${round.publicCode}`,
            amount: prizeAmount,
            balanceBefore,
            balanceAfter,
            reservedBefore,
            reservedAfter,
            reference: payoutRef,
            idempotencyKey: `prize-${tk.id}`,
            prizeTicketId: tk.id,
            operationDay,
            createdAt: now,
          },
        });

          await tx.ticket.update({
            where: { id: tk.id },
            data: {
              status: TicketStatus.GANADOR,
              creditedPayout: prizeAmount,
              payoutReference: payoutRef,
              resolvedAt: now,
            },
          });
        },
        {
          maxWait: 20000,
          timeout: 30000,
        },
      );
    } catch (err: any) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        // La restricción única `movements_prize_ticket_id_key` o `idempotency_key` impidió un duplicado concurrente
        return;
      }
      throw err;
    }
  }

  /**
   * Ciclo automático de cierre, revelación, liquidación de premios y apertura de la siguiente ronda.
   * Seguro frente a invocaciones repetidas o simultáneas (Vercel Cron, timer en segundo plano o clientes).
   */
  async runAutomatedClosingAndSettlementCycle(
    source: 'CRON' | 'TIMER' | 'ROLLOVER' = 'ROLLOVER',
  ): Promise<{
    activeRound: Round | null;
    latestSettledOrClosedRound: Round | null;
    incidentRound: Round | null;
    serverNow: Date;
    settledRoundCodes: string[];
  }> {
    if (this.activeCyclePromise) {
      return this.activeCyclePromise;
    }
    this.activeCyclePromise =
      this.executeAutomatedClosingAndSettlementCycleInternal(source).finally(
        () => {
          this.activeCyclePromise = null;
        },
      );
    return this.activeCyclePromise;
  }

  private async executeAutomatedClosingAndSettlementCycleInternal(
    source: 'CRON' | 'TIMER' | 'ROLLOVER' = 'ROLLOVER',
  ): Promise<{
    activeRound: Round | null;
    latestSettledOrClosedRound: Round | null;
    incidentRound: Round | null;
    serverNow: Date;
    settledRoundCodes: string[];
  }> {
    const serverNow = this.clock.now();
    const settledRoundCodes: string[] = [];

    // 1. Transacción con advisory lock para cerrar cualquier ronda ABIERTA cuyo closesAt <= serverNow
    //    y abrir la siguiente ronda de 1 hora si no hay una abierta.
    await this.prisma.$transaction(async (tx) => {
      const advisoryLockId =
        process.env.NODE_ENV === 'test' ? 77100101 : 77100100;
      await tx.$executeRawUnsafe(
        `SELECT pg_advisory_xact_lock(${advisoryLockId})`,
      );

      const nowInTx = this.clock.now();

      const openRounds = await tx.round.findMany({
        where: {
          tableKey: this.tableKey,
          status: RoundStatus.ABIERTA,
        },
      });

      let activeOpen: Round | null = null;
      for (const r of openRounds) {
        if (r.closesAt.getTime() <= nowInTx.getTime()) {
          await tx.round.update({
            where: { id: r.id },
            data: {
              status: RoundStatus.CERRADA_PENDIENTE,
              closedAt: r.closesAt,
            },
          });
        } else {
          activeOpen = r;
        }
      }

      // Si no hay incidencia sin resolver y no hay ronda abierta vigente, abrir la nueva ronda
      const existingIncident = await tx.round.findFirst({
        where: {
          tableKey: this.tableKey,
          status: RoundStatus.INCIDENCIA,
        },
      });

      if (!activeOpen && !existingIncident) {
        // Sincronización continua de 24 horas con el reloj de EE.UU.:
        // Si el servidor estuvo inactivo o en reposo (serverless), retro-genera y liquida
        // cada hora transcurrida para que el historial nunca tenga huecos ni horas faltantes.
        const currentHourStart = new Date(nowInTx.getTime());
        currentHourStart.setUTCMinutes(0, 0, 0);
        currentHourStart.setUTCMilliseconds(0);
        const currentHourEnd = new Date(
          currentHourStart.getTime() + 60 * 60 * 1000,
        );

        // Buscar la última ronda registrada para encadenar las horas continuas
        const latestPastRound = await tx.round.findFirst({
          where: { tableKey: this.tableKey },
          orderBy: { closesAt: 'desc' },
        });

        let startFrom = currentHourStart;
        if (latestPastRound) {
          const pastCloses = new Date(latestPastRound.closesAt.getTime());
          pastCloses.setUTCMinutes(0, 0, 0);
          pastCloses.setUTCMilliseconds(0);

          if (pastCloses.getTime() < currentHourEnd.getTime()) {
            startFrom = pastCloses;
          }
        }

        // Limitar retro-llenado a un máximo de 24 horas para evitar sobrecarga
        const MAX_BACKFILL_HOURS = 24;
        let stepStart = new Date(startFrom.getTime());
        if (stepStart.getTime() > currentHourStart.getTime()) {
          stepStart = new Date(currentHourStart.getTime());
        }
        if (
          currentHourStart.getTime() - stepStart.getTime() >
          MAX_BACKFILL_HOURS * 3600 * 1000
        ) {
          stepStart = new Date(
            currentHourStart.getTime() - MAX_BACKFILL_HOURS * 3600 * 1000,
          );
        }

        while (stepStart.getTime() < currentHourEnd.getTime()) {
          const stepEnd = new Date(stepStart.getTime() + 60 * 60 * 1000);
          const isPast = stepEnd.getTime() <= nowInTx.getTime();

          const publicCode = await this.generateUniqueRoundCode(tx);
          const forcedWinner = !isPast
            ? (this.testNextRoundForcedWinner ?? undefined)
            : undefined;
          if (!isPast) {
            this.testNextRoundForcedWinner = null;
          }

          const secretMaterial = generateRoundSecretMaterial(
            publicCode,
            forcedWinner,
          );
          const encrypted = encryptRoundSecretMaterial({
            roundPublicCode: publicCode,
            formatVersion: secretMaterial.formatVersion,
            winningNumber: secretMaterial.winningNumber,
            secretHex: secretMaterial.secretHex,
          });

          const createdRound = await tx.round.create({
            data: {
              publicCode,
              tableKey: this.tableKey,
              status: isPast
                ? RoundStatus.CERRADA_PENDIENTE
                : RoundStatus.ABIERTA,
              formatVersion: COMMITMENT_FORMAT_VERSION,
              commitmentHash: secretMaterial.commitmentHash,
              encryptedPayload: encrypted.encryptedPayload,
              encryptionIv: encrypted.encryptionIv,
              encryptionTag: encrypted.encryptionTag,
              payoutMultiplier: DEFAULT_PAYOUT_MULTIPLIER,
              openedAt: stepStart,
              closesAt: stepEnd,
              closedAt: isPast ? stepEnd : null,
            },
          });

          if (!isPast) {
            activeOpen = createdRound;
          }

          stepStart = stepEnd;
        }
      }
    }, { timeout: 30000, maxWait: 10000 });

    // 2. Buscar todas las rondas en estado CERRADA_PENDIENTE y revelar/liquidar cada una
    const pendingClosedRounds = await this.prisma.round.findMany({
      where: {
        tableKey: this.tableKey,
        status: RoundStatus.CERRADA_PENDIENTE,
      },
      orderBy: { closesAt: 'asc' },
    });

    for (const pendingRound of pendingClosedRounds) {
      const settled = await this.revealAndSettleRoundById(pendingRound.id);
      if (settled.status === RoundStatus.LIQUIDADA) {
        settledRoundCodes.push(settled.publicCode);
      }
    }

    // 3. Consultar el estado resultante actual
    let currentOpen = await this.prisma.round.findFirst({
      where: {
        tableKey: this.tableKey,
        status: RoundStatus.ABIERTA,
      },
    });

    if (currentOpen) {
      currentOpen = await this.verifyRoundIntegrityOrFlagIncident(currentOpen);
      if (currentOpen.status === RoundStatus.INCIDENCIA) {
        currentOpen = null;
      }
    }

    const latestSettledOrClosedRound = await this.prisma.round.findFirst({
      where: {
        tableKey: this.tableKey,
        status: {
          in: [RoundStatus.LIQUIDADA, RoundStatus.CERRADA_PENDIENTE],
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const incidentRound = await this.prisma.round.findFirst({
      where: {
        tableKey: this.tableKey,
        status: RoundStatus.INCIDENCIA,
      },
      orderBy: { createdAt: 'desc' },
    });

    const finishedNow = this.clock.now();
    this.lastSuccessfulAutoCloseAt = finishedNow;
    this.lastAutoCloseSource = source;

    return {
      activeRound: currentOpen,
      latestSettledOrClosedRound,
      incidentRound,
      serverNow: finishedNow,
      settledRoundCodes,
    };
  }

  async ensureActiveRound() {
    const now = this.clock.now();

    // Vía rápida sin bloqueo global cuando ya existe una ronda ABIERTA vigente y 0 rondas pendientes de liquidar
    const [currentOpen, pendingClosedCount] = await Promise.all([
      this.prisma.round.findFirst({
        where: {
          tableKey: this.tableKey,
          status: RoundStatus.ABIERTA,
        },
      }),
      this.prisma.round.count({
        where: {
          tableKey: this.tableKey,
          status: RoundStatus.CERRADA_PENDIENTE,
        },
      }),
    ]);

    if (
      currentOpen &&
      currentOpen.closesAt.getTime() > now.getTime() &&
      pendingClosedCount === 0
    ) {
      const [latestSettled, incidentRound] = await Promise.all([
        this.prisma.round.findFirst({
          where: {
            tableKey: this.tableKey,
            status: RoundStatus.LIQUIDADA,
          },
          orderBy: { createdAt: 'desc' },
        }),
        this.prisma.round.findFirst({
          where: {
            tableKey: this.tableKey,
            status: RoundStatus.INCIDENCIA,
          },
          orderBy: { createdAt: 'desc' },
        }),
      ]);

      return {
        activeRound: currentOpen,
        previousClosedRound: latestSettled,
        incidentRound,
        serverNow: this.clock.now(),
      };
    }

    const res = await this.runAutomatedClosingAndSettlementCycle('ROLLOVER');
    return {
      activeRound: res.activeRound,
      previousClosedRound: res.latestSettledOrClosedRound,
      incidentRound: res.incidentRound,
      serverNow: res.serverNow,
    };
  }

  /**
   * Estado público de la mesa compartida + reloj del servidor + última ronda revelada (para la ruleta en vivo).
   */
  async getPublicTableState() {
    const dbRows = await this.prisma.$queryRawUnsafe<
      Array<{ db_name: string }>
    >('SELECT current_database() AS db_name');
    const databaseName = dbRows[0]?.db_name || 'desconocida';
    const isDemo =
      isDemoModeEnabled() || databaseName.toLowerCase() === 'bolita_test';

    try {
      const { activeRound, previousClosedRound, incidentRound, serverNow } =
        await this.ensureActiveRound();

      const remainingSeconds = activeRound
        ? Math.max(
            0,
            Math.floor(
              (activeRound.closesAt.getTime() - serverNow.getTime()) / 1000,
            ),
          )
        : 0;

      const previousDto = previousClosedRound
        ? this.toPublicRoundDto(previousClosedRound)
        : null;

      // Obtener números con límite alcanzado en la ronda activa (si existen límites configurados)
      const saturatedNumbers: number[] = [];
      if (activeRound) {
        try {
          const { defaultLimit, customLimits } = await this.getNumberBetLimitsConfig();
          if (defaultLimit > 0 || Object.keys(customLimits).length > 0) {
            const betRows = await this.prisma.$queryRaw<
              Array<{ chosen_number: number; total_wagered: number }>
            >`
              SELECT chosen_number, COALESCE(SUM(amount), 0)::int as total_wagered
              FROM tickets
              WHERE round_id = ${activeRound.id}::uuid
              GROUP BY chosen_number
            `;
            for (const row of betRows) {
              const lim = customLimits[row.chosen_number] !== undefined
                ? customLimits[row.chosen_number]
                : defaultLimit;
              if (lim > 0 && row.total_wagered >= lim) {
                saturatedNumbers.push(row.chosen_number);
              }
            }
          }
        } catch {
          // No interrumpe si la tabla aún está en migración
        }
      }

      // Estadísticas comunitarias: cantidad de jugadores con cuenta creada y participantes en la última ruleta
      let registeredPlayersCount = 0;
      let lastRoundPlayersCount = 0;
      try {
        const [playersCount, lastRoundPlayers] = await Promise.all([
          this.prisma.user.count({
            where: { role: UserRole.JUGADOR },
          }),
          previousClosedRound
            ? this.prisma.ticket.groupBy({
                by: ['playerId'],
                where: { roundId: previousClosedRound.id },
              })
            : Promise.resolve([]),
        ]);
        registeredPlayersCount = playersCount;
        lastRoundPlayersCount = lastRoundPlayers.length;
      } catch {
        // Fallback defensivo ante consultas concurrentes
      }

      return {
        hasOpenRound: Boolean(activeRound),
        statusLabel: activeRound
          ? `Ronda ${activeRound.publicCode} abierta`
          : incidentRound
            ? 'Incidencia de verificación · Tickets protegidos'
            : 'Apuestas cerradas',
        headline:
          'Elige un número del 1 al 100. Cada 1 hora se revela el número ganador.',
        phase: 4,
        serverTime: serverNow.toISOString(),
        payoutMultiplier:
          activeRound?.payoutMultiplier ?? DEFAULT_PAYOUT_MULTIPLIER,
        saturatedNumbers,
        communityStats: {
          registeredPlayersCount,
          lastRoundPlayersCount,
        },
        registeredPlayersCount,
        lastRoundPlayersCount,
        activeRound: activeRound
          ? {
              ...this.toPublicRoundDto(activeRound),
              remainingSeconds,
            }
          : null,
        previousClosedRound: previousDto,
        latestRevealedRound:
          previousDto && previousDto.revealedWinningNumber !== null
            ? previousDto
            : null,
        incident: incidentRound
          ? {
              roundPublicCode: incidentRound.publicCode,
              reason:
                incidentRound.incidentReason ||
                'Incidencia al verificar la huella SHA-256 de la ronda. Tus tickets se conservan intactos.',
            }
          : null,
        environment: {
          isDemo,
          databaseName,
          badgeLabel: isDemo ? 'Modo demo · Sin dinero real' : null,
        },
      };
    } catch (err: any) {
      return {
        hasOpenRound: false,
        statusLabel: 'Incidencia técnica · Tickets protegidos',
        headline:
          'Elige un número del 1 al 100. Cada 1 hora se revela el número ganador.',
        phase: 4,
        serverTime: this.clock.now().toISOString(),
        payoutMultiplier: DEFAULT_PAYOUT_MULTIPLIER,
        communityStats: {
          registeredPlayersCount: 0,
          lastRoundPlayersCount: 0,
        },
        registeredPlayersCount: 0,
        lastRoundPlayersCount: 0,
        activeRound: null,
        previousClosedRound: null,
        latestRevealedRound: null,
        incident: {
          roundPublicCode: null,
          reason:
            err?.message ||
            'No se pudo inicializar la ronda por falta de la clave criptográfica externa.',
        },
        environment: {
          isDemo,
          databaseName,
          badgeLabel: isDemo ? 'Modo demo · Sin dinero real' : null,
        },
      };
    }
  }

  /**
   * Historial público de rondas finalizadas:
   * muestra código, fecha, número ganador, secreto revelado y huella SHA-256 para verificación.
   * Mantiene estrictamente privados los nombres, saldos y tickets individuales.
   */
  async listPublicRoundsHistory(limit = 20) {
    await this.ensureActiveRound();

    const rounds = await this.prisma.round.findMany({
      where: {
        tableKey: this.tableKey,
        status: RoundStatus.LIQUIDADA,
        revealedWinningNumber: { not: null },
      },
      orderBy: { closesAt: 'desc' },
      take: Math.min(50, Math.max(1, limit)),
    });

    const roundIds = rounds.map((r) => r.id);
    const winningTickets = await this.prisma.ticket.findMany({
      where: {
        roundId: { in: roundIds },
        status: TicketStatus.GANADOR,
      },
      select: {
        roundId: true,
        ticketCode: true,
        amount: true,
        creditedPayout: true,
        player: {
          select: {
            displayName: true,
            publicId: true,
          },
        },
      },
      orderBy: { creditedPayout: 'desc' },
    });

    const winnersByRound = new Map<
      string,
      Array<{
        ticketCode: string;
        playerName: string;
        playerPublicId: string;
        amount: number;
        prize: number;
      }>
    >();

    for (const t of winningTickets) {
      const list = winnersByRound.get(t.roundId) || [];
      list.push({
        ticketCode: t.ticketCode,
        playerName: t.player.displayName,
        playerPublicId: t.player.publicId,
        amount: t.amount,
        prize: t.creditedPayout,
      });
      winnersByRound.set(t.roundId, list);
    }

    return {
      serverTime: this.clock.now().toISOString(),
      rounds: rounds.map((r) => {
        const roundWinners = winnersByRound.get(r.id) || [];
        return {
          publicCode: r.publicCode,
          status: r.status,
          statusLabel: this.formatRoundStatusLabel(r.status),
          formatVersion: r.formatVersion,
          commitmentHash: r.commitmentHash,
          payoutMultiplier: r.payoutMultiplier,
          openedAt: r.openedAt.toISOString(),
          closesAt: r.closesAt.toISOString(),
          revealedAt: r.revealedAt ? r.revealedAt.toISOString() : null,
          revealedWinningNumber: r.revealedWinningNumber,
          revealedSecretHex: r.revealedSecretHex,
          winnersCount: r.winningTicketsCount ?? roundWinners.length,
          creditedTotalPayout: r.creditedTotalPayout ?? 0,
          winners: roundWinners,
          verificationPreimage:
            r.revealedWinningNumber !== null && r.revealedSecretHex !== null
              ? buildCommitmentPreimage({
                  formatVersion: r.formatVersion,
                  roundPublicCode: r.publicCode,
                  winningNumber: r.revealedWinningNumber,
                  secretHex: r.revealedSecretHex,
                })
              : null,
        };
      }),
    };
  }

  /**
   * Consulta pública de una ronda específica por su `publicCode`.
   * Una vez publicado el resultado, cualquier cliente que consulte esa ronda recibe exactamente el mismo resultado.
   */
  async getPublicRoundByCode(queryCodeOrHash: string) {
    await this.ensureActiveRound();

    const clean = queryCodeOrHash.trim();
    const cleanUpper = clean.toUpperCase();
    const cleanLower = clean.toLowerCase();

    const round = await this.prisma.round.findFirst({
      where: {
        OR: [
          { publicCode: cleanUpper },
          { publicCode: `RD-${cleanUpper.replace(/^RD-/, '')}` },
          { commitmentHash: cleanLower },
          { commitmentHash: { startsWith: cleanLower } },
        ],
      },
      include: {
        tickets: {
          where: { status: TicketStatus.GANADOR },
          select: {
            ticketCode: true,
            amount: true,
            creditedPayout: true,
            player: {
              select: {
                displayName: true,
                publicId: true,
              },
            },
          },
        },
      },
    });

    if (!round) {
      throw new NotFoundException({
        message: `No se encontró ninguna ronda con el código o huella «${clean}».`,
      });
    }

    const roundDto = this.toPublicRoundDto(round);
    const winners = (round.tickets || []).map((t) => ({
      ticketCode: t.ticketCode,
      playerName: t.player.displayName,
      playerPublicId: t.player.publicId,
      amount: t.amount,
      prize: t.creditedPayout,
    }));

    return {
      serverTime: this.clock.now().toISOString(),
      round: {
        ...roundDto,
        winners,
      },
    };
  }

  private assertIdempotentBetMatches(
    existing: Ticket,
    input: PlaceBetInput,
    actorId: string,
  ) {
    if (
      existing.playerId !== actorId ||
      existing.roundPublicId.toUpperCase() !==
        input.roundPublicId.toUpperCase() ||
      existing.chosenNumber !== input.chosenNumber ||
      existing.amount !== input.amount
    ) {
      throw new ConflictException({
        message:
          'La clave de confirmación ya fue utilizada con otra ronda, otro número u otro importe.',
        code: 'IDEMPOTENCY_KEY_PAYLOAD_MISMATCH',
      });
    }
  }

  async placeBet(input: PlaceBetInput, actor: User) {
    const existingTicket = await this.prisma.ticket.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: {
        round: true,
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
          },
        },
      },
    });

    if (existingTicket) {
      this.assertIdempotentBetMatches(existingTicket, input, actor.id);
      return {
        idempotentReplay: true,
        ticket: this.toPlayerTicketDto(existingTicket),
        player: existingTicket.player,
        serverTime: this.clock.now().toISOString(),
      };
    }

    const { operationDay } = getCurrentOperationDay(this.clock.now());

    try {
      return await this.prisma.$transaction(async (tx) => {
        const lockedUsers = await tx.$queryRaw<
          Array<{
            id: string;
            public_id: string;
            display_name: string;
            role: UserRole;
            status: UserStatus;
            balance: number;
            reserved_balance: number;
          }>
        >`SELECT id, public_id, display_name, role, status, balance, reserved_balance FROM users WHERE id = ${actor.id}::uuid FOR UPDATE`;

        const freshPlayer = lockedUsers[0];
        if (!freshPlayer || freshPlayer.status !== UserStatus.ACTIVO) {
          throw new ForbiddenException({
            message: 'Tu cuenta no se encuentra activa para realizar jugadas.',
            code: 'ACCOUNT_NOT_ACTIVE',
          });
        }

        const lockedRounds =
          this.roundRowLockMode === 'FOR_UPDATE'
            ? await tx.$queryRaw<
                Array<{
                  id: string;
                  public_code: string;
                  status: RoundStatus;
                  format_version: string;
                  commitment_hash: string;
                  encrypted_payload: string;
                  encryption_iv: string;
                  encryption_tag: string;
                  payout_multiplier: number;
                  opened_at: Date;
                  closes_at: Date;
                }>
              >`SELECT id, public_code, status, format_version, commitment_hash, encrypted_payload, encryption_iv, encryption_tag, payout_multiplier, opened_at, closes_at FROM rounds WHERE public_code = ${input.roundPublicId} FOR UPDATE`
            : await tx.$queryRaw<
                Array<{
                  id: string;
                  public_code: string;
                  status: RoundStatus;
                  format_version: string;
                  commitment_hash: string;
                  encrypted_payload: string;
                  encryption_iv: string;
                  encryption_tag: string;
                  payout_multiplier: number;
                  opened_at: Date;
                  closes_at: Date;
                }>
              >`SELECT id, public_code, status, format_version, commitment_hash, encrypted_payload, encryption_iv, encryption_tag, payout_multiplier, opened_at, closes_at FROM rounds WHERE public_code = ${input.roundPublicId} FOR SHARE`;

        const targetRound = lockedRounds[0];
        if (!targetRound) {
          throw new NotFoundException({
            message: `No existe la ronda «${input.roundPublicId}».`,
            code: 'ROUND_NOT_FOUND',
          });
        }

        const isDemo = await this.isDemoEnvironment();
        if (!isDemo) {
          const opsStatus = await this.getRealOperationsStatus(tx);
          if (!opsStatus.realBetsEnabled || !opsStatus.realOperationsEnabled) {
            throw new ForbiddenException({
              message:
                'La mesa de apuestas reales se encuentra temporalmente en pausa por el operador hasta la verificación final de mercado y fondos. Tu saldo no fue modificado.',
              code: 'REAL_OPERATIONS_PAUSED',
            });
          }
        }

        const decisionNow = this.clock.now();

        // Comprobación estricta de cierre: las apuestas cierran 60 segundos antes de la hora en punto
        // (minuto 59:00 exacto) para dar paso a la ruleta en vivo
        const roundClosesAtMs = new Date(targetRound.closes_at).getTime();
        const bettingClosesAtMs = roundClosesAtMs - 60_000;

        if (
          targetRound.status !== RoundStatus.ABIERTA ||
          decisionNow.getTime() >= bettingClosesAtMs
        ) {
          throw new ConflictException({
            message: `Las apuestas para la ronda ${targetRound.public_code} cerraron en el minuto 59. La ruleta está por girar en vivo. Tu jugada no fue procesada ni se descontaron monedas.`,
            code: 'ROUND_CLOSED',
            roundPublicId: targetRound.public_code,
          });
        }

        try {
          decryptAndVerifyRoundSecretMaterial({
            roundPublicCode: targetRound.public_code,
            expectedCommitmentHash: targetRound.commitment_hash,
            encryptedPayload: targetRound.encrypted_payload,
            encryptionIv: targetRound.encryption_iv,
            encryptionTag: targetRound.encryption_tag,
          });
        } catch {
          throw new ConflictException({
            message:
              'La mesa presenta una incidencia criptográfica temporal. No se descontaron monedas.',
            code: 'ROUND_INCIDENT',
          });
        }

        if (freshPlayer.balance < input.amount) {
          throw new BadRequestException({
            message: `Saldo disponible insuficiente. Tienes ${freshPlayer.balance} monedas disponibles y tu jugada requiere ${input.amount} monedas.`,
            code: 'INSUFFICIENT_AVAILABLE_BALANCE',
          });
        }

        const multiplier = targetRound.payout_multiplier;
        const possiblePayout = input.amount * multiplier;

        // =========================================================================
        // CONTROL ATÓMICO DE EXPOSICIÓN POR NÚMERO (Fase 6 · Configurable por Edy)
        // Adquiere bloqueo transaccional pg_advisory_xact_lock por (roundId, chosenNumber).
        // Serializa únicamente las apuestas que compiten por el mismo número en la misma ronda,
        // permitiendo que apuestas a números distintos avancen concurrentemente sin bloquearse.
        // =========================================================================
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`exposure:${targetRound.id}:${input.chosenNumber}`}))`;

        const exposureRows = await tx.$queryRaw<
          Array<{ current_exposure: number }>
        >`
          SELECT COALESCE(SUM(possible_payout), 0)::int as current_exposure
          FROM tickets
          WHERE round_id = ${targetRound.id}::uuid AND chosen_number = ${input.chosenNumber}
        `;
        const currentExposure = exposureRows[0]?.current_exposure ?? 0;
        const maxExposure = await this.getMaxExposurePerNumber(tx);

        if (maxExposure > 0 && currentExposure + possiblePayout > maxExposure) {
          throw new ConflictException({
            message: `Límite de exposición superado para el número #${input.chosenNumber}. La mesa admite hasta ${maxExposure} monedas de premio total comprometido para este número (acumulado actual: ${currentExposure} monedas, premio de tu jugada: ${possiblePayout} monedas). Tu saldo no fue modificado.`,
            code: 'MAX_EXPOSURE_EXCEEDED',
            roundPublicId: targetRound.public_code,
            chosenNumber: input.chosenNumber,
            maxAllowed: maxExposure,
            currentExposure,
            requestedPayout: possiblePayout,
          });
        }

        // =========================================================================
        // CONTROL ATÓMICO DE LÍMITE DE APUESTA POR NÚMERO (Configurable por Admin)
        // Valida que el acumulado apostado a este número en la ronda no supere el tope.
        // =========================================================================
        const { defaultLimit, customLimits } = await this.getNumberBetLimitsConfig(tx);
        const specificLimit = customLimits[input.chosenNumber];
        const effectiveNumberLimit = specificLimit !== undefined ? specificLimit : defaultLimit;

        if (effectiveNumberLimit > 0) {
          const wageredRows = await tx.$queryRaw<
            Array<{ current_wagered: number }>
          >`
            SELECT COALESCE(SUM(amount), 0)::int as current_wagered
            FROM tickets
            WHERE round_id = ${targetRound.id}::uuid AND chosen_number = ${input.chosenNumber}
          `;
          const currentWagered = wageredRows[0]?.current_wagered ?? 0;

          if (currentWagered >= effectiveNumberLimit) {
            throw new ConflictException({
              message: `El número #${input.chosenNumber} ha alcanzado el límite máximo de apuestas permitido (${effectiveNumberLimit} monedas). Por favor elige otro número.`,
              code: 'NUMBER_LIMIT_REACHED',
              roundPublicId: targetRound.public_code,
              chosenNumber: input.chosenNumber,
              limit: effectiveNumberLimit,
              currentWagered,
            });
          }

          if (currentWagered + input.amount > effectiveNumberLimit) {
            const availableCupo = Math.max(0, effectiveNumberLimit - currentWagered);
            throw new ConflictException({
              message: `La jugada de ${input.amount} monedas supera el límite de apuesta disponible para el número #${input.chosenNumber} (límite: ${effectiveNumberLimit} monedas, acumulado actual: ${currentWagered} monedas, disponible: ${availableCupo} monedas). Por favor elige otro número o reduce el importe.`,
              code: 'NUMBER_LIMIT_EXCEEDED',
              roundPublicId: targetRound.public_code,
              chosenNumber: input.chosenNumber,
              limit: effectiveNumberLimit,
              currentWagered,
              availableCupo,
            });
          }
        }

        const balanceBefore = freshPlayer.balance;
        const balanceAfter = balanceBefore - input.amount;
        const reservedBefore = freshPlayer.reserved_balance;
        const reservedAfter = reservedBefore;
        const ticketCode = await this.generateUniqueTicketCode(tx);

        const updatedPlayer = await tx.user.update({
          where: { id: freshPlayer.id },
          data: {
            balance: balanceAfter,
          },
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
          },
        });

        const createdTicket = await tx.ticket.create({
          data: {
            ticketCode,
            roundId: targetRound.id,
            roundPublicId: targetRound.public_code,
            playerId: freshPlayer.id,
            chosenNumber: input.chosenNumber,
            amount: input.amount,
            multiplier,
            possiblePayout,
            status: TicketStatus.PENDIENTE,
            creditedPayout: 0,
            commitmentHash: targetRound.commitment_hash,
            idempotencyKey: input.idempotencyKey,
            acceptedAt: decisionNow,
          },
          include: {
            round: true,
          },
        });

        await tx.movement.create({
          data: {
            playerId: freshPlayer.id,
            operatorId: freshPlayer.id,
            type: MovementType.APUESTA,
            status: MovementStatus.CONFIRMADO,
            concept: `Jugada al número ${input.chosenNumber} · Ronda ${targetRound.public_code}`,
            amount: input.amount,
            balanceBefore,
            balanceAfter,
            reservedBefore,
            reservedAfter,
            reference: `Ticket ${ticketCode} (${targetRound.public_code})`,
            idempotencyKey: `mov-${input.idempotencyKey}`,
            ticketId: createdTicket.id,
            operationDay,
            createdAt: decisionNow,
          },
        });

          return {
            idempotentReplay: false,
            ticket: this.toPlayerTicketDto(createdTicket),
            player: updatedPlayer,
            serverTime: decisionNow.toISOString(),
          };
        },
        {
          maxWait: 20000,
          timeout: 30000,
        },
      );
    } catch (err: any) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const replay = await this.prisma.ticket.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: {
            round: true,
            player: {
              select: {
                id: true,
                publicId: true,
                displayName: true,
                balance: true,
                reservedBalance: true,
              },
            },
          },
        });
        if (replay) {
          this.assertIdempotentBetMatches(replay, input, actor.id);
          return {
            idempotentReplay: true,
            ticket: this.toPlayerTicketDto(replay),
            player: replay.player,
            serverTime: this.clock.now().toISOString(),
          };
        }
      }
      throw err;
    }
  }

  async getBetStatusByIdempotencyKey(idempotencyKey: string, actor: User) {
    const key = idempotencyKey.trim();
    const ticket = await this.prisma.ticket.findUnique({
      where: { idempotencyKey: key },
      include: {
        round: true,
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
          },
        },
      },
    });

    const tableState = await this.getPublicTableState();

    if (!ticket) {
      return {
        found: false,
        idempotencyKey: key,
        activeRound: tableState.activeRound,
        previousClosedRound: tableState.previousClosedRound,
        serverTime: tableState.serverTime,
      };
    }

    if (ticket.playerId !== actor.id) {
      throw new ForbiddenException({
        message: 'No tienes permiso para consultar tickets de otra cuenta.',
      });
    }

    return {
      found: true,
      idempotencyKey: key,
      ticket: this.toPlayerTicketDto(ticket),
      player: ticket.player,
      activeRound: tableState.activeRound,
      serverTime: tableState.serverTime,
    };
  }

  async listMyTickets(actor: User, roundPublicId?: string) {
    await this.ensureActiveRound();

    const tickets = await this.prisma.ticket.findMany({
      where: {
        playerId: actor.id,
        ...(roundPublicId
          ? { roundPublicId: roundPublicId.trim().toUpperCase() }
          : {}),
      },
      orderBy: { acceptedAt: 'desc' },
      take: 100,
      include: {
        round: true,
      },
    });

    return {
      serverTime: this.clock.now().toISOString(),
      tickets: tickets.map((t) => this.toPlayerTicketDto(t)),
    };
  }

  async getTicketByCodeForPlayer(ticketCodeOrId: string, actor: User) {
    await this.ensureActiveRound();

    const clean = ticketCodeOrId.trim().toUpperCase();
    const ticket = await this.prisma.ticket.findFirst({
      where: {
        OR: [
          { ticketCode: clean },
          ...(/^[0-9a-fA-F-]{36}$/.test(ticketCodeOrId.trim())
            ? [{ id: ticketCodeOrId.trim() }]
            : []),
        ],
      },
      include: {
        round: true,
      },
    });

    if (!ticket) {
      throw new NotFoundException({
        message: 'No se encontró el ticket solicitado.',
      });
    }

    if (ticket.playerId !== actor.id) {
      throw new ForbiddenException({
        message:
          'Acceso denegado: no puedes consultar tickets de otro jugador.',
      });
    }

    return {
      ticket: this.toPlayerTicketDto(ticket),
    };
  }

  /**
   * Vista de solo lectura para el ADMINISTRADOR:
   * - Si la ronda sigue ABIERTA: muestra tickets, total apostado y exposición por número (sin exponer ganador ni secreto).
   * - Si la ronda cerró / se liquidó: muestra también el resultado publicado, tickets ganadores,
   *   total esperado, total acreditado, tickets pendientes e incidencias registradas.
   */
  async getAdminRoundExposureSummary(roundPublicId?: string) {
    const { activeRound, previousClosedRound, serverNow } =
      await this.ensureActiveRound();

    let targetRound: Round | null = null;
    if (roundPublicId?.trim()) {
      targetRound = await this.prisma.round.findUnique({
        where: { publicCode: roundPublicId.trim().toUpperCase() },
      });
    } else {
      targetRound = activeRound || previousClosedRound;
    }

    const [recentRounds, incidentRounds] = await Promise.all([
      this.prisma.round.findMany({
        where: { tableKey: this.tableKey },
        orderBy: { openedAt: 'desc' },
        take: 15,
      }),
      this.prisma.round.findMany({
        where: {
          tableKey: this.tableKey,
          status: RoundStatus.INCIDENCIA,
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    const [maxExposurePerNumber, realOperations] = await Promise.all([
      this.getMaxExposurePerNumber(),
      this.getRealOperationsStatus(),
    ]);

    if (!targetRound) {
      return {
        serverTime: serverNow.toISOString(),
        round: null,
        totalTickets: 0,
        totalWagered: 0,
        maxPossibleLiability: 0,
        maxExposurePerNumber,
        realOperations,
        settlementMetrics: {
          winningTicketsCount: 0,
          expectedTotalPayout: 0,
          creditedTotalPayout: 0,
          pendingTicketsCount: 0,
          losingTicketsCount: 0,
          hasIncident: false,
          incidentReason: null,
        },
        exposureByNumber: [],
        recentRounds: recentRounds.map((r) => this.toPublicRoundDto(r)),
        incidents: incidentRounds.map((r) => this.toPublicRoundDto(r)),
      };
    }

    const [grouped, statusCounts] = await Promise.all([
      this.prisma.ticket.groupBy({
        by: ['chosenNumber'],
        where: { roundId: targetRound.id },
        _count: { id: true },
        _sum: {
          amount: true,
          possiblePayout: true,
        },
        orderBy: { chosenNumber: 'asc' },
      }),
      this.prisma.ticket.groupBy({
        by: ['status'],
        where: { roundId: targetRound.id },
        _count: { id: true },
        _sum: { creditedPayout: true },
      }),
    ]);

    const mapByNum = new Map<
      number,
      { ticketCount: number; totalAmount: number; potentialPayout: number }
    >();

    let totalTickets = 0;
    let totalWagered = 0;
    let maxPossibleLiability = 0;

    for (const row of grouped) {
      const ticketCount = row._count.id;
      const totalAmount = row._sum.amount ?? 0;
      const potentialPayout = row._sum.possiblePayout ?? 0;

      totalTickets += ticketCount;
      totalWagered += totalAmount;
      if (potentialPayout > maxPossibleLiability) {
        maxPossibleLiability = potentialPayout;
      }

      mapByNum.set(row.chosenNumber, {
        ticketCount,
        totalAmount,
        potentialPayout,
      });
    }

    let pendingTicketsCount = 0;
    let winningTicketsCount = 0;
    let losingTicketsCount = 0;
    let liveCreditedSum = 0;

    for (const stRow of statusCounts) {
      if (stRow.status === TicketStatus.PENDIENTE) {
        pendingTicketsCount = stRow._count.id;
      } else if (stRow.status === TicketStatus.GANADOR) {
        winningTicketsCount = stRow._count.id;
        liveCreditedSum = stRow._sum.creditedPayout ?? 0;
      } else if (stRow.status === TicketStatus.SIN_PREMIO) {
        losingTicketsCount = stRow._count.id;
      }
    }

    const isRevealed =
      targetRound.status !== RoundStatus.ABIERTA &&
      targetRound.status !== RoundStatus.INCIDENCIA &&
      targetRound.revealedWinningNumber !== null;

    const exposureByNumber = Array.from({ length: 100 }, (_, i) => {
      const num = i + 1;
      const entry = mapByNum.get(num);
      return {
        number: num,
        ticketCount: entry?.ticketCount ?? 0,
        totalAmount: entry?.totalAmount ?? 0,
        potentialPayout: entry?.potentialPayout ?? 0,
      };
    });

    return {
      serverTime: serverNow.toISOString(),
      round: this.toPublicRoundDto(targetRound),
      totalTickets,
      totalWagered,
      maxPossibleLiability,
      maxExposurePerNumber,
      realOperations,
      settlementMetrics: {
        winningTicketsCount: isRevealed
          ? targetRound.winningTicketsCount
          : winningTicketsCount,
        expectedTotalPayout: isRevealed ? targetRound.expectedTotalPayout : 0,
        creditedTotalPayout: isRevealed
          ? Math.max(targetRound.creditedTotalPayout, liveCreditedSum)
          : 0,
        pendingTicketsCount,
        losingTicketsCount,
        hasIncident: targetRound.status === RoundStatus.INCIDENCIA,
        incidentReason: targetRound.incidentReason,
      },
      exposureByNumber,
      recentRounds: recentRounds.map((r) => this.toPublicRoundDto(r)),
      incidents: incidentRounds.map((r) => this.toPublicRoundDto(r)),
    };
  }

  /**
   * Panel de Operación y Conciliación para Edy (Fase 5 · exclusivo ADMINISTRADOR):
   * - Resumen por ronda y por fecha (importe apostado, tickets, premios esperados,
   *   premios acreditados, pendientes y diferencia).
   * - Separa estrictamente el resultado del juego (apuestas menos premios) de los movimientos
   *   de caja (recargas, retiros y correcciones), ya que una recarga aumenta el saldo del jugador
   *   en custodia y no es ganancia de la empresa.
   * - Muestra la hora del último cierre automático correcto, las rondas vencidas aún pendientes
   *   y las rondas en incidencia.
   */
  async getAdminOperationsSummary(dateFilter?: string) {
    const serverNow = this.clock.now();
    const { operationDay: currentOperationDay, timezone } =
      getCurrentOperationDay(serverNow);

    const normalizedDate =
      dateFilter && /^\d{4}-\d{2}-\d{2}$/.test(dateFilter.trim())
        ? dateFilter.trim()
        : 'ALL';

    // Cargar todas las rondas con sus tickets y movimientos vinculados
    const [allRounds, allMovements, pendingWithdrawalsAgg, playerCustodyAgg] =
      await Promise.all([
        this.prisma.round.findMany({
          where: { tableKey: this.tableKey },
          orderBy: { openedAt: 'desc' },
          take: 100,
          include: {
            tickets: {
              select: {
                id: true,
                ticketCode: true,
                chosenNumber: true,
                amount: true,
                possiblePayout: true,
                status: true,
                creditedPayout: true,
              },
            },
          },
        }),
        this.prisma.movement.findMany({
          where:
            normalizedDate !== 'ALL'
              ? { operationDay: normalizedDate }
              : undefined,
          select: {
            id: true,
            type: true,
            amount: true,
            operationDay: true,
            ticketId: true,
            prizeTicketId: true,
          },
        }),
        this.prisma.withdrawalRequest.aggregate({
          where: { status: 'PENDIENTE' },
          _count: { id: true },
          _sum: { amount: true },
        }),
        this.prisma.user.aggregate({
          where: { role: UserRole.JUGADOR },
          _count: { id: true },
          _sum: { balance: true, reservedBalance: true },
        }),
      ]);

    // Construir mapa de movimientos de apuesta y premio por ticketId para conciliar contra tickets
    const allTicketMovements = await this.prisma.movement.findMany({
      where: {
        OR: [{ ticketId: { not: null } }, { prizeTicketId: { not: null } }],
      },
      select: {
        type: true,
        amount: true,
        ticketId: true,
        prizeTicketId: true,
        operationDay: true,
      },
    });

    const betMovByTicket = new Map<string, number>();
    const prizeMovByTicket = new Map<string, number>();
    const dateSet = new Set<string>([currentOperationDay]);

    for (const m of allTicketMovements) {
      if (m.operationDay) dateSet.add(m.operationDay);
      if (m.type === MovementType.APUESTA && m.ticketId) {
        betMovByTicket.set(
          m.ticketId,
          (betMovByTicket.get(m.ticketId) ?? 0) + m.amount,
        );
      }
      if (m.type === MovementType.PREMIO && m.prizeTicketId) {
        prizeMovByTicket.set(
          m.prizeTicketId,
          (prizeMovByTicket.get(m.prizeTicketId) ?? 0) + m.amount,
        );
      }
    }

    const allCashierDays = await this.prisma.movement.findMany({
      distinct: ['operationDay'],
      select: { operationDay: true },
      orderBy: { operationDay: 'desc' },
      take: 30,
    });
    for (const d of allCashierDays) {
      if (d.operationDay) dateSet.add(d.operationDay);
    }

    const roundsFormatted = allRounds.map((r) => {
      const roundOpDay = getCurrentOperationDay(r.closesAt).operationDay;
      dateSet.add(roundOpDay);

      const isRevealed =
        r.status !== RoundStatus.ABIERTA &&
        r.status !== RoundStatus.INCIDENCIA &&
        r.revealedWinningNumber !== null;

      let totalTickets = 0;
      let totalWagered = 0;
      let winningTicketsCount = 0;
      let losingTicketsCount = 0;
      let pendingTicketsCount = 0;
      let calculatedExpectedPayout = 0;
      let ticketCreditedSum = 0;
      let betMovementsAmount = 0;
      let prizeMovementsAmount = 0;
      let discrepantTicketsCount = 0;

      for (const t of r.tickets) {
        totalTickets += 1;
        totalWagered += t.amount;
        ticketCreditedSum += t.creditedPayout;

        const betMovAmt = betMovByTicket.get(t.id) ?? 0;
        const prizeMovAmt = prizeMovByTicket.get(t.id) ?? 0;
        betMovementsAmount += betMovAmt;
        prizeMovementsAmount += prizeMovAmt;

        if (t.status === TicketStatus.PENDIENTE) {
          pendingTicketsCount += 1;
        } else if (t.status === TicketStatus.GANADOR) {
          winningTicketsCount += 1;
        } else if (t.status === TicketStatus.SIN_PREMIO) {
          losingTicketsCount += 1;
        }

        const isTicketWinner =
          isRevealed && t.chosenNumber === r.revealedWinningNumber;
        if (isTicketWinner) {
          calculatedExpectedPayout += t.possiblePayout;
        }

        const expectedForTicket = isTicketWinner ? t.possiblePayout : 0;
        const hasTicketDiscrepancy =
          betMovAmt !== t.amount ||
          (r.status !== RoundStatus.ABIERTA &&
            (t.status === TicketStatus.PENDIENTE ||
              t.creditedPayout !== expectedForTicket ||
              prizeMovAmt !== expectedForTicket));

        if (hasTicketDiscrepancy) {
          discrepantTicketsCount += 1;
        }
      }

      const expectedTotalPayout = isRevealed
        ? Math.max(r.expectedTotalPayout, calculatedExpectedPayout)
        : 0;
      const creditedTotalPayout = isRevealed
        ? Math.max(r.creditedTotalPayout, prizeMovementsAmount, ticketCreditedSum)
        : prizeMovementsAmount;
      const pendingPayoutAmount = Math.max(
        0,
        expectedTotalPayout - creditedTotalPayout,
      );
      const discrepancyAmount =
        expectedTotalPayout -
        creditedTotalPayout +
        (totalWagered - betMovementsAmount);
      const isOverduePending =
        r.closesAt.getTime() <= serverNow.getTime() &&
        (r.status === RoundStatus.ABIERTA ||
          r.status === RoundStatus.CERRADA_PENDIENTE);

      const hasDiscrepancy =
        discrepancyAmount !== 0 ||
        discrepantTicketsCount > 0 ||
        isOverduePending ||
        r.status === RoundStatus.INCIDENCIA;

      return {
        publicCode: r.publicCode,
        operationDay: roundOpDay,
        status: r.status,
        statusLabel: this.formatRoundStatusLabel(r.status),
        openedAt: r.openedAt.toISOString(),
        closesAt: r.closesAt.toISOString(),
        closedAt: r.closedAt ? r.closedAt.toISOString() : null,
        revealedAt:
          isRevealed && r.revealedAt ? r.revealedAt.toISOString() : null,
        settledAt: r.settledAt ? r.settledAt.toISOString() : null,
        revealedWinningNumber: isRevealed ? r.revealedWinningNumber : null,
        incidentReason: r.incidentReason,
        totalTickets,
        totalWagered,
        winningTicketsCount: isRevealed
          ? Math.max(r.winningTicketsCount, winningTicketsCount)
          : winningTicketsCount,
        losingTicketsCount,
        pendingTicketsCount,
        expectedTotalPayout,
        creditedTotalPayout,
        pendingPayoutAmount,
        discrepancyAmount,
        discrepantTicketsCount,
        betMovementsAmount,
        prizeMovementsAmount,
        netRoundGameResult: totalWagered - creditedTotalPayout,
        isOverduePending,
        hasDiscrepancy,
      };
    });

    const filteredRounds =
      normalizedDate === 'ALL'
        ? roundsFormatted
        : roundsFormatted.filter((r) => r.operationDay === normalizedDate);

    // 1. Monitor de cierre automático, rondas vencidas pendientes e incidencias
    const latestSettledRound = allRounds.find(
      (r) => r.status === RoundStatus.LIQUIDADA && r.settledAt !== null,
    );
    const effectiveLastAutoCloseAt =
      this.lastSuccessfulAutoCloseAt ??
      latestSettledRound?.settledAt ??
      latestSettledRound?.revealedAt ??
      null;

    const overduePendingRounds = roundsFormatted.filter(
      (r) =>
        r.isOverduePending ||
        (r.status === RoundStatus.CERRADA_PENDIENTE &&
          r.pendingTicketsCount > 0),
    );
    const incidentRounds = roundsFormatted.filter(
      (r) => r.status === RoundStatus.INCIDENCIA,
    );

    // 2. Resultado agregado del juego (Apuestas menos Premios) en la fecha seleccionada
    let gameTotalTickets = 0;
    let gameTotalWagered = 0;
    let gameTotalExpectedPrizes = 0;
    let gameTotalCreditedPrizes = 0;
    let gameTotalPendingPrizes = 0;
    let gameTotalDiscrepancy = 0;
    let settledRoundsCount = 0;
    let openRoundsCount = 0;
    let pendingClosedRoundsCount = 0;
    let incidentRoundsCount = 0;

    for (const r of filteredRounds) {
      gameTotalTickets += r.totalTickets;
      gameTotalWagered += r.totalWagered;
      gameTotalExpectedPrizes += r.expectedTotalPayout;
      gameTotalCreditedPrizes += r.creditedTotalPayout;
      gameTotalPendingPrizes += r.pendingPayoutAmount;
      gameTotalDiscrepancy += r.discrepancyAmount;

      if (r.status === RoundStatus.LIQUIDADA) settledRoundsCount += 1;
      if (r.status === RoundStatus.ABIERTA) openRoundsCount += 1;
      if (r.status === RoundStatus.CERRADA_PENDIENTE)
        pendingClosedRoundsCount += 1;
      if (r.status === RoundStatus.INCIDENCIA) incidentRoundsCount += 1;
    }

    // 3. Movimientos de Caja en la fecha seleccionada (separados del resultado del juego)
    const cashierBuckets = {
      recharges: { count: 0, totalAmount: 0 },
      withdrawalsReserved: { count: 0, totalAmount: 0 },
      withdrawalsPaid: { count: 0, totalAmount: 0 },
      withdrawalsCancelled: { count: 0, totalAmount: 0 },
      correctionsAdd: { count: 0, totalAmount: 0 },
      correctionsSubtract: { count: 0, totalAmount: 0 },
    };

    for (const m of allMovements) {
      if (m.type === MovementType.RECARGA) {
        cashierBuckets.recharges.count += 1;
        cashierBuckets.recharges.totalAmount += m.amount;
      } else if (m.type === MovementType.RETIRO_RESERVA) {
        cashierBuckets.withdrawalsReserved.count += 1;
        cashierBuckets.withdrawalsReserved.totalAmount += m.amount;
      } else if (m.type === MovementType.RETIRO_PAGO) {
        cashierBuckets.withdrawalsPaid.count += 1;
        cashierBuckets.withdrawalsPaid.totalAmount += m.amount;
      } else if (m.type === MovementType.RETIRO_CANCELACION) {
        cashierBuckets.withdrawalsCancelled.count += 1;
        cashierBuckets.withdrawalsCancelled.totalAmount += m.amount;
      } else if (m.type === MovementType.CORRECCION_SUMA) {
        cashierBuckets.correctionsAdd.count += 1;
        cashierBuckets.correctionsAdd.totalAmount += m.amount;
      } else if (m.type === MovementType.CORRECCION_RESTA) {
        cashierBuckets.correctionsSubtract.count += 1;
        cashierBuckets.correctionsSubtract.totalAmount += m.amount;
      }
    }

    const availableDates = Array.from(dateSet).sort().reverse();

    return {
      serverTime: serverNow.toISOString(),
      selectedDate: normalizedDate,
      currentOperationDay,
      timezone,
      availableDates,
      autoCloseMonitor: {
        lastSuccessfulAutoCloseAt: effectiveLastAutoCloseAt
          ? effectiveLastAutoCloseAt.toISOString()
          : null,
        lastAutoCloseSource:
          this.lastAutoCloseSource ??
          (latestSettledRound ? 'CRON_O_CICLO_PREVIO' : null),
        lastSettledRoundCode: latestSettledRound?.publicCode ?? null,
        overduePendingCount: overduePendingRounds.length,
        overduePendingRounds,
        incidentCount: incidentRounds.length,
        incidentRounds,
      },
      gameResult: {
        roundsCount: filteredRounds.length,
        settledRoundsCount,
        openRoundsCount,
        pendingClosedRoundsCount,
        incidentRoundsCount,
        totalTickets: gameTotalTickets,
        totalWagered: gameTotalWagered,
        totalExpectedPrizes: gameTotalExpectedPrizes,
        totalCreditedPrizes: gameTotalCreditedPrizes,
        totalPendingPrizes: gameTotalPendingPrizes,
        totalDiscrepancy: gameTotalDiscrepancy,
        netGameResult: gameTotalWagered - gameTotalCreditedPrizes,
      },
      cashierSummary: {
        note: 'Una recarga aumenta el saldo del jugador en custodia; no es ganancia de la empresa.',
        recharges: cashierBuckets.recharges,
        withdrawalsReservedInPeriod: cashierBuckets.withdrawalsReserved,
        withdrawalsCurrentlyPending: {
          count: pendingWithdrawalsAgg._count.id,
          totalAmount: pendingWithdrawalsAgg._sum.amount ?? 0,
        },
        withdrawalsPaid: cashierBuckets.withdrawalsPaid,
        withdrawalsCancelled: cashierBuckets.withdrawalsCancelled,
        correctionsAdd: cashierBuckets.correctionsAdd,
        correctionsSubtract: cashierBuckets.correctionsSubtract,
        playerCustodyTotals: {
          playersCount: playerCustodyAgg._count.id,
          totalAvailableBalance: playerCustodyAgg._sum.balance ?? 0,
          totalReservedBalance: playerCustodyAgg._sum.reservedBalance ?? 0,
        },
      },
      rounds: filteredRounds,
    };
  }

  /**
   * Detalle de conciliación de una ronda específica (Fase 5 · exclusivo ADMINISTRADOR):
   * - Permite abrir cualquier ronda e identificar los tickets exactos que explican una diferencia
   *   (tickets ganadores aún pendientes, tickets sin movimiento de apuesta o premio, o rondas en incidencia).
   */
  async getAdminRoundReconciliationDetail(roundPublicCode: string) {
    const serverNow = this.clock.now();
    const cleanCode = roundPublicCode.trim().toUpperCase();

    const round = await this.prisma.round.findUnique({
      where: { publicCode: cleanCode },
      include: {
        tickets: {
          orderBy: { acceptedAt: 'asc' },
          include: {
            player: {
              select: {
                id: true,
                publicId: true,
                displayName: true,
                status: true,
                balance: true,
                reservedBalance: true,
              },
            },
            movement: {
              select: {
                id: true,
                amount: true,
                reference: true,
                createdAt: true,
              },
            },
            prizeMovement: {
              select: {
                id: true,
                amount: true,
                reference: true,
                createdAt: true,
              },
            },
          },
        },
      },
    });

    if (!round) {
      throw new NotFoundException({
        message: `No se encontró la ronda «${cleanCode}».`,
      });
    }

    const isRevealed =
      round.status !== RoundStatus.ABIERTA &&
      round.status !== RoundStatus.INCIDENCIA &&
      round.revealedWinningNumber !== null;

    let totalTickets = 0;
    let totalWagered = 0;
    let betMovementsAmount = 0;
    let winningTicketsCount = 0;
    let pendingTicketsCount = 0;
    let losingTicketsCount = 0;
    let expectedTotalPayout = 0;
    let creditedTotalPayout = 0;

    const ticketDetails = round.tickets.map((t) => {
      totalTickets += 1;
      totalWagered += t.amount;

      const betMovAmt = t.movement?.amount ?? 0;
      betMovementsAmount += betMovAmt;

      const prizeMovAmt = t.prizeMovement?.amount ?? 0;
      creditedTotalPayout += prizeMovAmt;

      if (t.status === TicketStatus.PENDIENTE) pendingTicketsCount += 1;
      else if (t.status === TicketStatus.GANADOR) winningTicketsCount += 1;
      else if (t.status === TicketStatus.SIN_PREMIO) losingTicketsCount += 1;

      const isWinningNumber =
        isRevealed && t.chosenNumber === round.revealedWinningNumber;
      const expectedPayout = isWinningNumber ? t.possiblePayout : 0;
      expectedTotalPayout += expectedPayout;

      const prizeDiscrepancy = expectedPayout - prizeMovAmt;
      const betDiscrepancy = t.amount - betMovAmt;

      let explainsDifference = false;
      let differenceReason: string | null = null;

      if (betDiscrepancy !== 0) {
        explainsDifference = true;
        differenceReason = `Diferencia en débito de apuesta: ticket=${t.amount}, movimiento=${betMovAmt}`;
      } else if (round.status === RoundStatus.INCIDENCIA) {
        explainsDifference = true;
        differenceReason = `Ronda en INCIDENCIA (${round.incidentReason || 'fallo de verificación'}): ticket protegido en estado ${t.status}`;
      } else if (
        round.status !== RoundStatus.ABIERTA &&
        t.status === TicketStatus.PENDIENTE
      ) {
        explainsDifference = true;
        differenceReason = isWinningNumber
          ? `Ticket ganador pendiente de liquidar (+${expectedPayout} monedas por acreditar)`
          : 'Ticket pendiente de marcar como Sin premio';
      } else if (
        isRevealed &&
        (prizeDiscrepancy !== 0 || t.creditedPayout !== expectedPayout)
      ) {
        explainsDifference = true;
        differenceReason = `Diferencia en premio: esperado=${expectedPayout}, acreditado en ticket=${t.creditedPayout}, movimiento=${prizeMovAmt}`;
      }

      return {
        id: t.id,
        ticketCode: t.ticketCode,
        playerPublicId: t.player.publicId,
        playerDisplayName: t.player.displayName,
        playerStatus: t.player.status,
        chosenNumber: t.chosenNumber,
        amount: t.amount,
        multiplier: t.multiplier,
        possiblePayout: t.possiblePayout,
        status: t.status,
        statusLabel: this.formatTicketStatusLabel(t.status),
        isWinningNumber,
        expectedPayout,
        creditedPayout: t.creditedPayout,
        betMovementAmount: betMovAmt,
        prizeMovementAmount: prizeMovAmt,
        payoutReference:
          t.payoutReference ?? t.prizeMovement?.reference ?? null,
        acceptedAt: t.acceptedAt.toISOString(),
        resolvedAt: t.resolvedAt ? t.resolvedAt.toISOString() : null,
        discrepancyAmount: prizeDiscrepancy + betDiscrepancy,
        explainsDifference,
        differenceReason,
      };
    });

    // Ordenar primero los tickets que explican diferencias y luego los ganadores
    ticketDetails.sort((a, b) => {
      if (a.explainsDifference !== b.explainsDifference) {
        return a.explainsDifference ? -1 : 1;
      }
      if (a.isWinningNumber !== b.isWinningNumber) {
        return a.isWinningNumber ? -1 : 1;
      }
      return a.ticketCode.localeCompare(b.ticketCode);
    });

    const discrepancyTickets = ticketDetails.filter(
      (t) => t.explainsDifference,
    );
    const pendingPayoutAmount = Math.max(
      0,
      expectedTotalPayout - creditedTotalPayout,
    );
    const discrepancyAmount =
      expectedTotalPayout -
      creditedTotalPayout +
      (totalWagered - betMovementsAmount);

    return {
      serverTime: serverNow.toISOString(),
      round: {
        ...this.toPublicRoundDto(round),
        operationDay: getCurrentOperationDay(round.closesAt).operationDay,
        totalTickets,
        totalWagered,
        betMovementsAmount,
        winningTicketsCount: isRevealed
          ? Math.max(round.winningTicketsCount, winningTicketsCount)
          : winningTicketsCount,
        losingTicketsCount,
        pendingTicketsCount,
        expectedTotalPayout,
        creditedTotalPayout,
        pendingPayoutAmount,
        discrepancyAmount,
        netRoundGameResult: totalWagered - creditedTotalPayout,
        hasDiscrepancy:
          discrepancyAmount !== 0 ||
          discrepancyTickets.length > 0 ||
          round.status === RoundStatus.INCIDENCIA,
      },
      discrepancyTicketsCount: discrepancyTickets.length,
      discrepancyTickets,
      tickets: ticketDetails,
    };
  }
}
