import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import {
  MovementStatus,
  MovementType,
  Prisma,
  User,
  UserRole,
  UserStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import * as crypto from 'crypto';
import { getCurrentOperationDay } from '../common/operation-time';
import { generatePublicPlayerId } from '../common/public-id';
import { PrismaService } from '../prisma/prisma.service';
import { LoginInput, RegisterInput } from './auth.schemas';

export const SESSION_COOKIE_NAME = 'bolita_sid';
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 días

export const WELCOME_BONUS_AMOUNT = 20;
export const WELCOME_BONUS_MAX_USERS = 200;
export const REFERRAL_BONUS_AMOUNT = 20;
export const REFERRAL_MAX_REWARDED_INVITES = 3;

export interface RegistrationBonusInfo {
  type: 'WELCOME' | 'REFERRAL';
  amount: number;
  referrerName?: string;
  referrerPublicId?: string;
  slotNumber?: number;
  maxSlots?: number;
}

export interface ReferralStatsDto {
  invitedCount: number;
  rewardedCount: number;
  maxRewardedInvites: number;
  remainingRewardSlots: number;
  totalEarned: number;
  maxTotalReward: number;
  bonusPerReferral: number;
  recentReferrals: Array<{
    publicId: string;
    displayName: string;
    createdAt: string;
    rewardAmount: number;
  }>;
}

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
   * Estado público del bono de bienvenida oficial (20 monedas para los primeros 200 registros sin referido).
   */
  async getWelcomePromoStatus() {
    const claimedCount = await this.prisma.user.count({
      where: { welcomeBonusGranted: true },
    });
    const remainingSlots = Math.max(0, WELCOME_BONUS_MAX_USERS - claimedCount);
    return {
      welcomeBonusAmount: WELCOME_BONUS_AMOUNT,
      maxUsers: WELCOME_BONUS_MAX_USERS,
      claimedCount,
      remainingSlots,
      isActive: remainingSlots > 0,
      referralBonusAmount: REFERRAL_BONUS_AMOUNT,
      referralMaxRewardedInvites: REFERRAL_MAX_REWARDED_INVITES,
    };
  }

  /**
   * Busca y valida un código de invitación (ID público del jugador) sin exponer datos privados.
   */
  async lookupReferrerByPublicId(publicId: string) {
    const cleanCode = (publicId || '').trim().toUpperCase();
    if (!cleanCode || cleanCode.length > 32) {
      return {
        valid: false,
        referrer: null,
        bonusAmount: REFERRAL_BONUS_AMOUNT,
        bonusAvailable: false,
        remainingRewardSlots: 0,
        maxRewardedInvites: REFERRAL_MAX_REWARDED_INVITES,
      };
    }

    const referrer = await this.prisma.user.findFirst({
      where: {
        publicId: { equals: cleanCode, mode: 'insensitive' },
        status: UserStatus.ACTIVO,
      },
      select: {
        id: true,
        publicId: true,
        displayName: true,
      },
    });

    if (!referrer) {
      return {
        valid: false,
        referrer: null,
        bonusAmount: REFERRAL_BONUS_AMOUNT,
        bonusAvailable: false,
        remainingRewardSlots: 0,
        maxRewardedInvites: REFERRAL_MAX_REWARDED_INVITES,
      };
    }

    const rewardedCount = await this.prisma.user.count({
      where: {
        referredById: referrer.id,
        referralBonusGranted: true,
      },
    });
    const remainingRewardSlots = Math.max(
      0,
      REFERRAL_MAX_REWARDED_INVITES - rewardedCount,
    );

    return {
      valid: true,
      referrer: {
        publicId: referrer.publicId,
        displayName: referrer.displayName,
      },
      bonusAmount: REFERRAL_BONUS_AMOUNT,
      bonusAvailable: remainingRewardSlots > 0,
      remainingRewardSlots,
      maxRewardedInvites: REFERRAL_MAX_REWARDED_INVITES,
    };
  }

  /**
   * Estadísticas de invitaciones del jugador autenticado para su Perfil.
   */
  async getUserReferralStats(userId: string): Promise<ReferralStatsDto> {
    const [invitedCount, rewardedCount, recent] = await Promise.all([
      this.prisma.user.count({
        where: {
          referredById: userId,
        },
      }),
      this.prisma.user.count({
        where: {
          referredById: userId,
          referralBonusGranted: true,
        },
      }),
      this.prisma.user.findMany({
        where: {
          referredById: userId,
        },
        select: {
          publicId: true,
          displayName: true,
          createdAt: true,
          referralBonusGranted: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
    ]);

    const remainingRewardSlots = Math.max(
      0,
      REFERRAL_MAX_REWARDED_INVITES - rewardedCount,
    );

    return {
      invitedCount,
      rewardedCount,
      maxRewardedInvites: REFERRAL_MAX_REWARDED_INVITES,
      remainingRewardSlots,
      totalEarned: rewardedCount * REFERRAL_BONUS_AMOUNT,
      maxTotalReward: REFERRAL_MAX_REWARDED_INVITES * REFERRAL_BONUS_AMOUNT,
      bonusPerReferral: REFERRAL_BONUS_AMOUNT,
      recentReferrals: recent.map((r) => ({
        publicId: r.publicId,
        displayName: r.displayName,
        createdAt: r.createdAt.toISOString(),
        rewardAmount: r.referralBonusGranted ? REFERRAL_BONUS_AMOUNT : 0,
      })),
    };
  }

  /**
   * Registro público: crea SIEMPRE cuentas con rol JUGADOR y estado ACTIVO.
   * - Si viene con enlace de invitación (referralCode válido):
   *     NO otorga el bono de 20 monedas de los primeros 200;
   *     otorga +20 monedas al invitado y +20 monedas al jugador que compartió el enlace
   *     únicamente hasta las primeras 3 compartidas exitosas (máx. 60 monedas en total).
   *     A partir del 4.º registro con ese enlace, sigue permitiendo registrarse pero ya no otorga monedas.
   * - Si se registra desde el enlace oficial (sin referralCode):
   *     otorga +20 monedas de bienvenida automáticamente solo a los primeros 200 usuarios.
   */
  async registerPlayer(
    input: RegisterInput,
  ): Promise<{ user: User; bonus: RegistrationBonusInfo | null }> {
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
    const { operationDay } = getCurrentOperationDay();

    return this.prisma.$transaction(async (tx) => {
      // Lock transaccional para garantizar exactitud atómica del tope de 200 bonos de bienvenida
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(7200200)`;

      // Revalidar correo dentro de la transacción
      const dupEmail = await tx.user.findUnique({
        where: { email: input.email },
        select: { id: true },
      });
      if (dupEmail) {
        throw new ConflictException({
          message:
            'Ya existe una cuenta registrada con este correo electrónico.',
          fieldErrors: {
            email: 'Este correo ya está registrado. Inicia sesión o usa otro.',
          },
        });
      }

      // 1) Registro mediante enlace compartido de referido -> +20 para ambos (máx. 3 compartidas = 60 monedas; SIN bono oficial de 200)
      if (input.referralCode) {
        const referrerCandidate = await tx.user.findFirst({
          where: {
            publicId: { equals: input.referralCode, mode: 'insensitive' },
          },
          select: {
            id: true,
            status: true,
          },
        });

        if (!referrerCandidate || referrerCandidate.status !== UserStatus.ACTIVO) {
          throw new BadRequestException({
            message:
              'El enlace o código de invitación no es válido o pertenece a una cuenta inactiva.',
            fieldErrors: {
              referralCode: 'El código de invitación no es válido.',
            },
          });
        }

        // Bloquear fila del referente para actualizar su saldo y validar el tope de 3 recompensas con precisión atómica
        const lockedReferrers = await tx.$queryRaw<
          Array<{
            id: string;
            public_id: string;
            display_name: string;
            balance: number;
            reserved_balance: number;
          }>
        >(
          Prisma.sql`SELECT id, public_id, display_name, balance, reserved_balance FROM users WHERE id = ${referrerCandidate.id}::uuid FOR UPDATE`,
        );

        const referrer = lockedReferrers[0];
        if (!referrer) {
          throw new BadRequestException({
            message: 'No se pudo validar al jugador que te invitó.',
          });
        }

        const referrerRewardedCount = await tx.user.count({
          where: {
            referredById: referrer.id,
            referralBonusGranted: true,
          },
        });

        const eligibleForReferralReward =
          referrerRewardedCount < REFERRAL_MAX_REWARDED_INVITES;

        const newUser = await tx.user.create({
          data: {
            publicId,
            displayName: input.displayName,
            email: input.email,
            passwordHash,
            role: UserRole.JUGADOR,
            status: UserStatus.ACTIVO,
            balance: eligibleForReferralReward ? REFERRAL_BONUS_AMOUNT : 0,
            reservedBalance: 0,
            dailyRechargeLimit: 0,
            referredById: referrer.id,
            welcomeBonusGranted: false,
            referralBonusGranted: eligibleForReferralReward,
          },
        });

        if (eligibleForReferralReward) {
          const referrerBalanceBefore = referrer.balance;
          const referrerBalanceAfter =
            referrerBalanceBefore + REFERRAL_BONUS_AMOUNT;

          await tx.user.update({
            where: { id: referrer.id },
            data: { balance: referrerBalanceAfter },
          });

          // Movimiento de +20 monedas para el nuevo jugador invitado
          await tx.movement.create({
            data: {
              playerId: newUser.id,
              operatorId: referrer.id,
              type: MovementType.BONO_REFERIDO,
              status: MovementStatus.CONFIRMADO,
              concept: `Bono por invitación de ${referrer.display_name} (${referrer.public_id})`,
              amount: REFERRAL_BONUS_AMOUNT,
              balanceBefore: 0,
              balanceAfter: REFERRAL_BONUS_AMOUNT,
              reservedBefore: 0,
              reservedAfter: 0,
              reference: `REF-INV-${newUser.publicId}`,
              reason: `Registro mediante enlace compartido por ${referrer.public_id}`,
              idempotencyKey: `ref-bonus-invitee-${newUser.id}`,
              operationDay,
            },
          });

          // Movimiento de +20 monedas para el jugador que compartió el enlace
          await tx.movement.create({
            data: {
              playerId: referrer.id,
              operatorId: newUser.id,
              type: MovementType.BONO_REFERIDO,
              status: MovementStatus.CONFIRMADO,
              concept: `Bono por invitar a ${newUser.displayName} (${newUser.publicId})`,
              amount: REFERRAL_BONUS_AMOUNT,
              balanceBefore: referrerBalanceBefore,
              balanceAfter: referrerBalanceAfter,
              reservedBefore: referrer.reserved_balance,
              reservedAfter: referrer.reserved_balance,
              reference: `REF-GAN-${newUser.publicId}`,
              reason: `Tu amigo ${newUser.displayName} se unió desde tu enlace (${referrerRewardedCount + 1}/${REFERRAL_MAX_REWARDED_INVITES})`,
              idempotencyKey: `ref-bonus-referrer-${referrer.id}-${newUser.id}`,
              operationDay,
            },
          });

          // Notificaciones automáticas para ambos jugadores
          await tx.notification.createMany({
            data: [
              {
                userId: newUser.id,
                type: 'REFERRAL_BONUS',
                title: `¡Recibiste ${REFERRAL_BONUS_AMOUNT} monedas por invitación!`,
                message: `Te registraste desde el enlace de ${referrer.display_name} (${referrer.public_id}). Ya tienes ${REFERRAL_BONUS_AMOUNT} monedas disponibles para jugar.`,
                amount: REFERRAL_BONUS_AMOUNT,
                linkUrl: '/panel/movimientos',
              },
              {
                userId: referrer.id,
                type: 'REFERRAL_BONUS',
                title: `¡Ganaste ${REFERRAL_BONUS_AMOUNT} monedas por invitar!`,
                message: `Tu amigo ${newUser.displayName} (${newUser.publicId}) se registró desde tu enlace compartido (${referrerRewardedCount + 1} de ${REFERRAL_MAX_REWARDED_INVITES}). Se acreditaron ${REFERRAL_BONUS_AMOUNT} monedas a tu saldo.`,
                amount: REFERRAL_BONUS_AMOUNT,
                linkUrl: '/panel/perfil',
              },
            ],
          });

          return {
            user: newUser,
            bonus: {
              type: 'REFERRAL',
              amount: REFERRAL_BONUS_AMOUNT,
              referrerName: referrer.display_name,
              referrerPublicId: referrer.public_id,
            },
          };
        }

        // A partir del 4.º invitado con este enlace: se vincula al referente pero ya no entrega monedas
        return {
          user: newUser,
          bonus: null,
        };
      }

      // 2) Registro directo desde enlace oficial -> Bono de 20 monedas solo para los primeros 200 usuarios
      const claimedWelcomeCount = await tx.user.count({
        where: { welcomeBonusGranted: true },
      });

      const eligibleForWelcomeBonus =
        claimedWelcomeCount < WELCOME_BONUS_MAX_USERS;

      const newUser = await tx.user.create({
        data: {
          publicId,
          displayName: input.displayName,
          email: input.email,
          passwordHash,
          role: UserRole.JUGADOR,
          status: UserStatus.ACTIVO,
          balance: eligibleForWelcomeBonus ? WELCOME_BONUS_AMOUNT : 0,
          reservedBalance: 0,
          dailyRechargeLimit: 0,
          referredById: null,
          welcomeBonusGranted: eligibleForWelcomeBonus,
          referralBonusGranted: false,
        },
      });

      if (eligibleForWelcomeBonus) {
        const slotNumber = claimedWelcomeCount + 1;

        await tx.movement.create({
          data: {
            playerId: newUser.id,
            operatorId: newUser.id,
            type: MovementType.BONO_BIENVENIDA,
            status: MovementStatus.CONFIRMADO,
            concept: `Bono de bienvenida oficial (#${slotNumber} de ${WELCOME_BONUS_MAX_USERS})`,
            amount: WELCOME_BONUS_AMOUNT,
            balanceBefore: 0,
            balanceAfter: WELCOME_BONUS_AMOUNT,
            reservedBefore: 0,
            reservedAfter: 0,
            reference: `BIENVENIDA-${slotNumber}`,
            reason: 'Bono de bienvenida para los primeros 200 usuarios oficiales',
            idempotencyKey: `welcome-bonus-${newUser.id}`,
            operationDay,
          },
        });

        await tx.notification.create({
          data: {
            userId: newUser.id,
            type: 'WELCOME_BONUS',
            title: `¡Bono de bienvenida de ${WELCOME_BONUS_AMOUNT} monedas!`,
            message: `¡Bienvenido a Bolita Online! Por ser parte de los primeros ${WELCOME_BONUS_MAX_USERS} usuarios oficiales recibiste ${WELCOME_BONUS_AMOUNT} monedas gratis.`,
            amount: WELCOME_BONUS_AMOUNT,
            linkUrl: '/panel/mesa',
          },
        });

        return {
          user: newUser,
          bonus: {
            type: 'WELCOME',
            amount: WELCOME_BONUS_AMOUNT,
            slotNumber,
            maxSlots: WELCOME_BONUS_MAX_USERS,
          },
        };
      }

      return {
        user: newUser,
        bonus: null,
      };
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
