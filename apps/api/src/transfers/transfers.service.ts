import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MovementStatus, MovementType, UserStatus } from '@prisma/client';
import { getCurrentOperationDay } from '../common/operation-time';
import { PrismaService } from '../prisma/prisma.service';
import { SendTransferInput } from './transfers.schemas';

@Injectable()
export class TransfersService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Busca un jugador por su publicId (ej. BL-G293FS)
   * Solo devuelve publicId y displayName para proteger la privacidad.
   */
  async searchRecipient(publicId: string, currentUserId: string) {
    const cleanId = publicId.trim().toUpperCase();

    const recipient = await this.prisma.user.findFirst({
      where: {
        publicId: { equals: cleanId, mode: 'insensitive' },
      },
      select: {
        id: true,
        publicId: true,
        displayName: true,
        status: true,
      },
    });

    if (!recipient) {
      return {
        found: false,
        message: 'No se encontró ningún jugador con ese ID.',
      };
    }

    if (recipient.id === currentUserId) {
      return {
        found: false,
        message: 'No puedes enviarte monedas a ti mismo.',
      };
    }

    if (recipient.status !== UserStatus.ACTIVO) {
      return {
        found: false,
        message: 'La cuenta de este jugador no se encuentra activa para recibir transferencias.',
      };
    }

    return {
      found: true,
      recipient: {
        publicId: recipient.publicId,
        displayName: recipient.displayName,
      },
    };
  }

  /**
   * Realiza una transferencia P2P de monedas atómica e idempotente entre jugadores.
   */
  async sendTransfer(senderId: string, input: SendTransferInput) {
    const cleanRecipientId = input.recipientPublicId.trim().toUpperCase();

    // Idempotencia: si ya se procesó con esta clave, devolver el resultado
    if (input.idempotencyKey) {
      const existing = await this.prisma.coinTransfer.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        include: {
          recipient: { select: { displayName: true, publicId: true } },
          sender: { select: { balance: true } },
        },
      });

      if (existing) {
        return {
          success: true,
          transfer: {
            id: existing.id,
            amount: existing.amount,
            recipientDisplayName: existing.recipient.displayName,
            recipientPublicId: existing.recipient.publicId,
            message: existing.message,
            createdAt: existing.createdAt.toISOString(),
            newBalance: existing.sender.balance,
          },
        };
      }
    }

    return await this.prisma.$transaction(async (tx) => {
      // 1. Bloqueo y verificación del emisor
      const sender = await tx.user.findUnique({
        where: { id: senderId },
      });

      if (!sender || sender.status !== UserStatus.ACTIVO) {
        throw new BadRequestException({
          message: 'Tu cuenta no está activa para realizar envíos de monedas.',
          code: 'SENDER_INACTIVE',
        });
      }

      const availableBalance = sender.balance - (sender.reservedBalance || 0);
      if (availableBalance < input.amount) {
        throw new BadRequestException({
          message: `Saldo disponible insuficiente. Tienes ${availableBalance} monedas disponibles y requieres ${input.amount}.`,
          code: 'INSUFFICIENT_BALANCE',
        });
      }

      // 2. Bloqueo y verificación del receptor
      const recipient = await tx.user.findFirst({
        where: { publicId: { equals: cleanRecipientId, mode: 'insensitive' } },
      });

      if (!recipient) {
        throw new NotFoundException({
          message: `El jugador con ID ${cleanRecipientId} no existe.`,
          code: 'RECIPIENT_NOT_FOUND',
        });
      }

      if (recipient.id === sender.id) {
        throw new BadRequestException({
          message: 'No puedes enviarte monedas a ti mismo.',
          code: 'CANNOT_SEND_TO_SELF',
        });
      }

      if (recipient.status !== UserStatus.ACTIVO) {
        throw new ConflictException({
          message: 'La cuenta del receptor no está activa para recibir transferencias.',
          code: 'RECIPIENT_INACTIVE',
        });
      }

      const { operationDay } = getCurrentOperationDay();

      // 3. Crear registro CoinTransfer
      const transfer = await tx.coinTransfer.create({
        data: {
          senderId: sender.id,
          recipientId: recipient.id,
          amount: input.amount,
          message: input.message || null,
          idempotencyKey: input.idempotencyKey || null,
        },
      });

      // 4. Actualizar balances atómicamente
      const senderAfterBalance = sender.balance - input.amount;
      const recipientAfterBalance = recipient.balance + input.amount;

      await tx.user.update({
        where: { id: sender.id },
        data: { balance: senderAfterBalance },
      });

      await tx.user.update({
        where: { id: recipient.id },
        data: { balance: recipientAfterBalance },
      });

      // 5. Registrar movimientos de auditoría para ambos jugadores
      const refCode = `TR-${transfer.id.substring(0, 8).toUpperCase()}`;

      await tx.movement.create({
        data: {
          playerId: sender.id,
          operatorId: sender.id,
          type: MovementType.TRANSFERENCIA_ENVIADA,
          status: MovementStatus.CONFIRMADO,
          concept: `Envío de monedas a ${recipient.displayName} (${recipient.publicId})`,
          amount: input.amount,
          balanceBefore: sender.balance,
          balanceAfter: senderAfterBalance,
          reservedBefore: sender.reservedBalance,
          reservedAfter: sender.reservedBalance,
          reference: refCode,
          operationDay,
          idempotencyKey: `tr_out_${transfer.id}`,
          internalNote: input.message ? `Mensaje: ${input.message}` : null,
        },
      });

      await tx.movement.create({
        data: {
          playerId: recipient.id,
          operatorId: sender.id,
          type: MovementType.TRANSFERENCIA_RECIBIDA,
          status: MovementStatus.CONFIRMADO,
          concept: `Monedas recibidas de ${sender.displayName} (${sender.publicId})`,
          amount: input.amount,
          balanceBefore: recipient.balance,
          balanceAfter: recipientAfterBalance,
          reservedBefore: recipient.reservedBalance,
          reservedAfter: recipient.reservedBalance,
          reference: refCode,
          operationDay,
          idempotencyKey: `tr_in_${transfer.id}`,
          internalNote: input.message ? `Mensaje: ${input.message}` : null,
        },
      });

      // 6. Crear notificaciones para ambos usuarios
      await tx.notification.create({
        data: {
          userId: recipient.id,
          type: 'TRANSFER_RECEIVED',
          title: '¡Recibiste monedas!',
          message: `${sender.displayName} (${sender.publicId}) te envió ${input.amount} monedas.${input.message ? ` Mensaje: "${input.message}"` : ''}`,
          amount: input.amount,
        },
      });

      await tx.notification.create({
        data: {
          userId: sender.id,
          type: 'TRANSFER_SENT',
          title: 'Envío de monedas exitoso',
          message: `Enviaste ${input.amount} monedas a ${recipient.displayName} (${recipient.publicId}).`,
          amount: input.amount,
        },
      });

      return {
        success: true,
        transfer: {
          id: transfer.id,
          amount: transfer.amount,
          recipientDisplayName: recipient.displayName,
          recipientPublicId: recipient.publicId,
          message: transfer.message,
          createdAt: transfer.createdAt.toISOString(),
          newBalance: senderAfterBalance,
        },
      };
    });
  }

  /**
   * Obtiene el historial de transferencias enviadas y recibidas del usuario
   */
  async getMyTransfers(userId: string) {
    const transfers = await this.prisma.coinTransfer.findMany({
      where: {
        OR: [{ senderId: userId }, { recipientId: userId }],
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        sender: { select: { displayName: true, publicId: true } },
        recipient: { select: { displayName: true, publicId: true } },
      },
    });

    return {
      transfers: transfers.map((t) => ({
        id: t.id,
        isOutgoing: t.senderId === userId,
        otherParty:
          t.senderId === userId
            ? { displayName: t.recipient.displayName, publicId: t.recipient.publicId }
            : { displayName: t.sender.displayName, publicId: t.sender.publicId },
        amount: t.amount,
        message: t.message,
        createdAt: t.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Obtiene las notificaciones del usuario y el conteo de no leídas
   */
  async getNotifications(userId: string) {
    const [notifications, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
      this.prisma.notification.count({
        where: { userId, read: false },
      }),
    ]);

    return {
      unreadCount,
      notifications: notifications.map((n) => ({
        id: n.id,
        type: n.type,
        title: n.title,
        message: n.message,
        amount: n.amount,
        read: n.read,
        linkUrl: n.linkUrl,
        createdAt: n.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Marca todas las notificaciones como leídas
   */
  async markAllNotificationsRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, read: false },
      data: { read: true },
    });
    return { success: true };
  }

  /**
   * Marca una notificación individual como leída
   */
  async markNotificationRead(userId: string, notificationId: string) {
    await this.prisma.notification.updateMany({
      where: { id: notificationId, userId },
      data: { read: true },
    });
    return { success: true };
  }

  /**
   * Módulo para administradores: listado completo de transferencias P2P
   */
  async getAllTransfersForAdmin(params: {
    page?: number;
    pageSize?: number;
    search?: string;
  }) {
    const page = Math.max(1, params.page || 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize || 20));
    const skip = (page - 1) * pageSize;

    const where: any = {};
    if (params.search && params.search.trim().length > 0) {
      const q = params.search.trim();
      where.OR = [
        { sender: { publicId: { contains: q, mode: 'insensitive' } } },
        { sender: { displayName: { contains: q, mode: 'insensitive' } } },
        { recipient: { publicId: { contains: q, mode: 'insensitive' } } },
        { recipient: { displayName: { contains: q, mode: 'insensitive' } } },
        { message: { contains: q, mode: 'insensitive' } },
      ];
    }

    const [transfers, totalCount, statsAgg] = await Promise.all([
      this.prisma.coinTransfer.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        include: {
          sender: {
            select: { displayName: true, publicId: true, balance: true },
          },
          recipient: {
            select: { displayName: true, publicId: true, balance: true },
          },
        },
      }),
      this.prisma.coinTransfer.count({ where }),
      this.prisma.coinTransfer.aggregate({
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    // Estadísticas de hoy
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const todayStats = await this.prisma.coinTransfer.aggregate({
      where: { createdAt: { gte: todayStart } },
      _sum: { amount: true },
      _count: { id: true },
    });

    return {
      page,
      pageSize,
      totalCount,
      totalPages: Math.ceil(totalCount / pageSize),
      stats: {
        totalAmountAllTime: statsAgg._sum.amount || 0,
        totalTransfersAllTime: statsAgg._count.id || 0,
        totalAmountToday: todayStats._sum.amount || 0,
        totalTransfersToday: todayStats._count.id || 0,
      },
      transfers: transfers.map((t) => ({
        id: t.id,
        amount: t.amount,
        message: t.message,
        createdAt: t.createdAt.toISOString(),
        sender: {
          displayName: t.sender.displayName,
          publicId: t.sender.publicId,
          balance: t.sender.balance,
        },
        recipient: {
          displayName: t.recipient.displayName,
          publicId: t.recipient.publicId,
          balance: t.recipient.balance,
        },
      })),
    };
  }
}
