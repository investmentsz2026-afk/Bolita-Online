import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { TableService } from '../table/table.service';
import { loginSchema, registerSchema, validateWithZod } from './auth.schemas';
import {
  AuthService,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
} from './auth.service';
import { AuthenticatedRequest, SessionAuthGuard } from './session-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
    private readonly tableService: TableService,
  ) {}

  private setNoStoreHeaders(res: Response) {
    res.setHeader(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, proxy-revalidate',
    );
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
  }

  private setSessionCookie(res: Response, rawToken: string) {
    const isProd = process.env.NODE_ENV === 'production';
    res.cookie(SESSION_COOKIE_NAME, rawToken, {
      httpOnly: true,
      secure: isProd,
      sameSite: 'lax',
      maxAge: SESSION_TTL_MS,
      path: '/',
    });
  }

  private assertCustomRequestHeader(req: Request) {
    const requestedWith = req.headers['x-requested-with'];
    if (
      typeof requestedWith !== 'string' ||
      requestedWith.toLowerCase() !== 'bolita-web'
    ) {
      throw new ForbiddenException({
        message:
          'Solicitud rechazada: falta cabecera de seguridad contra solicitudes falsificadas.',
      });
    }
  }

  @Get('welcome-promo')
  async welcomePromo(@Res({ passthrough: true }) res: Response) {
    res.setHeader('Cache-Control', 'public, max-age=15');
    return this.authService.getWelcomePromoStatus();
  }

  @Get('referral/:publicId')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async lookupReferral(@Param('publicId') publicId: string) {
    return this.authService.lookupReferrerByPublicId(publicId);
  }

  @Post('register')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async register(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setNoStoreHeaders(res);
    this.assertCustomRequestHeader(req);

    const input = validateWithZod(registerSchema, body);
    const { user, bonus } = await this.authService.registerPlayer(input);
    const session = await this.authService.createSession(user.id, {
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });

    this.setSessionCookie(res, session.rawToken);

    return {
      user: this.authService.toSafeUser(user),
      csrfToken: session.csrfToken,
      bonus,
    };
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 12, ttl: 60000 } })
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setNoStoreHeaders(res);
    this.assertCustomRequestHeader(req);

    const input = validateWithZod(loginSchema, body);
    const user = await this.authService.validateCredentials(input);
    const session = await this.authService.createSession(user.id, {
      userAgent: req.headers['user-agent'],
      ipAddress: req.ip,
    });

    this.setSessionCookie(res, session.rawToken);

    return {
      user: this.authService.toSafeUser(user),
      csrfToken: session.csrfToken,
    };
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(SessionAuthGuard)
  async logout(
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.setNoStoreHeaders(res);
    const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
    await this.authService.revokeSessionByRawToken(rawToken);
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return { message: 'Sesión cerrada correctamente.' };
  }

  @Get('me')
  @UseGuards(SessionAuthGuard)
  async me(@Req() req: AuthenticatedRequest) {
    const user = req.user!;
    const [movements, tableState, referralStats] = await Promise.all([
      this.prisma.movement.findMany({
        where: { playerId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.tableService.getPublicTableState(),
      this.authService.getUserReferralStats(user.id),
    ]);

    return {
      user: this.authService.toSafeUser(user),
      csrfToken: req.csrfToken,
      referralStats,
      tableState: {
        hasOpenRound: tableState.hasOpenRound,
        statusLabel: tableState.statusLabel,
        serverTime: tableState.serverTime,
        activeRound: tableState.activeRound,
        previousClosedRound: tableState.previousClosedRound,
      },
      movements: movements.map((m) => ({
        id: m.id,
        type: m.type,
        status: m.status,
        concept: m.concept,
        amount: m.amount,
        balanceBefore: m.balanceBefore,
        balanceAfter: m.balanceAfter,
        reservedBefore: m.reservedBefore,
        reservedAfter: m.reservedAfter,
        reference: m.reference,
        reason: m.reason,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }
}
