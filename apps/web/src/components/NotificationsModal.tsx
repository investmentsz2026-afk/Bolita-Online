import React from 'react';
import {
  ArrowDownLeft,
  Bell,
  BellOff,
  CheckCheck,
  CheckCircle2,
  Coins,
  Gift,
  Loader2,
  Send,
  Trophy,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  markAllNotificationsRead,
  markNotificationRead,
  NotificationItem,
  NotificationType,
} from '../lib/api';
import { formatDateTime } from '../lib/utils';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';

interface NotificationsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: NotificationItem[];
  unreadCount: number;
  isLoading?: boolean;
  onRefreshNotifications: () => void;
}

export const NotificationsModal: React.FC<NotificationsModalProps> = ({
  open,
  onOpenChange,
  notifications,
  unreadCount,
  isLoading = false,
  onRefreshNotifications,
}) => {
  const handleMarkAllRead = async () => {
    try {
      await markAllNotificationsRead();
      toast.success('Todas las notificaciones marcadas como leídas');
      onRefreshNotifications();
    } catch {
      toast.error('No se pudieron marcar como leídas');
    }
  };

  const handleNotificationClick = async (notif: NotificationItem) => {
    if (!notif.read) {
      try {
        await markNotificationRead(notif.id);
        onRefreshNotifications();
      } catch {
        // Ignorar error menor de marcación individual
      }
    }
  };

  const getNotificationIcon = (type: NotificationType) => {
    switch (type) {
      case 'TRANSFER_RECEIVED':
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#16E69A]/60 bg-[#16E69A]/15 text-[#16E69A]">
            <Coins className="h-5 w-5" />
          </div>
        );
      case 'TRANSFER_SENT':
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FFC83D]/60 bg-[#FFC83D]/15 text-[#FFC83D]">
            <Send className="h-5 w-5" />
          </div>
        );
      case 'RECHARGE_APPROVED':
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#16E69A]/60 bg-[#16E69A]/15 text-[#16E69A]">
            <ArrowDownLeft className="h-5 w-5" />
          </div>
        );
      case 'WITHDRAWAL_PAID':
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-400/60 bg-sky-500/20 text-sky-300">
            <CheckCircle2 className="h-5 w-5" />
          </div>
        );
      case 'PRIZE_WON':
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FFC83D]/65 bg-[#FFC83D]/20 text-[#FFC83D]">
            <Trophy className="h-5 w-5" />
          </div>
        );
      case 'WELCOME_BONUS':
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FFC83D]/70 bg-[#FFC83D]/20 text-[#FFC83D]">
            <Gift className="h-5 w-5" />
          </div>
        );
      case 'REFERRAL_BONUS':
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#16E69A]/70 bg-[#16E69A]/20 text-[#16E69A]">
            <Gift className="h-5 w-5" />
          </div>
        );
      case 'SYSTEM':
      default:
        return (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-500/45 bg-[#081A3D] text-slate-200">
            <Bell className="h-5 w-5" />
          </div>
        );
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85dvh] flex flex-col p-4 sm:p-5">
        {/* Cabecera */}
        <div className="flex items-center justify-between border-b border-ivory-border pb-3 pr-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-mint-border bg-mint text-forest">
              <Bell className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <DialogTitle className="text-base font-black">Notificaciones</DialogTitle>
                {unreadCount > 0 && (
                  <span className="flex h-5 items-center justify-center rounded-full bg-rose-500 px-2 text-[11px] font-black text-white">
                    {unreadCount} nueva{unreadCount > 1 ? 's' : ''}
                  </span>
                )}
              </div>
              <DialogDescription className="text-[11px]">
                Avisos de transferencias, recargas y sorteos
              </DialogDescription>
            </div>
          </div>

          {unreadCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleMarkAllRead}
              className="text-xs font-bold text-forest hover:bg-mint/40 shrink-0"
              title="Marcar todas como leídas"
            >
              <CheckCheck className="h-4 w-4 mr-1 text-forest" />
              <span className="hidden sm:inline">Marcar todas</span>
            </Button>
          )}
        </div>

        {/* Lista con scroll */}
        <div className="flex-1 overflow-y-auto divide-y divide-ivory-border py-1">
          {isLoading && notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-petrol-muted">
              <Loader2 className="h-8 w-8 animate-spin text-forest mb-2" />
              <span className="text-xs font-bold">Cargando notificaciones...</span>
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-petrol-muted space-y-2">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-ivory-warm border border-ivory-border text-petrol-muted">
                <BellOff className="h-7 w-7 opacity-60" />
              </div>
              <p className="text-sm font-extrabold text-petrol">No tienes notificaciones</p>
              <p className="text-xs text-petrol-muted max-w-[240px]">
                Aquí recibirás avisos inmediatos cuando te envíen monedas, recargas aprobadas o ganes en la ruleta.
              </p>
            </div>
          ) : (
            notifications.map((notif) => (
              <div
                key={notif.id}
                onClick={() => handleNotificationClick(notif)}
                className={`flex items-start gap-3 p-3 transition-colors cursor-pointer rounded-xl ${
                  !notif.read
                    ? 'bg-mint/40 hover:bg-mint/60 border border-mint-border/50 font-medium'
                    : 'hover:bg-ivory-warm/60 opacity-85'
                }`}
              >
                {getNotificationIcon(notif.type)}

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-1">
                    <p className="text-xs font-black text-petrol truncate">
                      {notif.title}
                    </p>
                    {!notif.read && (
                      <span className="h-2 w-2 shrink-0 rounded-full bg-forest ring-2 ring-white" />
                    )}
                  </div>

                  <p className="text-xs text-petrol/90 leading-snug mt-0.5 whitespace-pre-wrap break-words">
                    {notif.message}
                  </p>

                  <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-petrol-muted font-bold">
                    <span>{formatDateTime(notif.createdAt)}</span>
                    {notif.amount && (
                      <span className="font-black text-forest tabular-nums">
                        {notif.type === 'TRANSFER_SENT' ? '-' : '+'}
                        {notif.amount} monedas
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};
