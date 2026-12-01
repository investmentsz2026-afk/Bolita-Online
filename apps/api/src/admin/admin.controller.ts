import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { MovementType, Prisma, UserRole, WithdrawalStatus } from '@prisma/client';
import { z } from 'zod';
import { validateWithZod } from '../auth/auth.schemas';
import {
  AuthenticatedRequest,
  Roles,
  SessionAuthGuard,
} from '../auth/session-auth.guard';
import { getCurrentOperationDay } from '../common/operation-time';
import { PrismaService } from '../prisma/prisma.service';
import { TableService } from '../table/table.service';
import {
  balanceCorrectionSchema,
  cancelWithdrawalSchema,
  confirmWithdrawalPaymentSchema,
  createStaffSchema,
  rechargeSchema,
  reserveWithdrawalSchema,
  updatePlayerStatusSchema,
  updateStaffSchema,
} from './cashier.schemas';
import { CashierService } from './cashier.service';

const listPlayersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(10),
  publicId: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((val) => (val ? val.toUpperCase() : undefined)),
});

const listWithdrawalsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(15),
  status: z.enum(['PENDIENTE', 'PAGADO', 'CANCELADO']).optional(),
  publicId: z.string().trim().max(32).optional(),
});

const listMovementsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  type: z
    .enum([
      'RECARGA',
      'RETIRO_RESERVA',
      'RETIRO_PAGO',
      'RETIRO_CANCELACION',
      'CORRECCION_SUMA',
      'CORRECCION_RESTA',
      'BONO_BIENVENIDA',
      'BONO_REFERIDO',
    ])
    .optional(),
  publicId: z.string().trim().max(32).optional(),
});

@Controller('admin')
@UseGuards(SessionAuthGuard)
export class AdminController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cashierService: CashierService,
    private readonly tableService: TableService,
  ) {}

  /**
   * Vista de solo lectura de la ronda para el ADMINISTRADOR:
   * muestra ronda, número de tickets, importe total apostado y el premio total
   * que correspondería a cada número si saliera ganador (sin exponer ganador ni secreto).
   */
  @Get('round-summary')
  @Roles(UserRole.ADMINISTRADOR)
  async getRoundSummary(
    @Query('roundPublicId') roundPublicId: string | undefined,
  ) {
    return this.tableService.getAdminRoundExposureSummary(roundPublicId);
  }

  /**
   * Configuración de límite de exposición de premio por número (Fase 6 · Edy)
   */
  @Get('exposure-limit')
  @Roles(UserRole.ADMINISTRADOR)
  async getExposureLimit() {
    const limit = await this.tableService.getMaxExposurePerNumber();
    return { maxExposurePerNumber: limit };
  }

  @Post('exposure-limit')
  @Roles(UserRole.ADMINISTRADOR)
  async setExposureLimit(@Body() body: { maxExposurePerNumber?: number }) {
    const limit = body?.maxExposurePerNumber ?? 0;
    const updated = await this.tableService.setMaxExposurePerNumber(limit);
    return {
      message:
        updated > 0
          ? `Límite de exposición configurado en ${updated} monedas por número.`
          : 'Límite de exposición desactivado (sin tope de premio por número).',
      maxExposurePerNumber: updated,
    };
  }

  /**
   * Módulo de Administración de Límites de Apuestas por Número:
   * Consulta el estado de los 100 números, límites asignados y saturación en la ronda activa.
   */
  @Get('number-limits')
  @Roles(UserRole.ADMINISTRADOR)
  async getNumberLimits(@Query('roundPublicId') roundPublicId?: string) {
    return this.tableService.getAdminNumberLimitsSummary(roundPublicId);
  }

  /**
   * Guarda o actualiza límites de apuesta por número o límite por defecto general.
   */
  @Post('number-limits')
  @Roles(UserRole.ADMINISTRADOR)
  async setNumberLimits(
    @Body()
    body: {
      defaultLimit?: number;
      number?: number;
      limit?: number;
      customLimits?: Record<number, number>;
      clearAll?: boolean;
    },
  ) {
    const updated = await this.tableService.setNumberBetLimitsConfig(body);
    return {
      message: 'Configuración de límites de apuesta guardada con éxito.',
      ...updated,
    };
  }

  /**
   * Control explícito de operaciones en producción (Killswitch · Fase 6 · Edy)
   */
  @Get('operations-toggle')
  @Roles(UserRole.ADMINISTRADOR)
  async getOperationsStatus() {
    return this.tableService.getRealOperationsStatus();
  }

  @Post('operations-toggle')
  @Roles(UserRole.ADMINISTRADOR)
  async setOperationsStatus(
    @Body()
    body: {
      realOperationsEnabled: boolean;
      realBetsEnabled?: boolean;
      realRechargesEnabled?: boolean;
    },
  ) {
    const status = await this.tableService.setRealOperationsStatus(body);
    return {
      message: status.realOperationsEnabled
        ? 'Operaciones reales activadas por el operador.'
        : 'Operaciones reales desactivadas/pausadas por el operador.',
      ...status,
    };
  }

  /**
   * Panel de Operación y Conciliación para Edy (Fase 5 · exclusivo ADMINISTRADOR):
   * - Resumen por ronda y por fecha (apostado, tickets, premios esperados, acreditados, pendientes y diferencia).
   * - Resultado neto del juego (apuestas menos premios) separado de movimientos de caja (recargas, retiros, correcciones).
   * - Estado del último cierre automático correcto, rondas vencidas aún pendientes y rondas en incidencia.
   */
  @Get('operations-summary')
  @Roles(UserRole.ADMINISTRADOR)
  async getOperationsSummary(@Query('date') date: string | undefined) {
    return this.tableService.getAdminOperationsSummary(date);
  }

  /**
   * Detalle de conciliación de una ronda específica (Fase 5 · exclusivo ADMINISTRADOR):
   * - Identifica los tickets exactos que explican cualquier diferencia entre premios esperados y acreditados.
   */
  @Get('rounds/:publicCode/reconciliation')
  @Roles(UserRole.ADMINISTRADOR)
  async getRoundReconciliationDetail(@Param('publicCode') publicCode: string) {
    return this.tableService.getAdminRoundReconciliationDetail(publicCode);
  }

  /**
   * Directorio completo de jugadores registrados (exclusivo para ADMINISTRADOR).
   */
  @Get('players')
  @Roles(UserRole.ADMINISTRADOR)
  async listPlayers(@Query() rawQuery: unknown) {
    const query = validateWithZod(listPlayersQuerySchema, rawQuery);
    const { page, pageSize, publicId } = query;

    const totalRegisteredPlayers = await this.prisma.user.count({
      where: { role: UserRole.JUGADOR },
    });

    const whereClause: Prisma.UserWhereInput = {
      role: UserRole.JUGADOR,
      ...(publicId
        ? {
            publicId: {
              contains: publicId,
              mode: 'insensitive',
            },
          }
        : {}),
    };

    const [matchingCount, items] = await Promise.all([
      this.prisma.user.count({ where: whereClause }),
      this.prisma.user.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          publicId: true,
          displayName: true,
          email: true,
          role: true,
          status: true,
          balance: true,
          reservedBalance: true,
          createdAt: true,
        },
      }),
    ]);

    const totalPages = Math.max(1, Math.ceil(matchingCount / pageSize));

    return {
      totalRegisteredPlayers,
      matchingCount,
      page,
      pageSize,
      totalPages,
      queryPublicId: publicId || null,
      players: items.map((item) => ({
        id: item.id,
        publicId: item.publicId,
        displayName: item.displayName,
        email: item.email,
        role: item.role,
        status: item.status,
        balance: item.balance,
        reservedBalance: item.reservedBalance,
        createdAt: item.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Estado de acceso, rol, zona horaria operativa y cupo diario del personal (ADMINISTRADOR y MODERADOR).
   */
  @Get('staff-access')
  @Roles(UserRole.MODERADOR, UserRole.ADMINISTRADOR)
  async getStaffAccess(@Req() req: AuthenticatedRequest) {
    const user = req.user!;
    const { operationDay, timezone, serverTimeIso } = getCurrentOperationDay();

    if (user.role === UserRole.MODERADOR) {
      const quota = await this.cashierService.getModeratorQuotaStatus(user.id);
      return {
        role: user.role,
        status: user.status,
        displayName: user.displayName,
        publicId: user.publicId,
        canAccessDirectory: false,
        operationDay,
        timezone,
        serverTimeIso,
        quota,
        title: 'Caja de Moderador',
        description:
          'Puedes buscar un jugador por su ID público exacto y acreditar recargas dentro de tu límite diario asignado.',
        permissions: [
          {
            code: 'BUSQUEDA_ID_EXACTO',
            label: 'Buscar jugador por ID público exacto (ej. BL-7K4M9Q)',
            granted: true,
          },
          {
            code: 'ACREDITAR_RECARGAS_CUPO',
            label: `Acreditar recargas dentro de tu límite diario (${quota.dailyLimit} monedas/día)`,
            granted: true,
          },
          {
            code: 'RETIROS_CORRECCIONES_BLOQUEOS',
            label: 'Gestionar retiros, aplicar correcciones o bloquear cuentas',
            granted: false,
            note: 'Reservado exclusivamente para ADMINISTRADOR.',
          },
          {
            code: 'DIRECTORIO_Y_PERSONAL',
            label: 'Consultar directorio completo o gestionar personal y límites',
            granted: false,
            note: 'Reservado exclusivamente para ADMINISTRADOR.',
          },
        ],
      };
    }

    return {
      role: user.role,
      status: user.status,
      displayName: user.displayName,
      publicId: user.publicId,
      canAccessDirectory: true,
      operationDay,
      timezone,
      serverTimeIso,
      quota: null,
      title: 'Panel de Administración y Caja',
      description:
        'Control completo de caja (recargas, retiros y correcciones), directorio de jugadores, bloqueos y gestión de personal.',
      permissions: [
        {
          code: 'CAJA_COMPLETA',
          label: 'Acreditar recargas, reservar/pagar/cancelar retiros y aplicar correcciones',
          granted: true,
        },
        {
          code: 'DIRECTORIO_Y_BLOQUEOS',
          label: 'Consultar directorio completo y bloquear o desbloquear jugadores',
          granted: true,
        },
        {
          code: 'GESTION_PERSONAL_Y_LIMITES',
          label: 'Crear cuentas de personal y configurar límites diarios de moderadores',
          granted: true,
        },
      ],
    };
  }

  /**
   * Busca un jugador por ID público exacto para operar en Caja (ADMINISTRADOR y MODERADOR).
   */
  @Get('cashier/player/:publicId')
  @Roles(UserRole.MODERADOR, UserRole.ADMINISTRADOR)
  async lookupPlayer(
    @Param('publicId') publicId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.cashierService.lookupPlayerByExactPublicId(
      publicId,
      req.user!,
    );
  }

  /**
   * Consulta el estado de una operación por su idempotencyKey antes de reintentar tras error de red.
   */
  @Get('cashier/operations/:idempotencyKey')
  @Roles(UserRole.MODERADOR, UserRole.ADMINISTRADOR)
  async getOperationStatus(
    @Param('idempotencyKey') idempotencyKey: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.cashierService.getOperationStatusByKey(
      idempotencyKey,
      req.user!,
    );
  }

  /**
   * Acredita una recarga de monedas (ADMINISTRADOR sin límite, MODERADOR dentro de su límite diario).
   */
  @Post('cashier/recharges')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.MODERADOR, UserRole.ADMINISTRADOR)
  async rechargePlayer(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = validateWithZod(rechargeSchema, body);
    const result = await this.cashierService.processRecharge(input, req.user!);
    const quota =
      req.user!.role === UserRole.MODERADOR
        ? await this.cashierService.getModeratorQuotaStatus(req.user!.id)
        : null;

    return {
      ...result,
      quota,
    };
  }

  /**
   * Reserva un retiro moviendo monedas de disponible a reservado (exclusivo ADMINISTRADOR).
   */
  @Post('cashier/withdrawals/reserve')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMINISTRADOR)
  async reserveWithdrawal(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = validateWithZod(reserveWithdrawalSchema, body);
    return this.cashierService.reserveWithdrawal(input, req.user!);
  }

  /**
   * Marca un retiro reservado como pagado consumiendo la reserva (exclusivo ADMINISTRADOR).
   */
  @Post('cashier/withdrawals/:id/pay')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMINISTRADOR)
  async confirmWithdrawalPayment(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = validateWithZod(confirmWithdrawalPaymentSchema, body);
    return this.cashierService.confirmWithdrawalPayment(id, input, req.user!);
  }

  /**
   * Cancela un retiro reservado liberando las monedas al disponible (exclusivo ADMINISTRADOR).
   */
  @Post('cashier/withdrawals/:id/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMINISTRADOR)
  async cancelWithdrawal(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = validateWithZod(cancelWithdrawalSchema, body);
    return this.cashierService.cancelWithdrawal(id, input, req.user!);
  }

  /**
   * Aplica una corrección justificada de saldo (+ o -) (exclusivo ADMINISTRADOR).
   */
  @Post('cashier/corrections')
  @HttpCode(HttpStatus.OK)
  @Roles(UserRole.ADMINISTRADOR)
  async applyCorrection(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = validateWithZod(balanceCorrectionSchema, body);
    return this.cashierService.applyBalanceCorrection(input, req.user!);
  }

  /**
   * Bloquea o desbloquea a un jugador sin alterar su saldo (exclusivo ADMINISTRADOR).
   */
  @Patch('players/:publicId/status')
  @Roles(UserRole.ADMINISTRADOR)
  async updatePlayerStatus(
    @Param('publicId') publicId: string,
    @Body() body: unknown,
  ) {
    const input = validateWithZod(updatePlayerStatusSchema, body);
    return this.cashierService.updatePlayerStatus(publicId, input);
  }

  /**
   * Lista de retiros pendientes, pagados o cancelados (exclusivo ADMINISTRADOR).
   */
  @Get('withdrawals')
  @Roles(UserRole.ADMINISTRADOR)
  async listWithdrawals(@Query() rawQuery: unknown) {
    const query = validateWithZod(listWithdrawalsQuerySchema, rawQuery);
    return this.cashierService.listWithdrawals({
      page: query.page,
      pageSize: query.pageSize,
      status: query.status as WithdrawalStatus | undefined,
      publicId: query.publicId,
    });
  }

  /**
   * Historial de movimientos de caja (ADMINISTRADOR ve todo; MODERADOR ve sus recargas).
   */
  @Get('movements')
  @Roles(UserRole.MODERADOR, UserRole.ADMINISTRADOR)
  async listMovements(
    @Query() rawQuery: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const query = validateWithZod(listMovementsQuerySchema, rawQuery);
    return this.cashierService.listMovements(
      {
        page: query.page,
        pageSize: query.pageSize,
        type: query.type as MovementType | undefined,
        publicId: query.publicId,
      },
      req.user!,
    );
  }

  /**
   * Lista de cuentas de personal con su límite diario y consumo de hoy (exclusivo ADMINISTRADOR).
   */
  @Get('staff')
  @Roles(UserRole.ADMINISTRADOR)
  async listStaff() {
    return this.cashierService.listStaffMembers();
  }

  /**
   * Crea una cuenta de personal MODERADOR o ADMINISTRADOR (exclusivo ADMINISTRADOR).
   */
  @Post('staff')
  @Roles(UserRole.ADMINISTRADOR)
  async createStaff(@Body() body: unknown) {
    const input = validateWithZod(createStaffSchema, body);
    return this.cashierService.createStaffMember(input);
  }

  /**
   * Actualiza rol, estado o límite diario de un miembro del personal (exclusivo ADMINISTRADOR).
   */
  @Patch('staff/:id')
  @Roles(UserRole.ADMINISTRADOR)
  async updateStaff(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = validateWithZod(updateStaffSchema, body);
    return this.cashierService.updateStaffMember(id, input, req.user!);
  }
}
