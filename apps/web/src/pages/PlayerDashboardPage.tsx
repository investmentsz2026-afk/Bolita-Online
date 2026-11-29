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
  Calendar,
  CheckCircle2,
  CircleDot,
  Clock,
  Coins,
  ExternalLink,
  Gamepad2,
  Headphones,
  History,
  Home,
  Lock,
  LogOut,
  MessageCircle,
  RefreshCw,
  Send,
  Shield,
  Sliders,
  Sparkles,
  Ticket,
  Trophy,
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
      } catch { }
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
    <div className="min-h-dvh text-slate-100 flex flex-col pb-24 md:pb-8">
      {/* Encabezado de lujo con logo, píldora de monedas dorada, campana y actualizar */}
      <header className="sticky top-0 z-30 border-b border-amber-300/35 bg-[#071B46]/80 backdrop-blur-xl shadow-[0_4px_24px_rgba(0,0,0,0.55)]">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3 sm:px-4 py-2.5">
          <Link
            to="/panel"
            className="flex min-w-0 items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <BrandLogo variant="symbol" size="md" />
            <div className="min-w-0">
              <span className="block truncate text-sm font-black leading-tight text-white">
                Bolita <span className="text-amber-400">Online</span>
              </span>
              <span className="block truncate text-[11px] font-extrabold text-emerald-400 tabular-nums">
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
                    `inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-sm font-extrabold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${isActive
                      ? 'bg-gradient-to-b from-amber-400/20 to-amber-500/10 text-amber-300 border border-amber-400/50 shadow-[0_0_16px_rgba(251,191,36,0.2)]'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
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
            {/* Píldora dorada de monedas */}
            <button
              id="header-coins-badge"
              type="button"
              onClick={() => {
                setModalAction('RECARGAR');
                setModalOpen(true);
              }}
              title="Tu saldo disponible · Toca para recargar o retirar monedas"
              className={`flex min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-black transition-all cursor-pointer active:scale-95 ${isCoinsBouncing
                ? 'scale-125 border-amber-300 bg-amber-400 ring-4 ring-amber-400/50 text-[#050C1B] animate-bounce'
                : 'border-amber-400/60 bg-gradient-to-r from-[#0E1E3A] to-[#0A162D] text-white shadow-[0_0_16px_rgba(251,191,36,0.22)] hover:border-amber-300'
                }`}
            >
              <Coins
                className={`h-4 w-4 shrink-0 transition-transform ${isCoinsBouncing ? 'text-[#050C1B] scale-125' : 'text-amber-400'
                  }`}
                aria-hidden="true"
              />
              <span className="tabular-nums font-black text-white text-sm">
                {user.balance}
              </span>
              <span className="hidden sm:inline text-[11px] font-bold text-slate-300">
                monedas
              </span>
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-[11px] text-[#031A14] font-black leading-none ml-0.5 shadow-[0_0_8px_rgba(16,185,129,0.6)]">
                +
              </span>
            </button>

            {/* Botón moderno de campana de notificaciones */}
            <button
              id="header-notifications-btn"
              type="button"
              onClick={() => setNotificationsModalOpen(true)}
              title={`Notificaciones · ${unreadNotificationsCount} sin leer`}
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-500/35 bg-[#0A162D] text-slate-200 hover:border-amber-400/60 hover:text-amber-300 transition-all cursor-pointer shadow-xs active:scale-95"
              aria-label={`Notificaciones (${unreadNotificationsCount} no leídas)`}
            >
              <Bell className="h-4.5 w-4.5" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white shadow-[0_0_10px_rgba(244,63,94,0.7)] animate-pulse">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                refreshSession();
                loadNotifications();
              }}
              disabled={isRefreshing}
              aria-label="Actualizar saldo y movimientos"
              title="Actualizar"
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-slate-500/35 bg-[#0A162D] px-2.5 text-xs font-extrabold text-slate-200 hover:border-amber-400/60 hover:text-amber-300 transition-all active:scale-95 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 text-amber-400 ${isRefreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span className="hidden sm:inline">Actualizar</span>
            </button>

            {(user.role === 'ADMINISTRADOR' || user.role === 'MODERADOR') && (
              <Button asChild variant="gold" size="sm" className="min-h-[36px] px-2.5 py-1">
                <Link to="/admin">
                  <Shield className="h-3.5 w-3.5" />
                  <span>Caja</span>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Contenido de cada pestaña */}
      <main className="mx-auto w-full max-w-4xl flex-1 px-3 sm:px-4 py-4">
        <Outlet
          context={{
            openCoinsModal,
            openSendCoinsModal: () => setSendCoinsModalOpen(true),
            openNotificationsModal: () => setNotificationsModalOpen(true),
          }}
        />
      </main>

      {/* Navegación inferior fija en móvil con estética zafiro luminosa */}
      <nav
        aria-label="Navegación inferior del jugador"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-amber-300/40 bg-[#071B46]/85 pb-safe backdrop-blur-xl shadow-[0_-8px_30px_rgba(0,0,0,0.65)] md:hidden"
      >
        <div className="mx-auto grid max-w-md grid-cols-4 gap-1 px-2 pt-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${isActive
                    ? 'border border-amber-400/60 bg-gradient-to-b from-amber-400/20 to-amber-500/10 text-amber-300 shadow-[0_0_16px_rgba(251,191,36,0.25)]'
                    : 'text-slate-400 hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`h-5 w-5 shrink-0 ${isActive ? 'text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.6)]' : ''}`}
                      aria-hidden="true"
                    />
                    <span className="truncate">{item.label}</span>
                  </>
                )}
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
  cardBorderClass: string;
  IconComp: React.FC<{ className?: string }>;
} {
  if (m.type === 'TRANSFERENCIA_ENVIADA') {
    return {
      typeLabel: 'Envío de monedas',
      statusLabel: 'Enviado',
      signPrefix: '-',
      amountColor: 'text-amber-300',
      badgeClass: 'border-amber-400/50 bg-gradient-to-b from-amber-300 to-amber-500 text-[#050C1B]',
      iconBgClass: 'bg-gradient-to-br from-amber-300 to-amber-500 text-[#050C1B] border-amber-200/80 shadow-[0_0_12px_rgba(251,191,36,0.35)]',
      cardBorderClass: 'border-amber-400/45 shadow-[0_0_18px_rgba(251,191,36,0.12)]',
      IconComp: Send,
    };
  }
  if (m.type === 'TRANSFERENCIA_RECIBIDA') {
    return {
      typeLabel: 'Monedas recibidas',
      statusLabel: 'Acreditado',
      signPrefix: '+',
      amountColor: 'text-emerald-400',
      badgeClass: 'border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-[#031A14]',
      iconBgClass: 'bg-gradient-to-br from-emerald-400 to-emerald-600 text-[#031A14] border-emerald-200/80 shadow-[0_0_12px_rgba(16,185,129,0.38)]',
      cardBorderClass: 'border-emerald-400/50 shadow-[0_0_18px_rgba(16,185,129,0.14)]',
      IconComp: Coins,
    };
  }
  if (m.type === 'RECARGA') {
    return {
      typeLabel: 'Recarga acreditada',
      statusLabel: 'Confirmada',
      signPrefix: '+',
      amountColor: 'text-emerald-400',
      badgeClass: 'border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-[#031A14]',
      iconBgClass: 'bg-gradient-to-br from-emerald-400 to-emerald-600 text-[#031A14] border-emerald-200/80 shadow-[0_0_12px_rgba(16,185,129,0.38)]',
      cardBorderClass: 'border-emerald-400/50 shadow-[0_0_18px_rgba(16,185,129,0.14)]',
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
      amountColor: 'text-amber-300',
      badgeClass: 'border-amber-400/50 bg-gradient-to-b from-amber-300 to-amber-500 text-[#050C1B]',
      iconBgClass: 'bg-gradient-to-br from-amber-300 to-amber-500 text-[#050C1B] border-amber-200/80 shadow-[0_0_12px_rgba(251,191,36,0.35)]',
      cardBorderClass: 'border-amber-400/45 shadow-[0_0_18px_rgba(251,191,36,0.12)]',
      IconComp: Clock,
    };
  }
  if (m.type === 'RETIRO_PAGO') {
    return {
      typeLabel: 'Retiro pagado',
      statusLabel: 'Pagado',
      signPrefix: '',
      amountColor: 'text-emerald-300',
      badgeClass: 'border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-[#031A14]',
      iconBgClass: 'bg-gradient-to-br from-emerald-400 to-emerald-600 text-[#031A14] border-emerald-200/80 shadow-[0_0_12px_rgba(16,185,129,0.38)]',
      cardBorderClass: 'border-emerald-400/50 shadow-[0_0_18px_rgba(16,185,129,0.14)]',
      IconComp: CheckCircle2,
    };
  }
  if (m.type === 'RETIRO_CANCELACION') {
    return {
      typeLabel: 'Retiro cancelado (devuelto)',
      statusLabel: 'Devuelto al disponible',
      signPrefix: '+',
      amountColor: 'text-emerald-400',
      badgeClass: 'border-slate-400/40 bg-slate-700/80 text-slate-100',
      iconBgClass: 'bg-slate-800 text-slate-200 border-slate-500/50',
      cardBorderClass: 'border-slate-500/35',
      IconComp: Ban,
    };
  }
  if (m.type === 'CORRECCION_SUMA') {
    return {
      typeLabel: 'Ajuste a favor',
      statusLabel: 'Confirmado',
      signPrefix: '+',
      amountColor: 'text-emerald-400',
      badgeClass: 'border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-[#031A14]',
      iconBgClass: 'bg-gradient-to-br from-emerald-400 to-emerald-600 text-[#031A14] border-emerald-200/80',
      cardBorderClass: 'border-emerald-400/50',
      IconComp: Sliders,
    };
  }
  if (m.type === 'APUESTA') {
    return {
      typeLabel: 'Jugada en mesa',
      statusLabel: 'Confirmada',
      signPrefix: '-',
      amountColor: 'text-amber-300',
      badgeClass: 'border-amber-300/60 bg-gradient-to-b from-amber-300 to-amber-500 text-[#050C1B]',
      iconBgClass: 'bg-gradient-to-br from-amber-300 to-amber-500 text-[#050C1B] border-amber-200/80 shadow-[0_0_14px_rgba(251,191,36,0.4)]',
      cardBorderClass: 'border-amber-400/50 shadow-[0_0_20px_rgba(251,191,36,0.14)]',
      IconComp: Ticket,
    };
  }
  if (m.type === 'PREMIO') {
    return {
      typeLabel: 'Premio de ronda acreditado',
      statusLabel: 'Acreditado',
      signPrefix: '+',
      amountColor: 'text-emerald-400',
      badgeClass: 'border-emerald-300/60 bg-gradient-to-b from-emerald-400 to-emerald-600 text-[#031A14]',
      iconBgClass: 'bg-gradient-to-br from-emerald-400 to-emerald-600 text-white border-emerald-200/80 shadow-[0_0_16px_rgba(16,185,129,0.45)]',
      cardBorderClass: 'border-emerald-400/60 shadow-[0_0_22px_rgba(16,185,129,0.2)]',
      IconComp: Trophy,
    };
  }
  return {
    typeLabel: 'Ajuste de descuento',
    statusLabel: 'Confirmado',
    signPrefix: '-',
    amountColor: 'text-rose-400',
    badgeClass: 'border-rose-400/50 bg-rose-500/20 text-rose-200',
    iconBgClass: 'bg-rose-500/20 text-rose-300 border-rose-400/40',
    cardBorderClass: 'border-rose-400/40',
    IconComp: Sliders,
  };
}

export const PlayerHomeTab: React.FC = () => {
  const { user, movements, tableStatusLabel, activeRound } = useAuth();
  const { openCoinsModal, openSendCoinsModal, openNotificationsModal } =
    useOutletContext<OutletContextType>();

  if (!user) return null;

  const recentMovements = movements.slice(0, 4);
  const supportUrl = buildWhatsAppUrl(
    buildGeneralSupportWhatsAppMessage(user.publicId),
  );

  return (
    <div className="space-y-4">
      {/* 1. Tarjeta principal de saldo estilo Casino Zafiro-Esmeralda Vivo */}
      <section
        aria-label="Tu saldo y acciones principales"
        className="casino-card-emerald relative overflow-hidden p-5 space-y-4"
      >
        {/* Brillo sutil de esquina CSS puro */}
        <div
          className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-amber-400/10 blur-2xl"
          aria-hidden="true"
        />

        {/* Cabecera compacta con nombre e ID copiable */}
        <div className="relative flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
          <div>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-300">
              Hola, <strong className="text-white">{user.displayName}</strong>
            </span>
            <div className="mt-0.5 flex items-center gap-2">
              <span className="text-xs font-bold text-slate-400">ID:</span>
              <span
                data-testid="player-public-id"
                className="font-black text-sm text-amber-400 tabular-nums tracking-wide"
              >
                {user.publicId}
              </span>
            </div>
          </div>
          <CopyPlayerIdButton publicId={user.publicId} size="sm" label="Copiar ID" />
        </div>

        {/* Saldo disponible y reservado para retiro */}
        <div className="relative grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
          <div>
            <span className="block text-xs font-extrabold uppercase tracking-wider text-slate-300">
              Tu saldo disponible
            </span>
            <div className="mt-1 flex items-center gap-2.5">
              <span
                data-testid="player-balance"
                className="tabular-nums text-4xl font-black tracking-tight text-white sm:text-5xl drop-shadow-[0_2px_10px_rgba(255,255,255,0.15)]"
              >
                {user.balance}
              </span>
              <span className="inline-flex items-center gap-1 text-sm font-extrabold text-amber-400">
                <Coins className="h-5 w-5 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]" />
                monedas
              </span>
            </div>
          </div>

          <div className="sm:justify-self-end">
            <div className="inline-flex items-center gap-2 rounded-xl border border-amber-400/30 bg-[#050C1B]/70 px-3 py-2 text-xs">
              <Clock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span className="font-bold text-slate-300">Reservado:</span>
              <span
                data-testid="player-reserved-balance"
                className="tabular-nums font-black text-white"
              >
                {user.reservedBalance ?? 0}
              </span>
              <span className="font-semibold text-slate-400">monedas</span>
            </div>
          </div>
        </div>

        {/* Tres acciones principales visibles: Recargar, Enviar y Retirar */}
        <div className="relative grid grid-cols-3 gap-2 pt-1">
          <Button
            type="button"
            variant="default"
            size="default"
            onClick={() => openCoinsModal('RECARGAR')}
            data-testid="btn-open-recharge"
            className="px-2 text-xs sm:text-sm"
          >
            <ArrowDownLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Recargar</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={openSendCoinsModal}
            data-testid="btn-open-send-coins"
            className="px-2 text-xs sm:text-sm border-amber-400/50 text-amber-300 hover:text-amber-200"
          >
            <Send className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <span>Enviar</span>
          </Button>

          <Button
            type="button"
            variant="gold"
            size="default"
            onClick={() => openCoinsModal('RETIRAR')}
            data-testid="btn-open-withdraw"
            className="px-2 text-xs sm:text-sm"
          >
            <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Retirar</span>
          </Button>
        </div>
      </section>

      {/* 2. Accesos rápidos modernos estilo imagen 3 */}
      <div className="grid grid-cols-4 gap-2">
        <Link
          to="/panel/mesa"
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-amber-400/70 bg-gradient-to-b from-amber-400/25 via-[#112A58] to-[#081530] p-3 text-center shadow-[0_0_18px_rgba(251,191,36,0.24)] transition-all hover:border-amber-300 active:scale-95"
        >
          <Gamepad2 className="h-5 w-5 text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)] group-hover:scale-110 transition-transform" />
          <span className="text-[11px] font-black text-white">Jugar</span>
        </Link>

        <button
          type="button"
          onClick={openNotificationsModal}
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-emerald-400/45 bg-gradient-to-b from-[#13325C] to-[#081633] p-3 text-center shadow-[0_0_14px_rgba(16,185,129,0.16)] transition-all hover:border-emerald-300 active:scale-95"
        >
          <Bell className="h-5 w-5 text-emerald-400 drop-shadow-[0_0_8px_rgba(16,185,129,0.5)] group-hover:scale-110 transition-transform" />
          <span className="text-[11px] font-black text-slate-100">Avisos</span>
        </button>

        <Link
          to="/panel/movimientos"
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-sky-400/40 bg-gradient-to-b from-[#13325C] to-[#081633] p-3 text-center shadow-[0_0_14px_rgba(56,189,248,0.14)] transition-all hover:border-amber-400/60 active:scale-95"
        >
          <History className="h-5 w-5 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.45)] group-hover:scale-110 transition-transform" />
          <span className="text-[11px] font-black text-slate-100">Historial</span>
        </Link>

        <a
          href={supportUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-sky-400/40 bg-gradient-to-b from-[#13325C] to-[#081633] p-3 text-center shadow-[0_0_14px_rgba(56,189,248,0.14)] transition-all hover:border-emerald-400/60 active:scale-95"
        >
          <Headphones className="h-5 w-5 text-sky-300 drop-shadow-[0_0_8px_rgba(56,189,248,0.5)] group-hover:scale-110 transition-transform" />
          <span className="text-[11px] font-black text-slate-100">Soporte</span>
        </a>
      </div>

      {/* 3. Tarjeta de Mesa Compartida con esfera 3D gigante + mini-esferas flotantes */}
      <section
        aria-label="Estado actual de la mesa y acceso para apostar"
        className="casino-card-gold relative overflow-hidden p-4 sm:p-5"
      >
        <div
          className="pointer-events-none absolute -left-8 top-1/2 h-40 w-40 -translate-y-1/2 rounded-full bg-amber-400/20 blur-2xl"
          aria-hidden="true"
        />
        <div className="relative flex items-center gap-4">
          {/* Esfera 3D principal + mini esferas decorativas CSS puro */}
          <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
            <div
              className="absolute inset-0 rounded-full bg-amber-400/35 blur-xl animate-pulse-glow"
              aria-hidden="true"
            />
            <span
              className="sphere-3d-mini absolute -left-1 top-1 h-4 w-4 rounded-full animate-float-3d"
              aria-hidden="true"
            />
            <span
              className="sphere-3d-mini absolute bottom-1 right-0 h-5 w-5 rounded-full animate-float-3d"
              style={{ animationDelay: '1.2s' }}
              aria-hidden="true"
            />
            <div className="sphere-3d-gold flex h-20 w-20 items-center justify-center rounded-full border-2 border-yellow-100/90">
              <span className="text-xl font-black text-[#1A0D02] tabular-nums drop-shadow-[0_1px_0_rgba(255,255,255,0.7)]">
                1-100
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/50 bg-amber-400/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-300">
                <Sparkles className="h-3 w-3" />
                Mesa compartida · 1 al 100
              </span>
            </div>
            <h2 className="text-base font-black text-white leading-tight">
              {tableStatusLabel}
            </h2>
            <p className="text-xs font-semibold text-slate-300 leading-relaxed">
              {activeRound
                ? `Pago total ${activeRound.payoutMultiplier} por 1 · Elige tu número y recibe tu ticket verificable.`
                : 'Cada hora se revela un ganador para toda la mesa.'}
            </p>
          </div>
        </div>

        <div className="mt-4">
          <Button
            asChild
            variant="gold"
            size="full"
            data-testid="btn-enter-table-from-home"
          >
            <Link to="/panel/mesa">
              <CircleDot className="h-4 w-4" aria-hidden="true" />
              <span>Entrar a la Mesa (1 al 100)</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </section>

      {/* 4. Últimos movimientos */}
      <section
        aria-label="Últimos movimientos"
        className="casino-card p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-black text-white">
            <History className="h-4 w-4 text-amber-400" />
            <span>Últimos movimientos</span>
          </h2>
          <Link
            to="/panel/movimientos"
            className="inline-flex items-center gap-1 text-xs font-extrabold text-amber-400 hover:text-amber-300"
          >
            <span>Ver todos</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentMovements.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-600/50 bg-[#060E1F] p-4 text-center">
            <p className="text-xs font-extrabold text-slate-200">
              Todavía no tienes movimientos
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-slate-400">
              Tus recargas, jugadas y premios aparecerán aquí.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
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
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border ${meta.iconBgClass}`}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold text-white">
                        {meta.typeLabel}
                      </p>
                      <p className="truncate text-[11px] font-medium text-slate-400">
                        {formatDateTime(m.createdAt)} · Ref: {m.reference}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <span
                      className={`block text-sm font-black tabular-nums ${meta.amountColor}`}
                    >
                      {meta.signPrefix}
                      {m.amount}
                    </span>
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-black ${meta.badgeClass}`}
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

      {/* 5. Banner motivacional inferior */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-400/45 bg-gradient-to-r from-[#132645]/95 via-[#0E2038]/95 to-[#0B2A2B]/95 p-3.5 shadow-[0_0_20px_rgba(251,191,36,0.14)]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-300/60 bg-gradient-to-b from-amber-300 to-amber-500 text-[#050C1B] shadow-[0_0_14px_rgba(251,191,36,0.45)]">
            <Trophy className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-black text-amber-300 truncate">¡Buena suerte!</p>
            <p className="text-[11px] font-semibold text-slate-300 truncate">
              Tu próxima jugada puede ser la ganadora.
            </p>
          </div>
        </div>
        <Button asChild variant="gold" size="sm" className="shrink-0 rounded-full px-3.5">
          <Link to="/panel/mesa">
            <span>Jugar ahora</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>
    </div>
  );
};

export const PlayerMovementsTab: React.FC = () => {
  const { user, movements, isRefreshing, refreshSession } = useAuth();
  const { openCoinsModal } = useOutletContext<OutletContextType>();

  if (!user) return null;

  return (
    <div className="space-y-4">
      {/* Cabecera de Movimientos estilo imagen 2 */}
      <section className="casino-card-emerald p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-black text-white">Movimientos</h1>
            <p className="text-xs font-semibold text-slate-300">
              Historial de tu cuenta{' '}
              <strong className="font-black text-emerald-400 tabular-nums">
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
            className="border-emerald-400/40"
          >
            <RefreshCw
              className={`h-4 w-4 text-amber-400 ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Actualizar</span>
          </Button>
        </div>
      </section>

      {movements.length === 0 ? (
        <div className="casino-card flex flex-col items-center justify-center px-4 py-10 text-center">
          <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/15 text-emerald-400">
            <History className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-black text-white">
            Todavía no tienes movimientos
          </h2>
          <p className="mt-1 max-w-xs text-xs font-medium leading-relaxed text-slate-400">
            Cuando realices una recarga, jugada, transferencia o retiro, verás todo el detalle aquí.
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
              variant="gold"
              size="sm"
              onClick={() => openCoinsModal('RETIRAR')}
            >
              <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              <span>Retirar</span>
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {movements.map((m) => {
            const meta = getMovementVisualMeta(m);
            const Icon = meta.IconComp;
            return (
              <article
                key={m.id}
                data-testid={`player-movement-${m.id}`}
                className={`rounded-2xl border bg-gradient-to-br from-[#112D5E]/92 via-[#0A1D42]/95 to-[#06122B]/98 p-4 backdrop-blur-md transition-transform duration-150 hover:scale-[1.01] flex items-start justify-between gap-3 ${meta.cardBorderClass}`}
              >
                {/* Izquierda: Icono, Concepto, Fecha y Referencia */}
                <div className="flex min-w-0 items-start gap-3">
                  <span
                    className={`mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${meta.iconBgClass}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <h2 className="text-sm font-black text-white">
                      {meta.typeLabel}
                    </h2>
                    <p className="text-xs font-semibold text-slate-300">
                      {m.concept}
                    </p>
                    <p className="text-[11px] font-medium text-slate-400">
                      {formatDateTime(m.createdAt)} · Ref:{' '}
                      <strong className="font-bold text-slate-200">
                        {m.reference}
                      </strong>
                    </p>
                  </div>
                </div>

                {/* Derecha: Importe, Estado y Saldo resultante */}
                <div className="shrink-0 text-right space-y-1.5">
                  <span
                    className={`block text-lg font-black tabular-nums ${meta.amountColor}`}
                  >
                    {meta.signPrefix}
                    {m.amount}
                  </span>
                  <span
                    className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-black ${meta.badgeClass}`}
                  >
                    {meta.statusLabel}
                  </span>
                  <span className="block text-[10px] font-bold text-slate-400 tabular-nums">
                    Disp: {m.balanceAfter} · Res: {m.reservedAfter}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

/**
 * Perfil del jugador con estética nocturna dorada (Imagen 1):
 * Conserva todas las funciones (Copiar ID, Disponible, Reservado, Operaciones rápidas,
 * Soporte por WhatsApp y Cerrar sesión).
 */
export const PlayerProfileTab: React.FC = () => {
  const { user, logout } = useAuth();
  const { openSendCoinsModal, openNotificationsModal } =
    useOutletContext<OutletContextType>();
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
      className="casino-card-gold p-5 space-y-4"
    >
      {/* 1. Nombre y estado de cuenta arriba con barra decorativa de la Imagen 1 */}
      <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
            Cuenta de {user.role.toLowerCase()}
          </span>
          <h1 className="text-2xl font-black text-white mt-0.5">
            {user.displayName}
          </h1>
          {/* Cuadritos luminosos decorativos estilo Imagen 1 */}
          <div className="mt-2 flex items-center gap-1.5" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6, 7].map((dot) => (
              <span
                key={dot}
                className={`h-2 w-2 rounded-[2px] ${
                  dot < 3
                    ? 'bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.8)]'
                    : 'bg-sky-400/40'
                }`}
              />
            ))}
          </div>
          <p className="mt-1.5 text-xs font-medium text-slate-400 break-all">
            {user.email}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/80 bg-emerald-500/20 px-3 py-1 text-xs font-black text-emerald-300 shadow-[0_0_14px_rgba(16,185,129,0.3)]">
          <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
          {user.status}
        </span>
      </div>

      {/* 2. ID público en dorado brillante con botón Copiar ID */}
      <div className="flex items-center justify-between gap-3 py-1">
        <div>
          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
            Tu ID público de jugador
          </span>
          <span className="text-2xl font-black text-amber-400 tabular-nums tracking-wide drop-shadow-[0_0_10px_rgba(251,191,36,0.28)]">
            {user.publicId}
          </span>
        </div>
        <CopyPlayerIdButton publicId={user.publicId} size="sm" label="Copiar ID" />
      </div>

      {/* 3. Disponible y Reservado para retiro en tarjetas azul zafiro vivo luminosas */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-2xl border border-sky-300/45 bg-gradient-to-br from-[#133A82]/85 to-[#092052]/90 p-3.5 shadow-[inset_0_1px_1px_rgba(186,230,253,0.35),0_0_18px_rgba(37,99,235,0.25)]">
          <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-sky-100">
            <Coins className="h-4 w-4 text-amber-300" />
            Disponible
          </span>
          <span
            data-testid="profile-available-balance"
            className="mt-1 block text-2xl font-black text-amber-300 tabular-nums drop-shadow-[0_0_10px_rgba(251,191,36,0.35)]"
          >
            {user.balance}
          </span>
          <span className="text-xs font-extrabold text-white">monedas</span>
        </div>

        <div className="rounded-2xl border border-sky-300/45 bg-gradient-to-br from-[#133A82]/85 to-[#092052]/90 p-3.5 shadow-[inset_0_1px_1px_rgba(186,230,253,0.35),0_0_18px_rgba(37,99,235,0.25)]">
          <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-sky-100">
            <Lock className="h-4 w-4 text-amber-300" />
            Reservado retiro
          </span>
          <span
            data-testid="profile-reserved-balance"
            className="mt-1 block text-2xl font-black text-white tabular-nums"
          >
            {user.reservedBalance ?? 0}
          </span>
          <span className="text-xs font-extrabold text-sky-100">monedas</span>
        </div>
      </div>

      {/* 4. Operaciones rápidas de billetera y notificaciones */}
      <div className="space-y-2 border-t border-white/10 pt-3.5">
        <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-400">
          Operaciones rápidas
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={openSendCoinsModal}
            className="justify-start border-amber-400/45 text-amber-300 hover:text-amber-200"
          >
            <Send className="h-4 w-4 mr-1 text-amber-400" />
            <span>Enviar monedas a otro jugador</span>
          </Button>

          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={openNotificationsModal}
            className="justify-start border-emerald-400/45 text-emerald-300 hover:text-emerald-200"
          >
            <Bell className="h-4 w-4 mr-1 text-emerald-400" />
            <span>Ver mis notificaciones</span>
          </Button>
        </div>
      </div>

      {/* 5. Metadatos compactos y acciones */}
      <div className="border-t border-white/10 pt-3.5 space-y-3">
        <div className="flex items-center justify-between text-xs font-medium text-slate-300">
          <span>Miembro desde</span>
          <strong className="inline-flex items-center gap-1.5 font-extrabold text-white">
            <Calendar className="h-3.5 w-3.5 text-amber-400" />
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
