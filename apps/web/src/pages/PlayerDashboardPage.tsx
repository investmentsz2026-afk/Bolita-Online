import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Link,
  NavLink,
  Outlet,
  useNavigate,
  useOutletContext,
} from 'react-router-dom';
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Ban,
  Bell,
  CheckCircle2,
  CircleDot,
  Clock,
  Coins,
  ExternalLink,
  History,
  Home,
  LogOut,
  MessageCircle,
  RefreshCw,
  Send,
  Shield,
  Sliders,
  Ticket,
  User as UserIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  APP_CONFIG,
  buildGeneralSupportWhatsAppMessage,
  buildWhatsAppUrl,
} from '../config/constants';
import { useAuth } from '../context/AuthContext';
import {
  apiRequest,
  getNotifications,
  NotificationItem,
  PlayerMovementItem,
  PlayerTicketItem,
  PublicRoundInfo,
  PublicTableStatusResponse,
} from '../lib/api';
import { formatDateTime, formatShortDate } from '../lib/utils';
import { BrandLogo } from '../components/BrandLogo';
import { CopyPlayerIdButton } from '../components/CopyPlayerIdButton';
import {
  CoinActionType,
  WhatsAppCoinsModal,
} from '../components/WhatsAppCoinsModal';
import { SendCoinsModal } from '../components/SendCoinsModal';
import { NotificationsModal } from '../components/NotificationsModal';
import { LiveRouletteSpinModal } from '../components/LiveRouletteSpinModal';
import {
  BetResultNoticeData,
  BetResultNoticeModal,
} from '../components/BetResultNoticeModal';
import {
  RoundVerificationTarget,
  RoundVerifierDialog,
} from '../components/RoundVerifierDialog';
import { Button } from '../components/ui/Button';

export const PlayerLayout: React.FC = () => {
  const { user, isRefreshing, refreshSession } = useAuth();
  const [modalOpen, setModalOpen] = useState(false);
  const [modalAction, setModalAction] = useState<CoinActionType>('RECARGAR');
  const [isCoinsBouncing, setIsCoinsBouncing] = useState(false);

  // Transferencias de monedas P2P y Notificaciones
  const [sendCoinsModalOpen, setSendCoinsModalOpen] = useState(false);
  const [notificationsModalOpen, setNotificationsModalOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotificationsCount, setUnreadNotificationsCount] = useState<number>(0);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState<boolean>(false);

  // Estado GLOBAL del sorteo, tickets y modales con máxima prioridad en toda la app
  const [tableState, setTableState] = useState<PublicTableStatusResponse | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [remainingSecs, setRemainingSecs] = useState<number>(0);
  const [myTickets, setMyTickets] = useState<PlayerTicketItem[]>([]);
  const [liveSpinModalOpen, setLiveSpinModalOpen] = useState<boolean>(false);
  const [liveSpinRound, setLiveSpinRound] = useState<PublicRoundInfo | null>(null);
  const [betResultModalData, setBetResultModalData] = useState<BetResultNoticeData | null>(null);
  const [verifierOpen, setVerifierOpen] = useState<boolean>(false);
  const [verifierTarget, setVerifierTarget] = useState<RoundVerificationTarget | null>(null);
  const lastSeenRevealedRef = useRef<string | null>(null);

  const loadNotifications = useCallback(async () => {
    if (!user?.id) return;
    try {
      setIsLoadingNotifications(true);
      const res = await getNotifications();
      setNotifications(res.notifications || []);
      setUnreadNotificationsCount(res.unreadCount || 0);
    } catch {
      // Ignora errores temporales
    } finally {
      setIsLoadingNotifications(false);
    }
  }, [user?.id]);

  const loadTableStatus = useCallback(async () => {
    try {
      const data = await apiRequest<PublicTableStatusResponse>('/table/status', { method: 'GET' });
      setTableState(data);
      if (data.serverTime) {
        const srvMs = new Date(data.serverTime).getTime();
        if (!Number.isNaN(srvMs)) {
          const offset = srvMs - Date.now();
          setServerOffsetMs(offset);
          if (data.activeRound) {
            const closeMs = new Date(data.activeRound.closesAt).getTime();
            const secs = Math.max(0, Math.floor((closeMs - srvMs) / 1000));
            setRemainingSecs(secs);
          } else {
            setRemainingSecs(0);
          }
        }
      }
      return data;
    } catch {
      return null;
    }
  }, []);

  const loadMyTickets = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await apiRequest<{ tickets: PlayerTicketItem[] }>('/table/tickets/my', { method: 'GET' });
      setMyTickets(res.tickets);

      const storageKey = `bolita_seen_rounds_${user.id}`;
      let seenRounds: string[] = [];
      try {
        seenRounds = JSON.parse(localStorage.getItem(storageKey) || '[]');
      } catch {
        seenRounds = [];
      }

      const settledTickets = (res.tickets || []).filter(
        (t) => t.status === 'GANADOR' || t.status === 'SIN_PREMIO',
      );

      if (settledTickets.length > 0) {
        const roundsMap = new Map<string, PlayerTicketItem[]>();
        for (const t of settledTickets) {
          const list = roundsMap.get(t.roundPublicId) || [];
          list.push(t);
          roundsMap.set(t.roundPublicId, list);
        }

        for (const [roundCode, rTickets] of roundsMap.entries()) {
          if (!seenRounds.includes(roundCode)) {
            const isWinner = rTickets.some((t) => t.status === 'GANADOR');
            const totalWon = rTickets.reduce(
              (acc, t) => acc + (t.creditedPayout || 0),
              0,
            );
            const winNum = rTickets[0].revealedWinningNumber ?? null;
            setBetResultModalData({
              roundPublicId: roundCode,
              winningNumber: winNum,
              isWinner,
              totalWon,
              tickets: rTickets,
            });
            break;
          }
        }
      }
    } catch {
      // Ignora errores temporales de conexión
    }
  }, [user?.id]);

  useEffect(() => {
    loadTableStatus();
    loadMyTickets();
    loadNotifications();
    const notifInterval = setInterval(loadNotifications, 25000);
    return () => clearInterval(notifInterval);
  }, [loadTableStatus, loadMyTickets, loadNotifications]);

  // Si se emite un ticket en cualquier pestaña, sincronizar inmediatamente
  useEffect(() => {
    const handleTicketsUpdated = () => {
      loadMyTickets();
      loadTableStatus();
    };
    window.addEventListener('bolita:tickets-updated', handleTicketsUpdated);
    return () => {
      window.removeEventListener('bolita:tickets-updated', handleTicketsUpdated);
    };
  }, [loadMyTickets, loadTableStatus]);

  // Polling suave y actualización al volver el foco a la aplicación
  useEffect(() => {
    const pollInterval = setInterval(() => {
      loadTableStatus();
    }, 10_000);

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        loadTableStatus();
        loadMyTickets();
      }
    };
    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleFocus);
    };
  }, [loadTableStatus, loadMyTickets]);

  // Si se acaba de liquidar una ronda, abrir el modal de ruleta en vivo prioritario
  useEffect(() => {
    const rev = tableState?.latestRevealedRound;
    if (rev && rev.publicCode && rev.publicCode !== lastSeenRevealedRef.current) {
      if (lastSeenRevealedRef.current !== null && rev.revealedWinningNumber !== null) {
        setLiveSpinRound(rev);
        setLiveSpinModalOpen(true);
      }
      lastSeenRevealedRef.current = rev.publicCode;
      refreshSession();
      loadMyTickets();
    }
  }, [tableState?.latestRevealedRound, refreshSession, loadMyTickets]);

  // Reloj regresivo global sincronizado con el servidor
  useEffect(() => {
    if (!tableState?.activeRound) {
      setRemainingSecs(0);
      return;
    }
    const closesAtMs = new Date(tableState.activeRound.closesAt).getTime();
    let triggeredRollover = false;

    const interval = setInterval(() => {
      const estimatedServerNow = Date.now() + serverOffsetMs;
      const diffSecs = Math.max(
        0,
        Math.floor((closesAtMs - estimatedServerNow) / 1000),
      );
      setRemainingSecs(diffSecs);

      if (diffSecs === 0 && !triggeredRollover) {
        triggeredRollover = true;
        loadTableStatus().then((freshData) => {
          if (
            freshData?.latestRevealedRound &&
            freshData.latestRevealedRound.revealedWinningNumber !== null
          ) {
            setLiveSpinRound(freshData.latestRevealedRound);
            setLiveSpinModalOpen(true);
          }
        });
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [tableState?.activeRound, serverOffsetMs, loadTableStatus]);

  const handleDismissBetResultModal = () => {
    if (betResultModalData && user?.id) {
      const storageKey = `bolita_seen_rounds_${user.id}`;
      try {
        const seenRounds: string[] = JSON.parse(
          localStorage.getItem(storageKey) || '[]',
        );
        if (!seenRounds.includes(betResultModalData.roundPublicId)) {
          seenRounds.push(betResultModalData.roundPublicId);
          localStorage.setItem(storageKey, JSON.stringify(seenRounds));
        }
      } catch {}
      setBetResultModalData(null);
    }
  };

  useEffect(() => {
    const handleCoinsArrived = () => {
      setIsCoinsBouncing(true);
      refreshSession();
      setTimeout(() => setIsCoinsBouncing(false), 1400);
    };

    window.addEventListener('bolita:coins-arrived', handleCoinsArrived);
    return () => {
      window.removeEventListener('bolita:coins-arrived', handleCoinsArrived);
    };
  }, [refreshSession]);

  if (!user) return null;

  const openCoinsModal = (action: CoinActionType) => {
    setModalAction(action);
    setModalOpen(true);
  };

  const navItems = [
    {
      to: '/panel',
      end: true,
      label: 'Inicio',
      icon: Home,
    },
    {
      to: '/panel/mesa',
      end: false,
      label: 'Mesa',
      icon: CircleDot,
    },
    {
      to: '/panel/movimientos',
      end: false,
      label: 'Movimientos',
      icon: History,
    },
    {
      to: '/panel/perfil',
      end: false,
      label: 'Perfil',
      icon: UserIcon,
    },
  ];

  return (
    <div className="min-h-dvh bg-ivory text-petrol flex flex-col pb-24 md:pb-8">
      {/* Encabezado compacto con símbolo "b" */}
      <header className="sticky top-0 z-30 border-b border-ivory-border bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3 sm:px-4 py-2.5">
          <Link
            to="/panel"
            className="flex min-w-0 items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
          >
            <BrandLogo variant="symbol" size="md" />
            <div className="min-w-0">
              <span className="block truncate text-sm font-extrabold leading-tight text-petrol">
                Bolita Online
              </span>
              <span className="block truncate text-xs font-extrabold text-forest tabular-nums">
                {user.publicId}
              </span>
            </div>
          </Link>

          {/* Navegación superior visible en escritorio */}
          <nav
            aria-label="Navegación principal en escritorio"
            className="hidden md:flex items-center gap-1.5"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex min-h-[44px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${
                      isActive
                        ? 'bg-mint text-forest border border-mint-border'
                        : 'text-petrol-muted hover:bg-ivory-warm hover:text-petrol'
                    }`
                  }
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* Monedas del usuario visibles permanentemente en el encabezado con animación de llegada */}
            <button
              id="header-coins-badge"
              type="button"
              onClick={() => {
                setModalAction('RECARGAR');
                setModalOpen(true);
              }}
              title="Tu saldo disponible · Toca para recargar o retirar monedas"
              className={`flex min-h-[36px] items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-black text-petrol transition-all cursor-pointer shadow-xs active:scale-95 ${
                isCoinsBouncing
                  ? 'scale-125 border-gold bg-gold ring-4 ring-gold/60 text-petrol-deep animate-bounce'
                  : 'border-gold-edge/50 bg-gold-light/40 hover:bg-gold-light hover:border-gold'
              }`}
            >
              <Coins
                className={`h-4 w-4 shrink-0 transition-transform ${
                  isCoinsBouncing ? 'text-petrol-deep scale-125' : 'text-gold-dark'
                }`}
                aria-hidden="true"
              />
              <span className="tabular-nums font-black text-forest text-sm">
                {user.balance}
              </span>
              <span className="hidden sm:inline text-[11px] font-bold text-petrol-muted">
                monedas
              </span>
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-forest text-[11px] text-white font-black leading-none ml-0.5">
                +
              </span>
            </button>

            {/* Botón moderno de campana de notificaciones para celular y escritorio */}
            <button
              id="header-notifications-btn"
              type="button"
              onClick={() => setNotificationsModalOpen(true)}
              title={`Notificaciones · ${unreadNotificationsCount} sin leer`}
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-ivory-border bg-white text-petrol-muted hover:border-mint-border hover:bg-mint/40 hover:text-forest transition-all cursor-pointer shadow-xs active:scale-95"
              aria-label={`Notificaciones (${unreadNotificationsCount} no leídas)`}
            >
              <Bell className="h-4.5 w-4.5 text-petrol" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white shadow-xs animate-pulse">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                refreshSession();
                loadNotifications();
              }}
              disabled={isRefreshing}
              aria-label="Actualizar saldo y movimientos"
            >
              <RefreshCw
                className={`h-4 w-4 text-forest ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Actualizar</span>
            </Button>

            {(user.role === 'ADMINISTRADOR' || user.role === 'MODERADOR') && (
              <Button asChild variant="secondary" size="sm">
                <Link to="/admin">
                  <Shield className="h-4 w-4 text-forest" />
                  <span>Caja</span>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Contenido de cada pestaña */}
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-4">
        <Outlet
          context={{
            openCoinsModal,
            openSendCoinsModal: () => setSendCoinsModalOpen(true),
            openNotificationsModal: () => setNotificationsModalOpen(true),
          }}
        />
      </main>

      {/* Navegación inferior fija en móvil para Inicio, Mesa, Movimientos y Perfil respetando safe-area */}
      <nav
        aria-label="Navegación inferior del jugador"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-ivory-border bg-white/95 pb-safe backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 px-1.5 pt-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[50px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest ${
                    isActive
                      ? 'bg-mint text-forest'
                      : 'text-petrol-muted hover:text-petrol'
                  }`
                }
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>

      <WhatsAppCoinsModal
        open={modalOpen}
        onOpenChange={setModalOpen}
        actionType={modalAction}
        publicId={user.publicId}
        availableBalance={user.balance}
      />

      {/* Modal de Enviar Monedas a otros participantes */}
      <SendCoinsModal
        open={sendCoinsModalOpen}
        onOpenChange={setSendCoinsModalOpen}
        senderPublicId={user.publicId}
        senderBalance={user.balance}
        onTransferSuccess={() => {
          refreshSession();
          loadNotifications();
        }}
      />

      {/* Modal y Bandeja de Notificaciones */}
      <NotificationsModal
        open={notificationsModalOpen}
        onOpenChange={setNotificationsModalOpen}
        notifications={notifications}
        unreadCount={unreadNotificationsCount}
        isLoading={isLoadingNotifications}
        onRefreshNotifications={() => {
          loadNotifications();
          refreshSession();
        }}
      />

      {/* Modal GLOBAL de Ruleta en Vivo: se muestra en Inicio, Mesa, Movimientos o Perfil */}
      <LiveRouletteSpinModal
        open={liveSpinModalOpen}
        onClose={() => setLiveSpinModalOpen(false)}
        round={liveSpinRound || tableState?.latestRevealedRound || null}
        serverOffsetMs={serverOffsetMs}
        myTickets={myTickets}
        onOpenVerifier={() => {
          const lr = liveSpinRound || tableState?.latestRevealedRound;
          if (lr && lr.revealedWinningNumber !== null && lr.revealedSecretHex) {
            setVerifierTarget({
              roundCode: lr.publicCode,
              formatVersion: lr.formatVersion,
              commitmentHash: lr.commitmentHash,
              winningNumber: lr.revealedWinningNumber,
              secretHex: lr.revealedSecretHex,
              revealedAt: lr.closesAt,
            });
            setVerifierOpen(true);
          }
        }}
      />

      {/* Modal GLOBAL de Notificación de Ganaste / Perdiste con fuegos artificiales y cobro de monedas */}
      <BetResultNoticeModal
        open={Boolean(betResultModalData) && !liveSpinModalOpen}
        onClose={handleDismissBetResultModal}
        data={betResultModalData}
      />

      {/* Diálogo verificador SHA-256 en el navegador accesible globalmente */}
      <RoundVerifierDialog
        open={verifierOpen}
        onOpenChange={setVerifierOpen}
        target={verifierTarget}
      />
    </div>
  );
};

interface OutletContextType {
  openCoinsModal: (action: CoinActionType) => void;
  openSendCoinsModal: () => void;
  openNotificationsModal: () => void;
}

/**
 * Metadatos visuales de cada movimiento: diferencia recarga, reserva, retiro pagado,
 * cancelación, transferencias enviadas/recibidas y corrección mediante texto, icono y color.
 */
function getMovementVisualMeta(m: PlayerMovementItem): {
  typeLabel: string;
  statusLabel: string;
  signPrefix: string;
  amountColor: string;
  badgeClass: string;
  iconBgClass: string;
  IconComp: React.FC<{ className?: string }>;
} {
  if (m.type === 'TRANSFERENCIA_ENVIADA') {
    return {
      typeLabel: 'Envío de monedas',
      statusLabel: 'Enviado',
      signPrefix: '-',
      amountColor: 'text-amber-800',
      badgeClass: 'border-gold-edge/40 bg-gold-light text-petrol',
      iconBgClass: 'bg-gold-light text-petrol border-gold-edge/40',
      IconComp: Send,
    };
  }
  if (m.type === 'TRANSFERENCIA_RECIBIDA') {
    return {
      typeLabel: 'Monedas recibidas',
      statusLabel: 'Acreditado',
      signPrefix: '+',
      amountColor: 'text-forest',
      badgeClass: 'border-mint-border bg-mint text-forest',
      iconBgClass: 'bg-mint text-forest border-mint-border',
      IconComp: Coins,
    };
  }
  if (m.type === 'RECARGA') {
    return {
      typeLabel: 'Recarga acreditada',
      statusLabel: 'Confirmada',
      signPrefix: '+',
      amountColor: 'text-forest',
      badgeClass: 'border-mint-border bg-mint text-forest',
      iconBgClass: 'bg-mint text-forest border-mint-border',
      IconComp: ArrowDownLeft,
    };
  }
  if (m.type === 'RETIRO_RESERVA') {
    const isPaid = m.status === 'PAGADO';
    const isCancelled = m.status === 'CANCELADO';
    return {
      typeLabel: 'Reserva de retiro',
      statusLabel: isPaid
        ? 'Liquidada'
        : isCancelled
          ? 'Liberada'
          : 'En reserva',
      signPrefix: '-',
      amountColor: 'text-amber-800',
      badgeClass: 'border-gold-edge/40 bg-gold-light text-petrol',
      iconBgClass: 'bg-gold-light text-petrol border-gold-edge/40',
      IconComp: Clock,
    };
  }
  if (m.type === 'RETIRO_PAGO') {
    return {
      typeLabel: 'Retiro pagado',
      statusLabel: 'Pagado',
      signPrefix: '',
      amountColor: 'text-petrol',
      badgeClass: 'border-emerald-300 bg-emerald-50 text-emerald-900',
      iconBgClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
      IconComp: CheckCircle2,
    };
  }
  if (m.type === 'RETIRO_CANCELACION') {
    return {
      typeLabel: 'Retiro cancelado (devuelto)',
      statusLabel: 'Devuelto al disponible',
      signPrefix: '+',
      amountColor: 'text-forest',
      badgeClass: 'border-ivory-border bg-ivory-warm text-petrol-muted',
      iconBgClass: 'bg-ivory-warm text-petrol-muted border-ivory-border',
      IconComp: Ban,
    };
  }
  if (m.type === 'CORRECCION_SUMA') {
    return {
      typeLabel: 'Ajuste a favor',
      statusLabel: 'Confirmado',
      signPrefix: '+',
      amountColor: 'text-forest',
      badgeClass: 'border-mint-border bg-mint text-forest',
      iconBgClass: 'bg-mint text-forest border-mint-border',
      IconComp: Sliders,
    };
  }
  if (m.type === 'APUESTA') {
    return {
      typeLabel: 'Jugada en mesa',
      statusLabel: 'Confirmada',
      signPrefix: '-',
      amountColor: 'text-petrol',
      badgeClass: 'border-gold-edge/40 bg-gold-light text-petrol',
      iconBgClass: 'bg-gold-light text-petrol border-gold-edge/40',
      IconComp: Ticket,
    };
  }
  if (m.type === 'PREMIO') {
    return {
      typeLabel: 'Premio de ronda acreditado',
      statusLabel: 'Acreditado',
      signPrefix: '+',
      amountColor: 'text-forest',
      badgeClass: 'border-mint-border bg-mint text-forest',
      iconBgClass: 'bg-mint text-forest border-mint-border',
      IconComp: CheckCircle2,
    };
  }
  return {
    typeLabel: 'Ajuste de descuento',
    statusLabel: 'Confirmado',
    signPrefix: '-',
    amountColor: 'text-rose-800',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-900',
    iconBgClass: 'bg-rose-50 text-rose-800 border-rose-200',
    IconComp: Sliders,
  };
}

export const PlayerHomeTab: React.FC = () => {
  const { user, movements, tableStatusLabel, activeRound } = useAuth();
  const { openCoinsModal, openSendCoinsModal } = useOutletContext<OutletContextType>();

  if (!user) return null;

  const recentMovements = movements.slice(0, 4);

  return (
    <div className="space-y-4">
      {/* Primer bloque: "¿Cuánto tengo y qué puedo hacer?" — Tarjeta de saldo con profundidad */}
      <section
        aria-label="Tu saldo y acciones principales"
        className="rounded-3xl border-2 border-mint-border bg-gradient-to-b from-mint to-white p-5 shadow-balance space-y-4"
      >
        {/* Cabecera compacta con nombre e ID copiable */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-mint-border/70 pb-3">
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-petrol-muted">
              Hola, {user.displayName}
            </span>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="text-xs font-bold text-petrol-muted">ID:</span>
              <span
                data-testid="player-public-id"
                className="font-extrabold text-sm text-forest tabular-nums"
              >
                {user.publicId}
              </span>
            </div>
          </div>
          <CopyPlayerIdButton publicId={user.publicId} size="sm" label="Copiar ID" />
        </div>

        {/* Saldo disponible en grande y reserva para retiro debajo con su etiqueta */}
        <div className="space-y-2">
          <div>
            <span className="block text-xs font-extrabold uppercase tracking-wider text-petrol-muted">
              Saldo disponible
            </span>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span
                data-testid="player-balance"
                className="tabular-nums text-4xl font-extrabold tracking-tight text-petrol sm:text-5xl"
              >
                {user.balance}
              </span>
              <span className="text-base font-extrabold text-petrol-muted">
                monedas
              </span>
            </div>
          </div>

          <div className="inline-flex items-center gap-2 rounded-xl border border-ivory-border bg-white/90 px-3 py-1.5 text-xs">
            <Clock className="h-3.5 w-3.5 text-gold-dark" aria-hidden="true" />
            <span className="font-bold text-petrol-muted">
              Reservado para retiro:
            </span>
            <span
              data-testid="player-reserved-balance"
              className="tabular-nums font-extrabold text-petrol"
            >
              {user.reservedBalance ?? 0}
            </span>
            <span className="font-semibold text-petrol-muted">monedas</span>
          </div>
        </div>

        {/* Tres acciones principales visibles: Recargar, Enviar y Retirar */}
        <div className="grid grid-cols-3 gap-2 pt-1">
          <Button
            type="button"
            variant="default"
            size="default"
            onClick={() => openCoinsModal('RECARGAR')}
            data-testid="btn-open-recharge"
            className="px-2"
          >
            <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
            <span>Recargar</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={openSendCoinsModal}
            data-testid="btn-open-send-coins"
            className="px-2 border-gold-edge/70 bg-gold-light hover:bg-gold text-petrol font-black"
          >
            <Send className="h-4 w-4 text-gold-dark" aria-hidden="true" />
            <span>Enviar</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={() => openCoinsModal('RETIRAR')}
            data-testid="btn-open-withdraw"
            className="px-2"
          >
            <ArrowUpRight className="h-4 w-4 text-forest" aria-hidden="true" />
            <span>Retirar</span>
          </Button>
        </div>
      </section>

      {/* Segundo bloque: Entrada clara a «Mesa» con el estado de la ronda activa */}
      <section
        aria-label="Estado actual de la mesa y acceso para apostar"
        className="rounded-2xl border border-ivory-border bg-white p-4 shadow-card space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-edge/40 bg-gold-light text-petrol">
              <CircleDot className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="space-y-0.5">
              <span className="text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
                Mesa compartida · 1 al 100
              </span>
              <h2 className="text-sm font-extrabold text-petrol">
                {tableStatusLabel}
              </h2>
              <p className="text-xs font-medium text-petrol-muted leading-relaxed">
                {activeRound
                  ? `Pago total ${activeRound.payoutMultiplier} por 1 · Elige tu número y recibe tu ticket verificable.`
                  : 'Cada hora se revela un ganador para toda la mesa.'}
              </p>
            </div>
          </div>
        </div>

        <Button
          asChild
          variant="default"
          size="full"
          data-testid="btn-enter-table-from-home"
        >
          <Link to="/panel/mesa">
            <CircleDot className="h-4 w-4" aria-hidden="true" />
            <span>Entrar a la Mesa (1 al 100)</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </Button>
      </section>

      {/* Tercer bloque: Últimos movimientos */}
      <section
        aria-label="Últimos movimientos"
        className="rounded-2xl border border-ivory-border bg-white p-4 shadow-card space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-petrol">
            Últimos movimientos
          </h2>
          <Link
            to="/panel/movimientos"
            className="text-xs font-extrabold text-forest hover:underline"
          >
            Ver todos
          </Link>
        </div>

        {recentMovements.length === 0 ? (
          <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-4 text-center">
            <p className="text-xs font-extrabold text-petrol">
              Todavía no tienes movimientos
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-petrol-muted">
              Tus recargas y retiros confirmados aparecerán aquí.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-ivory-border">
            {recentMovements.map((m) => {
              const meta = getMovementVisualMeta(m);
              const Icon = meta.IconComp;
              return (
                <article
                  key={m.id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${meta.iconBgClass}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-petrol">
                        {meta.typeLabel}
                      </p>
                      <p className="truncate text-[11px] font-medium text-petrol-muted">
                        {formatDateTime(m.createdAt)} · Ref: {m.reference}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`block text-sm font-extrabold tabular-nums ${meta.amountColor}`}
                    >
                      {meta.signPrefix}
                      {m.amount}
                    </span>
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${meta.badgeClass}`}
                    >
                      {meta.statusLabel}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export const PlayerMovementsTab: React.FC = () => {
  const { user, movements, isRefreshing, refreshSession } = useAuth();
  const { openCoinsModal } = useOutletContext<OutletContextType>();

  if (!user) return null;

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-ivory-border bg-white p-4 sm:p-5 shadow-card space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-extrabold text-petrol">Movimientos</h1>
            <p className="text-xs font-medium text-petrol-muted">
              Historial de tu cuenta{' '}
              <strong className="font-extrabold text-forest tabular-nums">
                {user.publicId}
              </strong>
            </p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => refreshSession()}
            disabled={isRefreshing}
          >
            <RefreshCw
              className={`h-4 w-4 text-forest ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Actualizar</span>
          </Button>
        </div>

        {movements.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-ivory-border bg-ivory px-4 py-8 text-center">
            <div className="mb-2.5 flex h-11 w-11 items-center justify-center rounded-2xl border border-mint-border bg-mint text-forest">
              <History className="h-5 w-5" aria-hidden="true" />
            </div>
            <h2 className="text-sm font-extrabold text-petrol">
              Todavía no tienes movimientos
            </h2>
            <p className="mt-1 max-w-xs text-xs font-medium leading-relaxed text-petrol-muted">
              Cuando el administrador o moderador registre una recarga o retiro,
              verás concepto, fecha, importe y estado aquí.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2.5">
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => openCoinsModal('RECARGAR')}
              >
                <ArrowDownLeft className="h-4 w-4" aria-hidden="true" />
                <span>Recargar</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => openCoinsModal('RETIRAR')}
              >
                <ArrowUpRight className="h-4 w-4 text-forest" aria-hidden="true" />
                <span>Retirar</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-ivory-border">
            {movements.map((m) => {
              const meta = getMovementVisualMeta(m);
              const Icon = meta.IconComp;
              return (
                <article
                  key={m.id}
                  data-testid={`player-movement-${m.id}`}
                  className="flex items-start justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                >
                  {/* Izquierda: Icono, Concepto, Fecha y Referencia */}
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${meta.iconBgClass}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <h2 className="text-sm font-extrabold text-petrol">
                        {meta.typeLabel}
                      </h2>
                      <p className="text-xs font-medium text-petrol-muted">
                        {m.concept}
                      </p>
                      <p className="text-[11px] font-medium text-petrol-soft">
                        {formatDateTime(m.createdAt)} · Ref:{' '}
                        <strong className="font-bold text-petrol">
                          {m.reference}
                        </strong>
                      </p>
                    </div>
                  </div>

                  {/* Derecha: Importe, Estado y Saldo resultante */}
                  <div className="shrink-0 text-right space-y-1">
                    <span
                      className={`block text-base font-extrabold tabular-nums ${meta.amountColor}`}
                    >
                      {meta.signPrefix}
                      {m.amount}
                    </span>
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${meta.badgeClass}`}
                    >
                      {meta.statusLabel}
                    </span>
                    <span className="block text-[10px] font-bold text-petrol-soft tabular-nums">
                      Disp: {m.balanceAfter} · Res: {m.reservedAfter}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

/**
 * Perfil del jugador:
 * - Una sola superficie limpia sin tarjetas anidadas.
 * - Nombre y estado de cuenta arriba.
 * - ID público en una fila compacta con botón «Copiar ID».
 * - Disponible y Reservado para retiro juntos en la misma vista sin hacer scroll.
 */
export const PlayerProfileTab: React.FC = () => {
  const { user, logout } = useAuth();
  const { openSendCoinsModal, openNotificationsModal, openCoinsModal } = useOutletContext<OutletContextType>();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  if (!user) return null;

  const handleLogout = async () => {
    setIsLoggingOut(true);
    await logout();
    toast.success('Has cerrado sesión correctamente.');
    navigate('/', { replace: true });
  };

  const supportUrl = buildWhatsAppUrl(
    buildGeneralSupportWhatsAppMessage(user.publicId),
  );

  return (
    <section
      aria-label="Perfil del jugador"
      className="rounded-2xl border border-ivory-border bg-white p-5 shadow-card divide-y divide-ivory-border"
    >
      {/* 1. Nombre y estado de cuenta arriba */}
      <div className="flex items-start justify-between gap-3 pb-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
            Cuenta de {user.role.toLowerCase()}
          </span>
          <h1 className="text-xl font-extrabold text-petrol">
            {user.displayName}
          </h1>
          <p className="text-xs font-medium text-petrol-muted break-all">
            {user.email}
          </p>
        </div>
        <span className="inline-flex items-center rounded-full border border-mint-border bg-mint px-3 py-1 text-xs font-extrabold text-forest">
          {user.status}
        </span>
      </div>

      {/* 2. ID público como fila compacta con botón «Copiar ID» */}
      <div className="flex items-center justify-between gap-3 py-3.5">
        <div>
          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
            Tu ID público de jugador
          </span>
          <span className="text-xl font-extrabold text-forest tabular-nums">
            {user.publicId}
          </span>
        </div>
        <CopyPlayerIdButton publicId={user.publicId} size="sm" label="Copiar ID" />
      </div>

      {/* 3. Disponible y Reservado para retiro juntos */}
      <div className="grid grid-cols-2 gap-3 py-4">
        <div className="rounded-xl bg-mint/70 px-3.5 py-2.5">
          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
            Disponible
          </span>
          <span
            data-testid="profile-available-balance"
            className="mt-0.5 block text-xl font-extrabold text-petrol tabular-nums"
          >
            {user.balance} monedas
          </span>
        </div>
        <div className="rounded-xl bg-ivory px-3.5 py-2.5">
          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
            Reservado para retiro
          </span>
          <span
            data-testid="profile-reserved-balance"
            className="mt-0.5 block text-xl font-extrabold text-petrol tabular-nums"
          >
            {user.reservedBalance ?? 0} monedas
          </span>
        </div>
      </div>

      {/* 4. Acciones rápidas de billetera y notificaciones */}
      <div className="py-4 space-y-2.5">
        <span className="block text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
          Operaciones rápidas
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={openSendCoinsModal}
            className="justify-start border-gold-edge/60 bg-gold-light/60 hover:bg-gold-light text-petrol font-bold"
          >
            <Send className="h-4 w-4 mr-2 text-gold-dark" />
            <span>Enviar monedas a otro jugador</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={openNotificationsModal}
            className="justify-start border-mint-border bg-mint/50 hover:bg-mint text-forest font-bold"
          >
            <Bell className="h-4 w-4 mr-2 text-forest" />
            <span>Ver mis notificaciones</span>
          </Button>
        </div>
      </div>

      {/* 5. Metadatos compactos y acciones */}
      <div className="pt-4 space-y-3">
        <div className="flex items-center justify-between text-xs font-medium text-petrol-muted">
          <span>Miembro desde</span>
          <strong className="font-bold text-petrol">
            {formatShortDate(user.createdAt)}
          </strong>
        </div>

        <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
          <Button asChild variant="outline" size="default">
            <a href={supportUrl} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Soporte por WhatsApp</span>
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
          </Button>

          <Button
            type="button"
            variant="danger"
            size="default"
            disabled={isLoggingOut}
            onClick={handleLogout}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{isLoggingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}</span>
          </Button>
        </div>
      </div>
    </section>
  );
};
