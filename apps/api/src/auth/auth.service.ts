import {
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { User, UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import { generatePublicPlayerId } from '../common/public-id';
import { PrismaService } from '../prisma/prisma.service';
import { LoginInput, RegisterInput } from './auth.schemas';

export const SESSION_COOKIE_NAME = 'bolita_sid';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 días

export interface SafeUserDto {
  id: string;
  publicId: string;
  displayName: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  balance: number;
  reservedBalance: number;
  dailyRechargeLimit: number;
  createdAt: string;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  toSafeUser(user: User): SafeUserDto {
    return {
      id: user.id,
      publicId: user.publicId,
      displayName: user.displayName,
      email: user.email,
      role: user.role,
      status: user.status,
      balance: user.balance,
      reservedBalance: user.reservedBalance,
      dailyRechargeLimit: user.dailyRechargeLimit,
      createdAt: user.createdAt.toISOString(),
    };
  }

  async hashPassword(password: string): Promise<string> {
    return argon2.hash(password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
  }

  async verifyPassword(hash: string, plain: string): Promise<boolean> {
    try {
      return await argon2.verify(hash, plain);
    } catch {
      return false;
    }
  }

  private hashSessionToken(rawToken: string): string {
    const secret =
      process.env.SESSION_SECRET ||
      'bolita_online_local_dev_session_secret_key_change_in_prod';
    return crypto.createHmac('sha256', secret).update(rawToken).digest('hex');
  }

  private async generateUniquePublicId(): Promise<string> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const candidate = generatePublicPlayerId();
      const existing = await this.prisma.user.findUnique({
        where: { publicId: candidate },
        select: { id: true },
      });
      if (!existing) {
        return candidate;
      }
    }
    throw new ConflictException(
      'No se pudo asignar un ID único en este momento. Intenta de nuevo.',
    );
  }

  /**
   * Registro público: crea SIEMPRE cuentas con rol JUGADOR, estado ACTIVO y saldos en 0.
   */
  async registerPlayer(input: RegisterInput): Promise<User> {
    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        message: 'Ya existe una cuenta registrada con este correo electrónico.',
        fieldErrors: {
          email: 'Este correo ya está registrado. Inicia sesión o usa otro.',
        },
      });
    }

    const passwordHash = await this.hashPassword(input.password);
    const publicId = await this.generateUniquePublicId();

    return this.prisma.user.create({
      data: {
        publicId,
        displayName: input.displayName,
        email: input.email,
        passwordHash,
        role: UserRole.JUGADOR,
        status: UserStatus.ACTIVO,
        balance: 0,
        reservedBalance: 0,
        dailyRechargeLimit: 0,
      },
    });
  }

  async validateCredentials(input: LoginInput): Promise<User> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
    });

    if (!user) {
      throw new UnauthorizedException({
        message: 'El correo o la contraseña no son correctos.',
      });
    }

    const valid = await this.verifyPassword(user.passwordHash, input.password);
    if (!valid) {
      throw new UnauthorizedException({
        message: 'El correo o la contraseña no son correctos.',
      });
    }

    if (user.status === UserStatus.BLOQUEADO) {
      throw new ForbiddenException({
        message:
          'Tu cuenta se encuentra bloqueada. Contacta al administrador por WhatsApp.',
      });
    }

    return user;
  }

  async createSession(
    userId: string,
    meta?: { userAgent?: string; ipAddress?: string },
  ): Promise<{ rawToken: string; csrfToken: string; expiresAt: Date }> {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const csrfToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = this.hashSessionToken(rawToken);
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

    await this.prisma.session.create({
      data: {
        tokenHash,
        csrfSecret: csrfToken,
        userId,
        userAgent: meta?.userAgent?.slice(0, 250),
        ipAddress: meta?.ipAddress?.slice(0, 60),
        expiresAt,
      },
    });

    return { rawToken, csrfToken, expiresAt };
  }

  async getSessionByRawToken(rawToken: string | undefined) {
    if (!rawToken) {
      return null;
    }

    const tokenHash = this.hashSessionToken(rawToken);
    const session = await this.prisma.session.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!session) {
      return null;
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      await this.prisma.session
        .delete({ where: { id: session.id } })
        .catch(() => undefined);
      return null;
    }

    // Si la cuenta fue bloqueada después de iniciar sesión, pierde inmediatamente el acceso
    // sin alterar su saldo disponible ni su saldo reservado.
    if (session.user.status === UserStatus.BLOQUEADO) {
      await this.prisma.session
        .deleteMany({ where: { userId: session.userId } })
        .catch(() => undefined);
      throw new ForbiddenException({
        message:
          'Tu cuenta se encuentra bloqueada. Tu sesión ha sido cerrada por seguridad.',
        code: 'ACCOUNT_BLOCKED',
      });
    }

    return session;
  }

  async revokeSessionByRawToken(rawToken: string | undefined): Promise<void> {
    if (!rawToken) return;
    const tokenHash = this.hashSessionToken(rawToken);
    await this.prisma.session
      .deleteMany({ where: { tokenHash } })
      .catch(() => undefined);
  }
}
