import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { validateWithZod } from '../auth/auth.schemas';
import {
  AuthenticatedRequest,
  SessionAuthGuard,
} from '../auth/session-auth.guard';
import { placeBetSchema } from './table.schemas';
import { TableService } from './table.service';

@Controller('table')
export class TableController {
  constructor(private readonly tableService: TableService) {}

  @Get('status')
  async getStatus() {
    return this.tableService.getPublicTableState();
  }

  /**
   * Consulta pública de límites y números saturados en la ronda activa para jugadores.
   */
  @Get('number-limits')
  async getNumberLimits() {
    return this.tableService.getPublicNumberLimits();
  }

  /**
   * Historial público de rondas finalizadas y verificables (sin datos privados de jugadores).
   */
  @Get('rounds/history')
  async listRoundsHistory(@Query('limit') limitRaw?: string) {
    const limit = limitRaw ? Number(limitRaw) : 20;
    return this.tableService.listPublicRoundsHistory(
      Number.isFinite(limit) ? limit : 20,
    );
  }

  /**
   * Consulta pública de una ronda específica por su código (ej. RD-XXXXXX).
   */
  @Get('rounds/:publicCode')
  async getRoundByCode(@Param('publicCode') publicCode: string) {
    return this.tableService.getPublicRoundByCode(publicCode);
  }

  /**
   * Tarea automática compatible con Vercel Cron (`GET` o `POST /api/table/cron/settle`).
   * Procesa el cierre de rondas vencidas, descifra y verifica la huella SHA-256,
   * acredita premios a los tickets ganadores y abre la siguiente ronda aunque no haya
   * ningún navegador conectado. Es segura frente a invocaciones repetidas o concurrentes.
   */
  @Get('cron/settle')
  @HttpCode(HttpStatus.OK)
  async runVercelCronGet(@Headers('authorization') authHeader?: string) {
    this.verifyCronAuthorizationIfConfigured(authHeader);
    const res =
      await this.tableService.runAutomatedClosingAndSettlementCycle('CRON');
    return {
      ok: true,
      serverTime: res.serverNow.toISOString(),
      activeRoundCode: res.activeRound?.publicCode ?? null,
      latestSettledOrClosedRoundCode:
        res.latestSettledOrClosedRound?.publicCode ?? null,
      settledRoundCodes: res.settledRoundCodes,
    };
  }

  @Post('cron/settle')
  @HttpCode(HttpStatus.OK)
  async runVercelCronPost(@Headers('authorization') authHeader?: string) {
    this.verifyCronAuthorizationIfConfigured(authHeader);
    const res =
      await this.tableService.runAutomatedClosingAndSettlementCycle('CRON');
    return {
      ok: true,
      serverTime: res.serverNow.toISOString(),
      activeRoundCode: res.activeRound?.publicCode ?? null,
      latestSettledOrClosedRoundCode:
        res.latestSettledOrClosedRound?.publicCode ?? null,
      settledRoundCodes: res.settledRoundCodes,
    };
  }

  private verifyCronAuthorizationIfConfigured(authHeader?: string) {
    const cronSecret = process.env.CRON_SECRET?.trim();
    if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
      throw new UnauthorizedException({
        message:
          'No autorizado para invocar la tarea automática de cierre. Se requiere Authorization: Bearer <CRON_SECRET>.',
      });
    }
  }

  @Post('bets')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  async placeBet(
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = validateWithZod(placeBetSchema, body);
    return this.tableService.placeBet(input, req.user!);
  }

  @Get('bets/status/:idempotencyKey')
  @UseGuards(SessionAuthGuard)
  async getBetStatus(
    @Param('idempotencyKey') idempotencyKey: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.tableService.getBetStatusByIdempotencyKey(
      idempotencyKey,
      req.user!,
    );
  }

  @Get('tickets/my')
  @UseGuards(SessionAuthGuard)
  async listMyTickets(
    @Query('roundPublicId') roundPublicId: string | undefined,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.tableService.listMyTickets(req.user!, roundPublicId);
  }

  @Get('tickets/:code')
  @UseGuards(SessionAuthGuard)
  async getTicketByCode(
    @Param('code') code: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.tableService.getTicketByCodeForPlayer(code, req.user!);
  }
}
