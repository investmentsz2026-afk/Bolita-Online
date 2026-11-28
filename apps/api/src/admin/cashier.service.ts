import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Movement,
  MovementStatus,
  MovementType,
  Prisma,
  User,
  UserRole,
  UserStatus,
  WithdrawalStatus,
} from '@prisma/client';
import * as argon2 from 'argon2';
import { getCurrentOperationDay } from '../common/operation-time';
import { generatePublicPlayerId } from '../common/public-id';
import { isDemoModeEnabled } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import {
  BalanceCorrectionInput,
  CancelWithdrawalInput,
  ConfirmWithdrawalPaymentInput,
  CreateStaffInput,
  RechargeInput,
  ReserveWithdrawalInput,
  UpdatePlayerStatusInput,
  UpdateStaffInput,
} from './cashier.schemas';

@Injectable()
export class CashierService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeReceiptCode(rawReference: string): string {
    return rawReference.trim().toUpperCase().replace(/\s+/g, ' ');
  }

  async getModeratorQuotaStatus(moderatorId: string) {
    const { operationDay, timezone, serverTimeIso } = getCurrentOperationDay();

    const [moderator, aggregate] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: moderatorId },
        select: {
          id: true,
          role: true,
          status: true,
          dailyRechargeLimit: true,
        },
      }),
      this.prisma.movement.aggregate({
        where: {
          operatorId: moderatorId,
          type: MovementType.RECARGA,
          operationDay,
        },
        _sum: {
          amount: true,
        },
      }),
    ]);

    const dailyLimit = moderator?.dailyRechargeLimit ?? 0;
    const consumedToday = aggregate._sum.amount ?? 0;
    const remainingToday = Math.max(0, dailyLimit - consumedToday);

    return {
      operationDay,
      timezone,
      serverTimeIso,
      dailyLimit,
      consumedToday,
      remainingToday,
    };
  }

  /**
   * Busca un jugador por ID público exacto (para caja de ADMINISTRADOR o MODERADOR).
   */
  async lookupPlayerByExactPublicId(publicIdInput: string, actor: User) {
    const normalizedId = publicIdInput.trim().toUpperCase();
    const player = await this.prisma.user.findUnique({
      where: { publicId: normalizedId },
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
    });

    if (!player || player.role !== UserRole.JUGADOR) {
      throw new NotFoundException({
        message: `No se encontró ninguna cuenta de jugador con el ID exacto «${normalizedId}».`,
      });
    }

    const pendingWithdrawals = await this.prisma.withdrawalRequest.findMany({
      where: {
        playerId: player.id,
        status: WithdrawalStatus.PENDIENTE,
      },
      orderBy: { createdAt: 'desc' },
      include: {
        reservedBy: {
          select: { displayName: true, publicId: true, role: true },
        },
      },
    });

    const recentMovements = await this.prisma.movement.findMany({
      where: { playerId: player.id },
      orderBy: { createdAt: 'desc' },
      take: 15,
      include: {
        operator: {
          select: { displayName: true, publicId: true, role: true },
        },
      },
    });

    return {
      player: {
        id: player.id,
        publicId: player.publicId,
        displayName: player.displayName,
        email: actor.role === UserRole.ADMINISTRADOR ? player.email : undefined,
        role: player.role,
        status: player.status,
        balance: player.balance,
        reservedBalance: player.reservedBalance,
        createdAt: player.createdAt.toISOString(),
      },
      pendingWithdrawals: pendingWithdrawals.map((w) => ({
        id: w.id,
        amount: w.amount,
        status: w.status,
        requestReference: w.requestReference,
        internalNote: w.internalNote,
        createdAt: w.createdAt.toISOString(),
        reservedBy: w.reservedBy,
      })),
      recentMovements: recentMovements.map((m) => this.toStaffMovementDto(m)),
    };
  }

  /**
   * Consulta el estado de una operación por su idempotencyKey (útil ante errores de red antes de reintentar).
   */
  async getOperationStatusByKey(idempotencyKey: string, actor: User) {
    const key = idempotencyKey.trim();
    const movement = await this.prisma.movement.findUnique({
      where: { idempotencyKey: key },
      include: {
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        },
        operator: {
          select: { displayName: true, publicId: true, role: true },
        },
      },
    });

    if (!movement) {
      return {
        found: false,
        idempotencyKey: key,
      };
    }

    if (
      actor.role === UserRole.MODERADOR &&
      movement.operatorId !== actor.id
    ) {
      throw new ForbiddenException({
        message: 'No tienes permiso para consultar operaciones de otros operadores.',
      });
    }

    return {
      found: true,
      idempotencyKey: key,
      movement: this.toStaffMovementDto(movement),
      player: movement.player,
    };
  }

  /**
   * Acredita una recarga de forma atómica e idempotente.
   * - Evita dobles toques (idempotencyKey) y evita acreditar dos veces el mismo comprobante (rechargeReceipt).
   * - Aplica bloqueo pesimista (SELECT ... FOR UPDATE) sobre el operador y el jugador para garantizar
   *   el cumplimiento estricto del límite diario del MODERADOR incluso con solicitudes simultáneas.
   */
  async processRecharge(input: RechargeInput, actor: User) {
    const normalizedReceipt = this.normalizeReceiptCode(input.reference);
    const { operationDay, timezone } = getCurrentOperationDay();

    // 1. Verificar si esta clave única de operación ya se procesó (idempotencia por doble toque / reintento)
    const existingByIdempotency = await this.prisma.movement.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: {
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        },
        operator: {
          select: { displayName: true, publicId: true, role: true },
        },
      },
    });

    if (existingByIdempotency) {
      return {
        idempotentReplay: true,
        movement: this.toStaffMovementDto(existingByIdempotency),
        player: existingByIdempotency.player,
      };
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Bloquear fila del operador en la base de datos para serializar operaciones concurrentes del mismo operador
        const lockedOperators = await tx.$queryRaw<
          Array<{
            id: string;
            role: UserRole;
            status: UserStatus;
            daily_recharge_limit: number;
          }>
        >`SELECT id, role, status, daily_recharge_limit FROM users WHERE id = ${actor.id}::uuid FOR UPDATE`;

        const freshOperator = lockedOperators[0];
        if (!freshOperator || freshOperator.status !== UserStatus.ACTIVO) {
          throw new ForbiddenException({
            message: 'Tu cuenta de operador ya no se encuentra activa.',
          });
        }

        if (
          freshOperator.role !== UserRole.ADMINISTRADOR &&
          freshOperator.role !== UserRole.MODERADOR
        ) {
          throw new ForbiddenException({
            message: 'Tu cuenta ya no tiene permisos para acreditar recargas.',
          });
        }

        const isDemo = isDemoModeEnabled() || (await this.isDemoDb(tx));
        if (!isDemo) {
          const opsSetting = await tx.systemSetting.findUnique({
            where: { key: 'REAL_RECHARGES_ENABLED' },
          });
          const opsGlobal = await tx.systemSetting.findUnique({
            where: { key: 'REAL_OPERATIONS_ENABLED' },
          });
          if (opsSetting?.value !== 'true' || opsGlobal?.value !== 'true') {
            throw new ForbiddenException({
              message:
                'La recepción de recargas reales se encuentra temporalmente en pausa por el operador hasta la verificación final de canales y fondos.',
              code: 'REAL_RECHARGES_PAUSED',
            });
          }
        }

        // Si ya fue procesado con la misma idempotencyKey mientras esperábamos el candado FOR UPDATE, devolvemos el resultado original (idempotencia ante doble toque simultáneo)
        const existingInTx = await tx.movement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: {
            player: {
              select: {
                id: true,
                publicId: true,
                displayName: true,
                balance: true,
                reservedBalance: true,
                status: true,
              },
            },
            operator: {
              select: { displayName: true, publicId: true, role: true },
            },
          },
        });

        if (existingInTx) {
          return {
            idempotentReplay: true,
            movement: this.toStaffMovementDto(existingInTx),
            player: existingInTx.player,
          };
        }

        // Si el operador actual es MODERADOR, verificar su cupo diario bajo el candado FOR UPDATE
        if (freshOperator.role === UserRole.MODERADOR) {
          const consumedAgg = await tx.movement.aggregate({
            where: {
              operatorId: freshOperator.id,
              type: MovementType.RECARGA,
              operationDay,
            },
            _sum: { amount: true },
          });

          const consumedToday = consumedAgg._sum.amount ?? 0;
          const limit = freshOperator.daily_recharge_limit ?? 0;
          const remaining = Math.max(0, limit - consumedToday);

          if (input.amount > remaining) {
            throw new ForbiddenException({
              message: `Esta recarga de ${input.amount} monedas supera tu cupo diario disponible (${remaining} monedas restantes de un límite de ${limit} hoy en ${timezone}).`,
              code: 'DAILY_LIMIT_EXCEEDED',
              quota: {
                dailyLimit: limit,
                consumedToday,
                remainingToday: remaining,
              },
            });
          }
        }

        // Verificar que el comprobante de recarga no haya sido acreditado antes
        const duplicateReceipt = await tx.movement.findUnique({
          where: { rechargeReceipt: normalizedReceipt },
          select: { id: true, reference: true },
        });

        if (duplicateReceipt) {
          throw new ConflictException({
            message: `El comprobante o referencia «${input.reference}» ya fue utilizado en una recarga anterior.`,
            fieldErrors: {
              reference:
                'Este comprobante ya fue acreditado. Verifica la referencia.',
            },
          });
        }

        // Bloquear fila del jugador por ID público
        const lockedPlayers = await tx.$queryRaw<
          Array<{
            id: string;
            public_id: string;
            display_name: string;
            role: UserRole;
            status: UserStatus;
            balance: number;
            reserved_balance: number;
          }>
        >`SELECT id, public_id, display_name, role, status, balance, reserved_balance FROM users WHERE public_id = ${input.publicId} FOR UPDATE`;

        const targetPlayer = lockedPlayers[0];
        if (!targetPlayer || targetPlayer.role !== UserRole.JUGADOR) {
          throw new NotFoundException({
            message: `No se encontró ninguna cuenta de jugador con el ID «${input.publicId}».`,
          });
        }

        const existingWithdrawalInTx = await tx.movement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: {
            player: {
              select: {
                id: true,
                publicId: true,
                displayName: true,
                balance: true,
                reservedBalance: true,
                status: true,
              },
            },
            operator: {
              select: { displayName: true, publicId: true, role: true },
            },
            withdrawal: true,
          },
        });
        if (existingWithdrawalInTx) {
          return {
            idempotentReplay: true,
            withdrawal: existingWithdrawalInTx.withdrawal,
            movement: this.toStaffMovementDto(existingWithdrawalInTx),
            player: existingWithdrawalInTx.player,
          };
        }

        const balanceBefore = targetPlayer.balance;
        const balanceAfter = balanceBefore + input.amount;
        const reservedBefore = targetPlayer.reserved_balance;
        const reservedAfter = reservedBefore;

        const updatedPlayer = await tx.user.update({
          where: { id: targetPlayer.id },
          data: {
            balance: balanceAfter,
          },
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        });

        const createdMovement = await tx.movement.create({
          data: {
            playerId: targetPlayer.id,
            operatorId: freshOperator.id,
            type: MovementType.RECARGA,
            status: MovementStatus.CONFIRMADO,
            concept: 'Recarga de monedas acreditada',
            amount: input.amount,
            balanceBefore,
            balanceAfter,
            reservedBefore,
            reservedAfter,
            reference: input.reference.trim(),
            rechargeReceipt: normalizedReceipt,
            internalNote: input.internalNote?.trim() || null,
            idempotencyKey: input.idempotencyKey,
            operationDay,
          },
          include: {
            operator: {
              select: { displayName: true, publicId: true, role: true },
            },
          },
        });

        return {
          idempotentReplay: false,
          movement: this.toStaffMovementDto(createdMovement),
          player: updatedPlayer,
        };
      });
    } catch (err: any) {
      // Si otra solicitud idéntica con la misma idempotencyKey ganó la carrera en paralelo, devolvemos su resultado
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const replay = await this.prisma.movement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: {
            player: {
              select: {
                id: true,
                publicId: true,
                displayName: true,
                balance: true,
                reservedBalance: true,
                status: true,
              },
            },
            operator: {
              select: { displayName: true, publicId: true, role: true },
            },
          },
        });
        if (replay) {
          return {
            idempotentReplay: true,
            movement: this.toStaffMovementDto(replay),
            player: replay.player,
          };
        }
        throw new ConflictException({
          message: `El comprobante «${input.reference}» ya fue acreditado en otra operación.`,
        });
      }
      throw err;
    }
  }

  /**
   * Reserva un retiro para un jugador (exclusivo ADMINISTRADOR).
   * Mueve las monedas de disponible (balance) a reservado (reservedBalance) en una sola transacción con bloqueo FOR UPDATE.
   */
  async reserveWithdrawal(input: ReserveWithdrawalInput, actor: User) {
    const { operationDay } = getCurrentOperationDay();

    const existingMovement = await this.prisma.movement.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: {
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        },
        operator: {
          select: { displayName: true, publicId: true, role: true },
        },
        withdrawal: true,
      },
    });

    if (existingMovement) {
      return {
        idempotentReplay: true,
        withdrawal: existingMovement.withdrawal,
        movement: this.toStaffMovementDto(existingMovement),
        player: existingMovement.player,
      };
    }

    try {
      return await this.prisma.$transaction(async (tx) => {
        // Bloquear fila del jugador para evitar que dos retiros simultáneos sobrepasen el saldo disponible
        const lockedPlayers = await tx.$queryRaw<
          Array<{
            id: string;
            public_id: string;
            display_name: string;
            role: UserRole;
            status: UserStatus;
            balance: number;
            reserved_balance: number;
          }>
        >`SELECT id, public_id, display_name, role, status, balance, reserved_balance FROM users WHERE public_id = ${input.publicId} FOR UPDATE`;

        const targetPlayer = lockedPlayers[0];
        if (!targetPlayer || targetPlayer.role !== UserRole.JUGADOR) {
          throw new NotFoundException({
            message: `No se encontró ninguna cuenta de jugador con el ID «${input.publicId}».`,
          });
        }

        const existingWithdrawalInTx = await tx.movement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: {
            player: {
              select: {
                id: true,
                publicId: true,
                displayName: true,
                balance: true,
                reservedBalance: true,
                status: true,
              },
            },
            operator: {
              select: { displayName: true, publicId: true, role: true },
            },
            withdrawal: true,
          },
        });
        if (existingWithdrawalInTx) {
          return {
            idempotentReplay: true,
            withdrawal: existingWithdrawalInTx.withdrawal,
            movement: this.toStaffMovementDto(existingWithdrawalInTx),
            player: existingWithdrawalInTx.player,
          };
        }

        if (targetPlayer.balance < input.amount) {
          throw new BadRequestException({
            message: `Saldo disponible insuficiente. El jugador tiene ${targetPlayer.balance} monedas disponibles y se intentó reservar ${input.amount}.`,
            code: 'INSUFFICIENT_AVAILABLE_BALANCE',
          });
        }

        const balanceBefore = targetPlayer.balance;
        const balanceAfter = balanceBefore - input.amount;
        const reservedBefore = targetPlayer.reserved_balance;
        const reservedAfter = reservedBefore + input.amount;

        const updatedPlayer = await tx.user.update({
          where: { id: targetPlayer.id },
          data: {
            balance: balanceAfter,
            reservedBalance: reservedAfter,
          },
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        });

        const referenceText =
          input.requestReference?.trim() ||
          `Solicitud WhatsApp (${targetPlayer.public_id})`;

        const withdrawal = await tx.withdrawalRequest.create({
          data: {
            playerId: targetPlayer.id,
            amount: input.amount,
            status: WithdrawalStatus.PENDIENTE,
            requestReference: referenceText,
            internalNote: input.internalNote?.trim() || null,
            idempotencyKey: input.idempotencyKey,
            reservedById: actor.id,
          },
        });

        const createdMovement = await tx.movement.create({
          data: {
            playerId: targetPlayer.id,
            operatorId: actor.id,
            type: MovementType.RETIRO_RESERVA,
            status: MovementStatus.PENDIENTE,
            concept: 'Retiro reservado pendiente de pago',
            amount: input.amount,
            balanceBefore,
            balanceAfter,
            reservedBefore,
            reservedAfter,
            reference: referenceText,
            internalNote: input.internalNote?.trim() || null,
            idempotencyKey: input.idempotencyKey,
            withdrawalId: withdrawal.id,
            operationDay,
          },
          include: {
            operator: {
              select: { displayName: true, publicId: true, role: true },
            },
          },
        });

        return {
          idempotentReplay: false,
          withdrawal,
          movement: this.toStaffMovementDto(createdMovement),
          player: updatedPlayer,
        };
      });
    } catch (err: any) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const replay = await this.prisma.movement.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          include: {
            player: {
              select: {
                id: true,
                publicId: true,
                displayName: true,
                balance: true,
                reservedBalance: true,
                status: true,
              },
            },
            operator: {
              select: { displayName: true, publicId: true, role: true },
            },
            withdrawal: true,
          },
        });
        if (replay) {
          return {
            idempotentReplay: true,
            withdrawal: replay.withdrawal,
            movement: this.toStaffMovementDto(replay),
            player: replay.player,
          };
        }
      }
      throw err;
    }
  }

  /**
   * Confirma el pago de un retiro pendiente (exclusivo ADMINISTRADOR).
   * Consume la reserva (reservedBalance) sin volver a descontar el saldo disponible (balance).
   */
  async confirmWithdrawalPayment(
    withdrawalId: string,
    input: ConfirmWithdrawalPaymentInput,
    actor: User,
  ) {
    const { operationDay } = getCurrentOperationDay();

    const existingMovement = await this.prisma.movement.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: {
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        },
        operator: {
          select: { displayName: true, publicId: true, role: true },
        },
        withdrawal: true,
      },
    });

    if (existingMovement) {
      return {
        idempotentReplay: true,
        withdrawal: existingMovement.withdrawal,
        movement: this.toStaffMovementDto(existingMovement),
        player: existingMovement.player,
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const lockedWithdrawals = await tx.$queryRaw<
        Array<{
          id: string;
          player_id: string;
          amount: number;
          status: WithdrawalStatus;
        }>
      >`SELECT id, player_id, amount, status FROM withdrawal_requests WHERE id = ${withdrawalId}::uuid FOR UPDATE`;

      const withdrawalRow = lockedWithdrawals[0];
      if (!withdrawalRow) {
        throw new NotFoundException({
          message: 'No se encontró la solicitud de retiro indicada.',
        });
      }

      const existingPayInTx = await tx.movement.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: {
          player: {
            select: {
              id: true,
              publicId: true,
              displayName: true,
              balance: true,
              reservedBalance: true,
              status: true,
            },
          },
          operator: {
            select: { displayName: true, publicId: true, role: true },
          },
          withdrawal: true,
        },
      });
      if (existingPayInTx) {
        return {
          idempotentReplay: true,
          withdrawal: existingPayInTx.withdrawal,
          movement: this.toStaffMovementDto(existingPayInTx),
          player: existingPayInTx.player,
        };
      }

      if (withdrawalRow.status === WithdrawalStatus.PAGADO) {
        throw new ConflictException({
          message: 'Este retiro ya fue marcado como pagado anteriormente.',
        });
      }

      if (withdrawalRow.status === WithdrawalStatus.CANCELADO) {
        throw new ConflictException({
          message:
            'Este retiro ya fue cancelado y su reserva fue liberada; no puede marcarse como pagado.',
        });
      }

      const lockedPlayers = await tx.$queryRaw<
        Array<{
          id: string;
          balance: number;
          reserved_balance: number;
        }>
      >`SELECT id, balance, reserved_balance FROM users WHERE id = ${withdrawalRow.player_id}::uuid FOR UPDATE`;

      const playerRow = lockedPlayers[0];
      if (!playerRow || playerRow.reserved_balance < withdrawalRow.amount) {
        throw new ConflictException({
          message:
            'Inconsistencia detectada: el saldo reservado es menor al importe del retiro pendiente.',
        });
      }

      const balanceBefore = playerRow.balance;
      const balanceAfter = balanceBefore; // No vuelve a descontar el disponible
      const reservedBefore = playerRow.reserved_balance;
      const reservedAfter = reservedBefore - withdrawalRow.amount;

      const updatedPlayer = await tx.user.update({
        where: { id: playerRow.id },
        data: {
          reservedBalance: reservedAfter,
        },
        select: {
          id: true,
          publicId: true,
          displayName: true,
          balance: true,
          reservedBalance: true,
          status: true,
        },
      });

      const updatedWithdrawal = await tx.withdrawalRequest.update({
        where: { id: withdrawalRow.id },
        data: {
          status: WithdrawalStatus.PAGADO,
          paymentReference: input.paymentReference.trim(),
          internalNote: input.internalNote?.trim() || undefined,
          resolvedById: actor.id,
          resolvedAt: new Date(),
        },
      });

      // Actualizar el movimiento original de reserva a estado PAGADO y registrar el movimiento de liquidación
      await tx.movement.updateMany({
        where: {
          withdrawalId: withdrawalRow.id,
          type: MovementType.RETIRO_RESERVA,
        },
        data: {
          status: MovementStatus.PAGADO,
        },
      });

      const paymentMovement = await tx.movement.create({
        data: {
          playerId: playerRow.id,
          operatorId: actor.id,
          type: MovementType.RETIRO_PAGO,
          status: MovementStatus.PAGADO,
          concept: 'Retiro pagado (reserva consumida)',
          amount: withdrawalRow.amount,
          balanceBefore,
          balanceAfter,
          reservedBefore,
          reservedAfter,
          reference: input.paymentReference.trim(),
          internalNote: input.internalNote?.trim() || null,
          idempotencyKey: input.idempotencyKey,
          withdrawalId: withdrawalRow.id,
          operationDay,
        },
        include: {
          operator: {
            select: { displayName: true, publicId: true, role: true },
          },
        },
      });

      return {
        idempotentReplay: false,
        withdrawal: updatedWithdrawal,
        movement: this.toStaffMovementDto(paymentMovement),
        player: updatedPlayer,
      };
    });
  }

  /**
   * Cancela un retiro pendiente (exclusivo ADMINISTRADOR).
   * Libera la reserva devolviendo las monedas al saldo disponible exactamente una vez.
   */
  async cancelWithdrawal(
    withdrawalId: string,
    input: CancelWithdrawalInput,
    actor: User,
  ) {
    const { operationDay } = getCurrentOperationDay();

    const existingMovement = await this.prisma.movement.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: {
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        },
        operator: {
          select: { displayName: true, publicId: true, role: true },
        },
        withdrawal: true,
      },
    });

    if (existingMovement) {
      return {
        idempotentReplay: true,
        withdrawal: existingMovement.withdrawal,
        movement: this.toStaffMovementDto(existingMovement),
        player: existingMovement.player,
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const lockedWithdrawals = await tx.$queryRaw<
        Array<{
          id: string;
          player_id: string;
          amount: number;
          status: WithdrawalStatus;
        }>
      >`SELECT id, player_id, amount, status FROM withdrawal_requests WHERE id = ${withdrawalId}::uuid FOR UPDATE`;

      const withdrawalRow = lockedWithdrawals[0];
      if (!withdrawalRow) {
        throw new NotFoundException({
          message: 'No se encontró la solicitud de retiro indicada.',
        });
      }

      const existingCancelInTx = await tx.movement.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: {
          player: {
            select: {
              id: true,
              publicId: true,
              displayName: true,
              balance: true,
              reservedBalance: true,
              status: true,
            },
          },
          operator: {
            select: { displayName: true, publicId: true, role: true },
          },
          withdrawal: true,
        },
      });
      if (existingCancelInTx) {
        return {
          idempotentReplay: true,
          withdrawal: existingCancelInTx.withdrawal,
          movement: this.toStaffMovementDto(existingCancelInTx),
          player: existingCancelInTx.player,
        };
      }

      if (withdrawalRow.status === WithdrawalStatus.CANCELADO) {
        throw new ConflictException({
          message: 'Este retiro ya fue cancelado y su reserva ya fue devuelta.',
        });
      }

      if (withdrawalRow.status === WithdrawalStatus.PAGADO) {
        throw new ConflictException({
          message:
            'Este retiro ya fue marcado como pagado; no se puede cancelar.',
        });
      }

      const lockedPlayers = await tx.$queryRaw<
        Array<{
          id: string;
          balance: number;
          reserved_balance: number;
        }>
      >`SELECT id, balance, reserved_balance FROM users WHERE id = ${withdrawalRow.player_id}::uuid FOR UPDATE`;

      const playerRow = lockedPlayers[0];
      if (!playerRow || playerRow.reserved_balance < withdrawalRow.amount) {
        throw new ConflictException({
          message:
            'Inconsistencia detectada: el saldo reservado es menor al importe del retiro a cancelar.',
        });
      }

      const balanceBefore = playerRow.balance;
      const balanceAfter = balanceBefore + withdrawalRow.amount;
      const reservedBefore = playerRow.reserved_balance;
      const reservedAfter = reservedBefore - withdrawalRow.amount;

      const updatedPlayer = await tx.user.update({
        where: { id: playerRow.id },
        data: {
          balance: balanceAfter,
          reservedBalance: reservedAfter,
        },
        select: {
          id: true,
          publicId: true,
          displayName: true,
          balance: true,
          reservedBalance: true,
          status: true,
        },
      });

      const updatedWithdrawal = await tx.withdrawalRequest.update({
        where: { id: withdrawalRow.id },
        data: {
          status: WithdrawalStatus.CANCELADO,
          cancelReason: input.cancelReason.trim(),
          internalNote: input.internalNote?.trim() || undefined,
          resolvedById: actor.id,
          resolvedAt: new Date(),
        },
      });

      await tx.movement.updateMany({
        where: {
          withdrawalId: withdrawalRow.id,
          type: MovementType.RETIRO_RESERVA,
        },
        data: {
          status: MovementStatus.CANCELADO,
        },
      });

      const cancelMovement = await tx.movement.create({
        data: {
          playerId: playerRow.id,
          operatorId: actor.id,
          type: MovementType.RETIRO_CANCELACION,
          status: MovementStatus.CANCELADO,
          concept: 'Retiro cancelado (reserva liberada al disponible)',
          amount: withdrawalRow.amount,
          balanceBefore,
          balanceAfter,
          reservedBefore,
          reservedAfter,
          reference: `Cancelación: ${input.cancelReason.trim()}`,
          reason: input.cancelReason.trim(),
          internalNote: input.internalNote?.trim() || null,
          idempotencyKey: input.idempotencyKey,
          withdrawalId: withdrawalRow.id,
          operationDay,
        },
        include: {
          operator: {
            select: { displayName: true, publicId: true, role: true },
          },
        },
      });

      return {
        idempotentReplay: false,
        withdrawal: updatedWithdrawal,
        movement: this.toStaffMovementDto(cancelMovement),
        player: updatedPlayer,
      };
    });
  }

  /**
   * Corrección justificada de saldo (exclusivo ADMINISTRADOR).
   * - Crea un movimiento nuevo y conserva todos los movimientos originales.
   * - Nunca puede dejar el saldo disponible negativo ni consumir monedas reservadas.
   * - No repone ni altera el cupo diario consumido por los moderadores.
   */
  async applyBalanceCorrection(input: BalanceCorrectionInput, actor: User) {
    const { operationDay } = getCurrentOperationDay();

    const existingMovement = await this.prisma.movement.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      include: {
        player: {
          select: {
            id: true,
            publicId: true,
            displayName: true,
            balance: true,
            reservedBalance: true,
            status: true,
          },
        },
        operator: {
          select: { displayName: true, publicId: true, role: true },
        },
      },
    });

    if (existingMovement) {
      return {
        idempotentReplay: true,
        movement: this.toStaffMovementDto(existingMovement),
        player: existingMovement.player,
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const lockedPlayers = await tx.$queryRaw<
        Array<{
          id: string;
          public_id: string;
          display_name: string;
          role: UserRole;
          status: UserStatus;
          balance: number;
          reserved_balance: number;
        }>
      >`SELECT id, public_id, display_name, role, status, balance, reserved_balance FROM users WHERE public_id = ${input.publicId} FOR UPDATE`;

      const targetPlayer = lockedPlayers[0];
      if (!targetPlayer || targetPlayer.role !== UserRole.JUGADOR) {
        throw new NotFoundException({
          message: `No se encontró ninguna cuenta de jugador con el ID «${input.publicId}».`,
        });
      }

      const balanceBefore = targetPlayer.balance;
      const reservedBefore = targetPlayer.reserved_balance;
      const reservedAfter = reservedBefore; // Jamás consume monedas reservadas

      const isAddition = input.direction === 'AGREGAR';
      if (!isAddition && balanceBefore < input.amount) {
        throw new BadRequestException({
          message: `La corrección no puede dejar saldo negativo ni tocar monedas reservadas. El jugador tiene ${balanceBefore} monedas disponibles (y ${reservedBefore} reservadas).`,
          code: 'CORRECTION_EXCEEDS_AVAILABLE',
        });
      }

      const balanceAfter = isAddition
        ? balanceBefore + input.amount
        : balanceBefore - input.amount;

      const updatedPlayer = await tx.user.update({
        where: { id: targetPlayer.id },
        data: {
          balance: balanceAfter,
        },
        select: {
          id: true,
          publicId: true,
          displayName: true,
          balance: true,
          reservedBalance: true,
          status: true,
        },
      });

      const refText =
        input.reference?.trim() ||
        `Ajuste Admin (${input.reason.trim().slice(0, 60)})`;

      const createdMovement = await tx.movement.create({
        data: {
          playerId: targetPlayer.id,
          operatorId: actor.id,
          type: isAddition
            ? MovementType.CORRECCION_SUMA
            : MovementType.CORRECCION_RESTA,
          status: MovementStatus.CONFIRMADO,
          concept: isAddition
            ? `Corrección (+): ${input.reason.trim()}`
            : `Corrección (-): ${input.reason.trim()}`,
          amount: input.amount,
          balanceBefore,
          balanceAfter,
          reservedBefore,
          reservedAfter,
          reference: refText,
          reason: input.reason.trim(),
          internalNote: input.internalNote?.trim() || null,
          idempotencyKey: input.idempotencyKey,
          operationDay,
        },
        include: {
          operator: {
            select: { displayName: true, publicId: true, role: true },
          },
        },
      });

      return {
        idempotentReplay: false,
        movement: this.toStaffMovementDto(createdMovement),
        player: updatedPlayer,
      };
    });
  }

  /**
   * Bloquea o desbloquea a un jugador (exclusivo ADMINISTRADOR).
   * - Al bloquear, revoca inmediatamente sus sesiones activas.
   * - Conserva intactos su saldo disponible, su saldo reservado, sus retiros y su historial.
   */
  async updatePlayerStatus(
    publicIdInput: string,
    input: UpdatePlayerStatusInput,
  ) {
    const normalizedId = publicIdInput.trim().toUpperCase();
    const player = await this.prisma.user.findUnique({
      where: { publicId: normalizedId },
    });

    if (!player || player.role !== UserRole.JUGADOR) {
      throw new NotFoundException({
        message: `No se encontró ninguna cuenta de jugador con el ID «${normalizedId}».`,
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: player.id },
        data: {
          status: input.status as UserStatus,
        },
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
      });

      if (input.status === UserStatus.BLOQUEADO) {
        await tx.session.deleteMany({
          where: { userId: player.id },
        });
      }

      return u;
    });

    return {
      player: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
      },
    };
  }

  /**
   * Lista de retiros filtrable por estado (exclusivo ADMINISTRADOR).
   */
  async listWithdrawals(params: {
    status?: WithdrawalStatus;
    publicId?: string;
    page: number;
    pageSize: number;
  }) {
    const { status, publicId, page, pageSize } = params;

    const whereClause: Prisma.WithdrawalRequestWhereInput = {
      ...(status ? { status } : {}),
      ...(publicId
        ? {
            player: {
              publicId: {
                contains: publicId.trim().toUpperCase(),
                mode: 'insensitive',
              },
            },
          }
        : {}),
    };

    const [totalCount, items] = await Promise.all([
      this.prisma.withdrawalRequest.count({ where: whereClause }),
      this.prisma.withdrawalRequest.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          player: {
            select: {
              id: true,
              publicId: true,
              displayName: true,
              balance: true,
              reservedBalance: true,
              status: true,
            },
          },
          reservedBy: {
            select: { displayName: true, publicId: true, role: true },
          },
          resolvedBy: {
            select: { displayName: true, publicId: true, role: true },
          },
        },
      }),
    ]);

    return {
      totalCount,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      withdrawals: items.map((w) => ({
        id: w.id,
        amount: w.amount,
        status: w.status,
        requestReference: w.requestReference,
        paymentReference: w.paymentReference,
        cancelReason: w.cancelReason,
        internalNote: w.internalNote,
        createdAt: w.createdAt.toISOString(),
        resolvedAt: w.resolvedAt ? w.resolvedAt.toISOString() : null,
        player: w.player,
        reservedBy: w.reservedBy,
        resolvedBy: w.resolvedBy,
      })),
    };
  }

  /**
   * Historial de movimientos de caja.
   * - El ADMINISTRADOR ve todos los movimientos y puede filtrar por jugador o tipo.
   * - El MODERADOR ve los movimientos de recarga que él mismo ejecutó.
   */
  async listMovements(
    params: {
      publicId?: string;
      type?: MovementType;
      page: number;
      pageSize: number;
    },
    actor: User,
  ) {
    const { publicId, type, page, pageSize } = params;

    const whereClause: Prisma.MovementWhereInput = {
      ...(actor.role === UserRole.MODERADOR ? { operatorId: actor.id } : {}),
      ...(type ? { type } : {}),
      ...(publicId
        ? {
            player: {
              publicId: {
                contains: publicId.trim().toUpperCase(),
                mode: 'insensitive',
              },
            },
          }
        : {}),
    };

    const [totalCount, items] = await Promise.all([
      this.prisma.movement.count({ where: whereClause }),
      this.prisma.movement.findMany({
        where: whereClause,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          player: {
            select: {
              id: true,
              publicId: true,
              displayName: true,
            },
          },
          operator: {
            select: {
              id: true,
              publicId: true,
              displayName: true,
              role: true,
            },
          },
        },
      }),
    ]);

    return {
      totalCount,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      movements: items.map((m) => ({
        ...this.toStaffMovementDto(m),
        player: m.player,
      })),
    };
  }

  /**
   * Gestión de personal (MODERADOR y ADMINISTRADOR) - exclusivo ADMINISTRADOR.
   */
  async listStaffMembers() {
    const { operationDay, timezone, serverTimeIso } = getCurrentOperationDay();

    const staffUsers = await this.prisma.user.findMany({
      where: {
        role: { in: [UserRole.MODERADOR, UserRole.ADMINISTRADOR] },
      },
      orderBy: [{ role: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        publicId: true,
        displayName: true,
        email: true,
        role: true,
        status: true,
        dailyRechargeLimit: true,
        createdAt: true,
      },
    });

    const consumptionByOperator = await this.prisma.movement.groupBy({
      by: ['operatorId'],
      where: {
        type: MovementType.RECARGA,
        operationDay,
      },
      _sum: {
        amount: true,
      },
    });

    const consumptionMap = new Map<string, number>();
    for (const row of consumptionByOperator) {
      consumptionMap.set(row.operatorId, row._sum.amount ?? 0);
    }

    return {
      operationDay,
      timezone,
      serverTimeIso,
      staff: staffUsers.map((u) => {
        const consumedToday = consumptionMap.get(u.id) ?? 0;
        const remainingToday =
          u.role === UserRole.MODERADOR
            ? Math.max(0, u.dailyRechargeLimit - consumedToday)
            : null;
        return {
          id: u.id,
          publicId: u.publicId,
          displayName: u.displayName,
          email: u.email,
          role: u.role,
          status: u.status,
          dailyRechargeLimit: u.dailyRechargeLimit,
          consumedToday,
          remainingToday,
          createdAt: u.createdAt.toISOString(),
        };
      }),
    };
  }

  private async generateUniquePublicId(): Promise<string> {
    for (let attempt = 0; attempt < 15; attempt++) {
      const candidate = generatePublicPlayerId();
      const existing = await this.prisma.user.findUnique({
        where: { publicId: candidate },
        select: { id: true },
      });
      if (!existing) return candidate;
    }
    throw new ConflictException('No se pudo asignar un ID público único.');
  }

  async createStaffMember(input: CreateStaffInput) {
    if (
      input.role === UserRole.ADMINISTRADOR &&
      input.confirmAdminGrant !== true
    ) {
      throw new BadRequestException({
        message:
          'Debes confirmar explícitamente que deseas conceder privilegios de ADMINISTRADOR a esta cuenta.',
        fieldErrors: {
          confirmAdminGrant:
            'Marca la casilla de confirmación para otorgar el rol ADMINISTRADOR.',
        },
      });
    }

    const existing = await this.prisma.user.findUnique({
      where: { email: input.email },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException({
        message: 'Ya existe una cuenta registrada con ese correo electrónico.',
        fieldErrors: {
          email: 'Este correo ya está registrado.',
        },
      });
    }

    const passwordHash = await argon2.hash(input.password, {
      type: argon2.argon2id,
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    const publicId = await this.generateUniquePublicId();

    const created = await this.prisma.user.create({
      data: {
        publicId,
        displayName: input.displayName,
        email: input.email,
        passwordHash,
        role: input.role as UserRole,
        status: UserStatus.ACTIVO,
        balance: 0,
        reservedBalance: 0,
        dailyRechargeLimit:
          input.role === UserRole.MODERADOR ? input.dailyRechargeLimit : 0,
      },
      select: {
        id: true,
        publicId: true,
        displayName: true,
        email: true,
        role: true,
        status: true,
        dailyRechargeLimit: true,
        createdAt: true,
      },
    });

    return {
      staffMember: {
        ...created,
        createdAt: created.createdAt.toISOString(),
      },
    };
  }

  async updateStaffMember(
    staffId: string,
    input: UpdateStaffInput,
    actor: User,
  ) {
    const target = await this.prisma.user.findUnique({
      where: { id: staffId },
    });

    if (
      !target ||
      (target.role !== UserRole.MODERADOR &&
        target.role !== UserRole.ADMINISTRADOR)
    ) {
      throw new NotFoundException({
        message: 'No se encontró la cuenta de personal indicada.',
      });
    }

    if (target.id === actor.id && input.status === UserStatus.BLOQUEADO) {
      throw new BadRequestException({
        message: 'No puedes bloquear tu propia cuenta de administrador.',
      });
    }

    if (
      target.id === actor.id &&
      input.role &&
      input.role !== UserRole.ADMINISTRADOR
    ) {
      throw new BadRequestException({
        message: 'No puedes quitarte el rol de administrador a ti mismo.',
      });
    }

    if (
      input.role === UserRole.ADMINISTRADOR &&
      target.role !== UserRole.ADMINISTRADOR &&
      input.confirmAdminGrant !== true
    ) {
      throw new BadRequestException({
        message:
          'Debes confirmar explícitamente el otorgamiento del rol ADMINISTRADOR.',
      });
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: target.id },
        data: {
          ...(input.role ? { role: input.role as UserRole } : {}),
          ...(input.status ? { status: input.status as UserStatus } : {}),
          ...(input.dailyRechargeLimit !== undefined
            ? { dailyRechargeLimit: input.dailyRechargeLimit }
            : {}),
        },
        select: {
          id: true,
          publicId: true,
          displayName: true,
          email: true,
          role: true,
          status: true,
          dailyRechargeLimit: true,
          createdAt: true,
        },
      });

      if (input.status === UserStatus.BLOQUEADO) {
        await tx.session.deleteMany({
          where: { userId: target.id },
        });
      }

      return u;
    });

    return {
      staffMember: {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
      },
    };
  }

  toPlayerMovementDto(m: Movement) {
    return {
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
      // Nota: internalNote NUNCA se expone al jugador
    };
  }

  toStaffMovementDto(
    m: Movement & {
      operator?: { displayName: string; publicId: string; role: UserRole };
    },
  ) {
    return {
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
      internalNote: m.internalNote,
      idempotencyKey: m.idempotencyKey,
      withdrawalId: m.withdrawalId,
      operationDay: m.operationDay,
      createdAt: m.createdAt.toISOString(),
      operator: m.operator,
    };
  }

  private async isDemoDb(tx?: any): Promise<boolean> {
    const client = tx || this.prisma;
    try {
      const rows = await client.$queryRaw<
        Array<{ current_database: string }>
      >`
        SELECT current_database() as current_database
      `;
      return rows[0]?.current_database?.toLowerCase() === 'bolita_test';
    } catch {
      return false;
    }
  }
}
