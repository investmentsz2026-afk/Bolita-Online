import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  Gamepad2,
  Gift,
  Headphones,
  History,
  Home,
  Lock,
  LogOut,
  MessageCircle,
  Play,
  RefreshCw,
  Send,
  Share2,
  Shield,
  Sliders,
  Sparkles,
  Ticket,
  Trophy,
  User as UserIcon,
  Users,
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
import {
  buildReferralShareMessage,
  buildReferralShareUrl,
} from '../lib/referral';
import { AnimatedBackdrop } from '../components/AnimatedBackdrop';
import { BrandLogo } from '../components/BrandLogo';
import { CopyPlayerIdButton } from '../components/CopyPlayerIdButton';
import { GoldenBolitaOrb } from '../components/GoldenBolitaOrb';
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
import { Pagination } from '../components/ui/Pagination';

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

  // Número seleccionado compartido entre Inicio y Mesa (persistido en localStorage)
  const [selectedNumber, setSelectedNumberState] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('bolita_selected_number'));
      if (Number.isInteger(saved) && saved >= 1 && saved <= 100) return saved;
    } catch {
      // Ignorar si localStorage no está disponible
    }
    return 50;
  });

  const setSelectedNumber = useCallback((num: number) => {
    if (!Number.isInteger(num) || num < 1 || num > 100) return;
    setSelectedNumberState(num);
    try {
      localStorage.setItem('bolita_selected_number', String(num));
    } catch {
      // Ignorar errores de almacenamiento
    }
  }, []);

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
    const notifInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadNotifications();
      }
    }, 40_000);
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

  // Polling suave exclusivo cuando la pantalla está activa (ahorra batería e internet móvil)
  useEffect(() => {
    const pollInterval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadTableStatus();
      }
    }, 15_000);

    const handleFocus = () => {
      if (document.visibilityState === 'visible') {
        loadTableStatus();
        loadMyTickets();
      }
    };
    window.addEventListener('focus', handleFocus);
    window.addEventListener('online', handleFocus);
    document.addEventListener('visibilitychange', handleFocus);
    return () => {
      clearInterval(pollInterval);
      window.removeEventListener('focus', handleFocus);
      window.removeEventListener('online', handleFocus);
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
    <div className="relative min-h-dvh text-slate-100 flex flex-col pb-28 md:pb-10">
      {/* Fondo animado montado una sola vez en el layout del jugador */}
      <AnimatedBackdrop />

      {/* Encabezado de lujo con logo, píldora de monedas dorada, campana y actualizar */}
      <header className="sticky top-0 z-30 border-b border-[#FFC83D]/35 bg-[#04112B]/90 backdrop-blur-xl shadow-[0_4px_24px_rgba(0,0,0,0.58)]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 sm:px-4 py-2.5">
          <Link
            to="/panel"
            className="flex shrink-0 items-center gap-2 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC83D]"
          >
            <BrandLogo variant="symbol" size="md" />
            <div className="shrink-0">
              <span className="block whitespace-nowrap text-sm font-black leading-tight text-white">
                Bolita <span className="text-[#FFC83D]">Online</span>
              </span>
              <span className="block whitespace-nowrap text-[11px] font-extrabold text-[#16E69A] tabular-nums">
                {user.publicId}
              </span>
            </div>
          </Link>

          {/* Navegación superior visible en escritorio */}
          <nav
            aria-label="Navegación principal en escritorio"
            className="hidden md:flex items-center gap-1"
          >
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-2 text-xs lg:text-sm font-extrabold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC83D] ${isActive
                      ? 'bg-[#FFC83D]/15 text-[#FFC83D] border border-[#FFC83D]/60 shadow-[0_0_14px_rgba(255,200,61,0.2)]'
                      : 'text-slate-200 hover:bg-white/10 hover:text-white'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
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
              className={`flex min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-black transition-all cursor-pointer active:translate-y-[1px] ${isCoinsBouncing
                ? 'scale-125 border-[#FFC83D] bg-[#FFC83D] ring-4 ring-[#FFC83D]/50 text-[#030B1B] animate-bounce'
                : 'border-[#FFC83D]/65 bg-gradient-to-r from-[#0C2657]/90 to-[#061533]/90 text-white shadow-[0_0_14px_rgba(255,200,61,0.22)] hover:border-[#FFC83D]'
                }`}
            >
              <Coins
                className={`h-4 w-4 shrink-0 transition-transform ${isCoinsBouncing ? 'text-[#030B1B] scale-125' : 'text-[#FFC83D]'
                  }`}
                aria-hidden="true"
              />
              <span className="tabular-nums font-black text-white text-sm">
                {user.balance}
              </span>
              <span className="hidden sm:inline text-[11px] font-bold text-slate-300">
                monedas
              </span>
              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#16E69A] text-[11px] text-[#030B1B] font-black leading-none ml-0.5 shadow-[0_0_8px_rgba(22,230,154,0.55)]">
                +
              </span>
            </button>

            {/* Botón moderno de campana de notificaciones */}
            <button
              id="header-notifications-btn"
              type="button"
              onClick={() => setNotificationsModalOpen(true)}
              title={`Notificaciones · ${unreadNotificationsCount} sin leer`}
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#3B69B0]/45 bg-[#081A3D]/90 text-slate-200 hover:border-[#FFC83D]/65 hover:text-[#FFC83D] transition-all cursor-pointer active:translate-y-[1px]"
              aria-label={`Notificaciones (${unreadNotificationsCount} no leídas)`}
            >
              <Bell className="h-4.5 w-4.5" aria-hidden="true" />
              {unreadNotificationsCount > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-black text-white shadow-[0_0_8px_rgba(244,63,94,0.65)]">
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
              className="flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#3B69B0]/45 bg-[#081A3D]/90 px-2.5 text-xs font-extrabold text-slate-200 hover:border-[#FFC83D]/65 hover:text-[#FFC83D] transition-all active:translate-y-[1px] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 text-[#FFC83D] ${isRefreshing ? 'animate-spin' : ''}`}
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

      {/* Contenido de cada pestaña por encima del AnimatedBackdrop */}
      <main className="relative z-10 mx-auto w-full max-w-4xl flex-1 px-3.5 sm:px-5 py-4 sm:py-5">
        <Outlet
          context={{
            openCoinsModal,
            openSendCoinsModal: () => setSendCoinsModalOpen(true),
            openNotificationsModal: () => setNotificationsModalOpen(true),
            selectedNumber,
            setSelectedNumber,
            myTicketsCount: myTickets.length,
            tableState,
          }}
        />
      </main>

      {/* Navegación inferior fija en móvil siempre por encima de todo */}
      <nav
        aria-label="Navegación inferior del jugador"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#FFC83D]/40 bg-[#04112B]/92 pb-safe backdrop-blur-xl shadow-[0_-8px_28px_rgba(0,0,0,0.72)] md:hidden"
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
                  `flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-[11px] font-extrabold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC83D] ${isActive
                    ? 'border border-[#FFC83D]/70 bg-gradient-to-b from-[#FFC83D]/22 to-[#103C80]/30 text-[#FFC83D] shadow-[0_0_14px_rgba(255,200,61,0.28)]'
                    : 'text-slate-300 hover:text-white'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`h-5 w-5 shrink-0 ${isActive ? 'text-[#FFC83D]' : ''}`}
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

export interface PlayerOutletContextType {
  openCoinsModal: (action: CoinActionType) => void;
  openSendCoinsModal: () => void;
  openNotificationsModal: () => void;
  selectedNumber: number;
  setSelectedNumber: (num: number) => void;
  myTicketsCount: number;
  tableState: PublicTableStatusResponse | null;
}

/**
 * Metadatos visuales de cada movimiento: créditos en esmeralda (#16E69A) y jugadas en dorado (#FFC83D),
 * con signo, icono y estado en texto de alto contraste.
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
      amountColor: 'text-[#FFC83D]',
      badgeClass: 'border-[#FFF5CC]/60 bg-gradient-to-b from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B] border-[#FFF5CC]/80 shadow-[0_0_12px_rgba(255,200,61,0.35)]',
      cardBorderClass: 'border-[#FFC83D]/55 shadow-[0_0_16px_rgba(255,200,61,0.12)]',
      IconComp: Send,
    };
  }
  if (m.type === 'BONO_BIENVENIDA') {
    return {
      typeLabel: 'Bono de bienvenida',
      statusLabel: 'Regalo oficial',
      signPrefix: '+',
      amountColor: 'text-[#FFC83D]',
      badgeClass: 'border-[#FFF5CC]/70 bg-gradient-to-b from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B] border-[#FFF5CC]/80 shadow-[0_0_12px_rgba(255,200,61,0.38)]',
      cardBorderClass: 'border-[#FFC83D]/60 shadow-[0_0_18px_rgba(255,200,61,0.16)]',
      IconComp: Gift,
    };
  }
  if (m.type === 'BONO_REFERIDO') {
    return {
      typeLabel: 'Bono por invitación',
      statusLabel: 'Acreditado',
      signPrefix: '+',
      amountColor: 'text-[#16E69A]',
      badgeClass: 'border-[#A7F3D0]/70 bg-gradient-to-b from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B] border-[#A7F3D0]/80 shadow-[0_0_12px_rgba(22,230,154,0.38)]',
      cardBorderClass: 'border-[#16E69A]/60 shadow-[0_0_18px_rgba(22,230,154,0.16)]',
      IconComp: Gift,
    };
  }
  if (m.type === 'TRANSFERENCIA_RECIBIDA') {
    return {
      typeLabel: 'Monedas recibidas',
      statusLabel: 'Acreditado',
      signPrefix: '+',
      amountColor: 'text-[#16E69A]',
      badgeClass: 'border-[#A7F3D0]/70 bg-gradient-to-b from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B] border-[#A7F3D0]/80 shadow-[0_0_12px_rgba(22,230,154,0.35)]',
      cardBorderClass: 'border-[#16E69A]/55 shadow-[0_0_16px_rgba(22,230,154,0.14)]',
      IconComp: Coins,
    };
  }
  if (m.type === 'RECARGA') {
    return {
      typeLabel: 'Recarga acreditada',
      statusLabel: 'Confirmada',
      signPrefix: '+',
      amountColor: 'text-[#16E69A]',
      badgeClass: 'border-[#A7F3D0]/70 bg-gradient-to-b from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B] border-[#A7F3D0]/80 shadow-[0_0_12px_rgba(22,230,154,0.35)]',
      cardBorderClass: 'border-[#16E69A]/55 shadow-[0_0_16px_rgba(22,230,154,0.14)]',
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
      amountColor: 'text-[#FFC83D]',
      badgeClass: 'border-[#FFF5CC]/60 bg-gradient-to-b from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B] border-[#FFF5CC]/80 shadow-[0_0_12px_rgba(255,200,61,0.35)]',
      cardBorderClass: 'border-[#FFC83D]/50 shadow-[0_0_16px_rgba(255,200,61,0.12)]',
      IconComp: Clock,
    };
  }
  if (m.type === 'RETIRO_PAGO') {
    return {
      typeLabel: 'Retiro pagado',
      statusLabel: 'Pagado',
      signPrefix: '',
      amountColor: 'text-[#16E69A]',
      badgeClass: 'border-[#A7F3D0]/70 bg-gradient-to-b from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B] border-[#A7F3D0]/80 shadow-[0_0_12px_rgba(22,230,154,0.35)]',
      cardBorderClass: 'border-[#16E69A]/55 shadow-[0_0_16px_rgba(22,230,154,0.14)]',
      IconComp: CheckCircle2,
    };
  }
  if (m.type === 'RETIRO_CANCELACION') {
    return {
      typeLabel: 'Retiro cancelado (devuelto)',
      statusLabel: 'Devuelto',
      signPrefix: '+',
      amountColor: 'text-[#16E69A]',
      badgeClass: 'border-slate-400/45 bg-slate-700/85 text-slate-100',
      iconBgClass: 'bg-slate-800 text-slate-200 border-slate-500/50',
      cardBorderClass: 'border-slate-500/40',
      IconComp: Ban,
    };
  }
  if (m.type === 'CORRECCION_SUMA') {
    return {
      typeLabel: 'Ajuste a favor',
      statusLabel: 'Confirmado',
      signPrefix: '+',
      amountColor: 'text-[#16E69A]',
      badgeClass: 'border-[#A7F3D0]/70 bg-gradient-to-b from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B] border-[#A7F3D0]/80',
      cardBorderClass: 'border-[#16E69A]/55',
      IconComp: Sliders,
    };
  }
  if (m.type === 'APUESTA') {
    return {
      typeLabel: 'Jugada en mesa',
      statusLabel: 'Confirmada',
      signPrefix: '-',
      amountColor: 'text-[#FFC83D]',
      badgeClass: 'border-[#FFF5CC]/65 bg-gradient-to-b from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B] border-[#FFF5CC]/80 shadow-[0_0_14px_rgba(255,200,61,0.4)]',
      cardBorderClass: 'border-[#FFC83D]/55 shadow-[0_0_18px_rgba(255,200,61,0.14)]',
      IconComp: Ticket,
    };
  }
  if (m.type === 'PREMIO') {
    return {
      typeLabel: 'Premio de ronda acreditado',
      statusLabel: 'Acreditado',
      signPrefix: '+',
      amountColor: 'text-[#16E69A]',
      badgeClass: 'border-[#A7F3D0]/75 bg-gradient-to-b from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B]',
      iconBgClass: 'bg-gradient-to-br from-[#A7F3D0] via-[#16E69A] to-[#059669] text-[#030B1B] border-[#A7F3D0]/80 shadow-[0_0_16px_rgba(22,230,154,0.45)]',
      cardBorderClass: 'border-[#16E69A]/65 shadow-[0_0_20px_rgba(22,230,154,0.18)]',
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
    cardBorderClass: 'border-rose-400/45',
    IconComp: Sliders,
  };
}

export const PlayerHomeTab: React.FC = () => {
  const { user, movements, tableStatusLabel, activeRound } = useAuth();
  const {
    openCoinsModal,
    openSendCoinsModal,
    selectedNumber,
    myTicketsCount,
    tableState,
  } = useOutletContext<PlayerOutletContextType>();

  if (!user) return null;

  const registeredPlayersCount =
    tableState?.communityStats?.registeredPlayersCount ??
    tableState?.registeredPlayersCount ??
    0;
  const lastRoundPlayersCount =
    tableState?.communityStats?.lastRoundPlayersCount ??
    tableState?.lastRoundPlayersCount ??
    0;

  const recentMovements = movements.slice(0, 4);
  const supportUrl = buildWhatsAppUrl(
    buildGeneralSupportWhatsAppMessage(user.publicId),
  );
  const multiplier = activeRound?.payoutMultiplier ?? 80;

  return (
    <div className="space-y-5">
      {/* 1. Tarjeta principal de saldo: disponible protagonista + reserva y retiro al lado */}
      <section
        aria-label="Tu saldo y acciones principales"
        className="casino-card-emerald overflow-hidden p-4 sm:p-5 space-y-3.5"
      >
        <div className="grid grid-cols-1 min-[355px]:grid-cols-[1.15fr_1fr] gap-3 items-center">
          {/* Izquierda: Tu saldo disponible */}
          <div className="min-w-0">
            <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
              Tu saldo disponible
            </span>
            <div className="mt-1 flex items-baseline gap-2">
              <span
                data-testid="player-balance"
                className="tabular-nums text-4xl font-black tracking-tight text-white sm:text-5xl leading-none"
              >
                {user.balance}
              </span>
            </div>
            <span className="mt-1.5 inline-flex items-center gap-1.5 text-xs font-black text-[#FFC83D]">
              <Coins className="h-4 w-4 text-[#FFC83D]" aria-hidden="true" />
              <span>monedas</span>
            </span>
          </div>

          {/* Derecha: Reservado para retiro + botón Retirar en oro pulido */}
          <div className="flex flex-col gap-2 min-[355px]:border-l min-[355px]:border-white/10 min-[355px]:pl-3">
            <div className="space-y-0.5">
              <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
                <Clock className="h-3.5 w-3.5 text-[#FFC83D] shrink-0" aria-hidden="true" />
                <span className="truncate">Reservado retiro</span>
              </span>
              <div className="text-sm font-black text-white tabular-nums">
                <span data-testid="player-reserved-balance">
                  {user.reservedBalance ?? 0}
                </span>{' '}
                <span className="text-xs font-semibold text-slate-300">monedas</span>
              </div>
            </div>

            <Button
              type="button"
              variant="gold"
              size="sm"
              onClick={() => openCoinsModal('RETIRAR')}
              data-testid="btn-open-withdraw"
              className="w-full rounded-full min-h-[40px] px-3 text-xs"
            >
              <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Retirar</span>
            </Button>
          </div>
        </div>

        {/* Fila inferior: ID público copiable + Recargar y Enviar monedas (conserva 100% funciones) */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-bold text-slate-400">ID:</span>
            <span
              data-testid="player-public-id"
              className="font-black text-xs text-[#FFC83D] tabular-nums tracking-wide"
            >
              {user.publicId}
            </span>
            <CopyPlayerIdButton publicId={user.publicId} size="sm" label="Copiar" />
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => openCoinsModal('RECARGAR')}
              data-testid="btn-open-recharge"
              className="min-h-[38px] px-3 text-xs"
            >
              <ArrowDownLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Recargar</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={openSendCoinsModal}
              data-testid="btn-open-send-coins"
              className="min-h-[38px] px-3 text-xs text-[#FFC83D]"
            >
              <Send className="h-3.5 w-3.5 shrink-0 text-[#FFC83D]" aria-hidden="true" />
              <span>Enviar</span>
            </Button>
          </div>
        </div>
      </section>

      {/* 2. Accesos rápidos: Jugar, Mis tickets (N), Movimientos y Soporte */}
      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        <Link
          to="/panel/mesa"
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#FFC83D]/75 bg-[#0C2558]/95 p-3 text-center shadow-[0_4px_16px_rgba(0,0,0,0.45),0_0_14px_rgba(255,200,61,0.2)] transition-all hover:border-[#FFC83D] hover:bg-[#103273] active:translate-y-[2px]"
        >
          <Gamepad2 className="h-5 w-5 text-[#FFC83D] group-hover:scale-110 transition-transform" />
          <span className="text-[11px] sm:text-xs font-black text-white leading-tight">
            Jugar
          </span>
        </Link>

        <Link
          to="/panel/mesa?tab=tickets"
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#3B69B0]/65 bg-[#091E48]/95 p-3 text-center shadow-[0_4px_16px_rgba(0,0,0,0.45)] transition-all hover:border-[#16E69A]/75 hover:bg-[#0D2A63] active:translate-y-[2px]"
        >
          <Ticket className="h-5 w-5 text-[#16E69A] group-hover:scale-110 transition-transform" />
          <span className="text-[10px] sm:text-xs font-extrabold text-white leading-tight">
            Tickets ({myTicketsCount})
          </span>
        </Link>

        <Link
          to="/panel/movimientos"
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#3B69B0]/65 bg-[#091E48]/95 p-3 text-center shadow-[0_4px_16px_rgba(0,0,0,0.45)] transition-all hover:border-[#FFC83D]/75 hover:bg-[#0D2A63] active:translate-y-[2px]"
        >
          <History className="h-5 w-5 text-[#FFC83D] group-hover:scale-110 transition-transform" />
          <span className="text-[10px] sm:text-xs font-extrabold text-white leading-tight">
            Movimientos
          </span>
        </Link>

        <a
          href={supportUrl}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="home-support-link"
          className="group flex flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#3B69B0]/65 bg-[#091E48]/95 p-3 text-center shadow-[0_4px_16px_rgba(0,0,0,0.45)] transition-all hover:border-[#16E69A]/75 hover:bg-[#0D2A63] active:translate-y-[2px]"
        >
          <Headphones className="h-5 w-5 text-sky-300 group-hover:scale-110 transition-transform" />
          <span className="text-[10px] sm:text-xs font-extrabold text-white leading-tight">
            Soporte
          </span>
        </a>
      </div>

      {/* 3. Tarjeta Protagonista con Bolita Dorada 3D, número seleccionado real y datos de ronda */}
      <section
        aria-label="Estado actual de la mesa y acceso para apostar"
        className="casino-card-gold overflow-hidden p-4 sm:p-5 space-y-3.5"
      >
        {/* Cabecera de la ronda real */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#FFC83D]/60 bg-[#FFC83D]/20 px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#FFF5CC]">
            <Sparkles className="h-3 w-3 text-[#FFC83D]" />
            <span>{activeRound ? `Ronda ${activeRound.publicCode}` : tableStatusLabel}</span>
          </span>
          {activeRound && (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-200 tabular-nums">
              <Clock className="h-3.5 w-3.5 text-[#FFC83D]" />
              <span>Cierre: {formatDateTime(activeRound.closesAt)}</span>
            </span>
          )}
        </div>

        {/* Métricas comunitarias: Cuentas creadas y Jugadores en la última ruleta en el mismo espacio */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3" data-testid="community-stats-row">
          <div className="flex items-center gap-2 rounded-xl border border-amber-400/35 bg-[#051538]/90 px-2.5 py-2 sm:px-3 shadow-[0_2px_8px_rgba(0,0,0,0.3)]">
            <div className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 text-[#FFC83D] border border-amber-400/50">
              <Users className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-200/80 truncate">
                Cuentas creadas
              </span>
              <span className="text-xs sm:text-sm font-black text-[#FFF5CC] tabular-nums">
                {registeredPlayersCount}{' '}
                <span className="text-[10px] font-semibold text-slate-300">jugadores</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-[#051538]/90 px-2.5 py-2 sm:px-3 shadow-[0_2px_8px_rgba(0,0,0,0.3)]">
            <div className="flex h-7 w-7 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-400/20 text-[#16E69A] border border-emerald-400/50">
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-200/80 truncate">
                Última ruleta
              </span>
              <span className="text-xs sm:text-sm font-black text-[#16E69A] tabular-nums">
                {lastRoundPlayersCount}{' '}
                <span className="text-[10px] font-semibold text-slate-300">participantes</span>
              </span>
            </div>
          </div>
        </div>

        {/* Bolita dorada 3D + Número seleccionado dinámico + botón Jugar ahora */}
        <div className="flex items-center gap-3.5 sm:gap-5">
          <GoldenBolitaOrb number={selectedNumber} size="lg" />

          <div className="min-w-0 flex-1 space-y-1.5">
            <span className="block text-xs font-extrabold text-slate-200">
              Número seleccionado
            </span>
            <div className="text-3xl sm:text-4xl font-black text-[#FFC83D] tabular-nums leading-none drop-shadow-[0_0_12px_rgba(255,200,61,0.35)]">
              #{selectedNumber}
            </div>
            <p className="text-xs font-semibold text-slate-200 leading-snug">
              Paga <strong className="text-[#16E69A]">{multiplier} por 1</strong> · Elige tu rango
            </p>
            <div className="pt-1">
              <Button
                asChild
                variant="gold"
                size="default"
                data-testid="btn-enter-table-from-home"
                className="w-full rounded-full min-h-[44px] text-sm"
              >
                <Link to="/panel/mesa">
                  <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                  <span>Jugar ahora</span>
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Últimos movimientos */}
      <section
        aria-label="Últimos movimientos"
        className="casino-card p-4 space-y-3"
      >
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-sm font-black text-white">
            <History className="h-4 w-4 text-[#FFC83D]" />
            <span>Movimientos</span>
          </h2>
          <Link
            to="/panel/movimientos"
            className="inline-flex items-center gap-1 text-xs font-extrabold text-[#FFC83D] hover:underline"
          >
            <span>Ver todos</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {recentMovements.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#3B69B0]/45 bg-[#030B1B]/65 p-4 text-center">
            <p className="text-xs font-extrabold text-slate-100">
              Todavía no tienes movimientos
            </p>
            <p className="mt-0.5 text-[11px] font-medium text-slate-300">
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
                      <p className="truncate text-[11px] font-medium text-slate-300">
                        {formatDateTime(m.createdAt)}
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
                    <span className="block text-[10px] font-bold text-slate-300">
                      {meta.statusLabel}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Banner motivacional inferior con margen cómodo sobre la barra inferior */}
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#FFC83D]/55 bg-gradient-to-r from-[#0E2B61]/85 via-[#091E46]/88 to-[#0B3538]/85 p-3.5 backdrop-blur-md shadow-[0_0_18px_rgba(255,200,61,0.16)]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#FFF5CC]/70 bg-gradient-to-b from-[#FFF5CC] via-[#FFC83D] to-[#D9820B] text-[#030B1B] shadow-[0_0_14px_rgba(255,200,61,0.4)]">
            <Trophy className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-black text-[#FFC83D] truncate">¡Buena suerte!</p>
            <p className="text-[11px] font-semibold text-slate-200 truncate">
              Tu próxima jugada puede ser la ganadora.
            </p>
          </div>
        </div>
        <Button asChild variant="gold" size="sm" className="shrink-0 rounded-full px-3.5 min-h-[40px]">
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
  const { openCoinsModal } = useOutletContext<PlayerOutletContextType>();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const MOVEMENTS_PER_PAGE = 8;

  const paginatedMovements = useMemo<typeof movements>(() => {
    const start = (currentPage - 1) * MOVEMENTS_PER_PAGE;
    return movements.slice(start, start + MOVEMENTS_PER_PAGE);
  }, [movements, currentPage]);

  if (!user) return null;

  return (
    <div className="space-y-4">
      {/* Cabecera de Movimientos */}
      <section className="casino-card-emerald p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h1 className="text-lg font-black text-white">Movimientos</h1>
            <p className="text-xs font-semibold text-slate-200">
              Historial de tu cuenta{' '}
              <strong className="font-black text-[#16E69A] tabular-nums">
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
            className="border-[#16E69A]/45"
          >
            <RefreshCw
              className={`h-4 w-4 text-[#FFC83D] ${isRefreshing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>Actualizar</span>
          </Button>
        </div>
      </section>

      {movements.length === 0 ? (
        <div className="casino-card flex flex-col items-center justify-center px-4 py-10 text-center">
          <div className="mb-2.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-[#16E69A]/45 bg-[#16E69A]/15 text-[#16E69A]">
            <History className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="text-sm font-black text-white">
            Todavía no tienes movimientos
          </h2>
          <p className="mt-1 max-w-xs text-xs font-medium leading-relaxed text-slate-300">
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
        <>
          <div className="space-y-3">
            {paginatedMovements.map((m) => {
            const meta = getMovementVisualMeta(m);
            const Icon = meta.IconComp;
            const isExpanded = expandedId === m.id;
            return (
              <article
                key={m.id}
                data-testid={`player-movement-${m.id}`}
                className={`rounded-2xl border bg-gradient-to-br from-[#0F2C63]/85 via-[#091D46]/88 to-[#05122E]/92 p-3.5 sm:p-4 backdrop-blur-md transition-colors ${meta.cardBorderClass}`}
              >
                <div className="flex items-start justify-between gap-2.5">
                  {/* Izquierda: Icono, Título, Concepto corto y Fecha */}
                  <div className="flex min-w-0 items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${meta.iconBgClass}`}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 space-y-0.5">
                      <h2 className="text-sm font-black text-white leading-snug">
                        {meta.typeLabel}
                      </h2>
                      <p className="text-xs font-semibold text-slate-200 line-clamp-2">
                        {m.concept}
                      </p>
                      <p className="text-[11px] font-medium text-slate-300 tabular-nums">
                        {formatDateTime(m.createdAt)}
                      </p>
                    </div>
                  </div>

                  {/* Derecha: Importe alineado y estado en texto */}
                  <div className="shrink-0 text-right space-y-1.5">
                    <span
                      className={`block text-lg font-black tabular-nums leading-none ${meta.amountColor}`}
                    >
                      {meta.signPrefix}
                      {m.amount}
                    </span>
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-black ${meta.badgeClass}`}
                    >
                      {meta.statusLabel}
                    </span>
                  </div>
                </div>

                {/* Fila expandible en celular para detalle largo del ticket y saldos */}
                <div className="mt-2.5 border-t border-white/10 pt-2">
                  <button
                    type="button"
                    onClick={() => setExpandedId(isExpanded ? null : m.id)}
                    aria-expanded={isExpanded}
                    className="flex w-full items-center justify-between text-[11px] font-bold text-slate-300 hover:text-white cursor-pointer"
                  >
                    <span className="tabular-nums">
                      Disp: <strong className="text-white">{m.balanceAfter}</strong> · Res:{' '}
                      <strong className="text-white">{m.reservedAfter}</strong>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[#FFC83D] font-extrabold">
                      <span>{isExpanded ? 'Ocultar detalle' : 'Ver detalle'}</span>
                      {isExpanded ? (
                        <ChevronUp className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="mt-2 rounded-xl border border-white/10 bg-[#030B1B]/75 p-2.5 text-[11px] text-slate-200 space-y-1 break-words">
                      <p>
                        <span className="text-slate-400 font-bold">Detalle:</span>{' '}
                        <span className="font-semibold text-white">{m.concept}</span>
                      </p>
                      <p>
                        <span className="text-slate-400 font-bold">Referencia:</span>{' '}
                        <strong className="font-mono text-[#FFC83D]">{m.reference}</strong>
                      </p>
                      <p className="tabular-nums text-slate-300">
                        Saldo anterior: {m.balanceBefore} → Nuevo disponible: {m.balanceAfter}
                      </p>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        <Pagination
          currentPage={currentPage}
          totalItems={movements.length}
          pageSize={MOVEMENTS_PER_PAGE}
          onPageChange={setCurrentPage}
          itemName="movimientos"
          className="mt-2"
        />
      </>
    )}
    </div>
  );
};

/**
 * Perfil del jugador con estética oscura dorada y espacio exterior visible para el AnimatedBackdrop.
 */
export const PlayerProfileTab: React.FC = () => {
  const { user, referralStats, logout } = useAuth();
  const { openSendCoinsModal, openNotificationsModal } =
    useOutletContext<PlayerOutletContextType>();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);

  if (!user) return null;

  const shareUrl = buildReferralShareUrl(user.publicId);
  const shareMessage = buildReferralShareMessage(
    user.displayName,
    user.publicId,
    shareUrl,
  );
  const whatsappInviteUrl = `https://wa.me/?text=${encodeURIComponent(shareMessage)}`;

  const handleCopyInviteLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedInvite(true);
      toast.success('¡Enlace de invitación copiado!', {
        description:
          'Compártelo con tus amigos para que ambos reciban 20 monedas (hasta 3 recompensas = 60 monedas).',
      });
      window.setTimeout(() => setCopiedInvite(false), 2500);
    } catch {
      toast.error('No se pudo copiar automáticamente. Cópialo manualmente.');
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `Invitación de ${user.displayName} · Bolita Online`,
          text: shareMessage,
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleCopyInviteLink();
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    await logout();
    toast.success('Has cerrado sesión correctamente.');
    navigate('/', { replace: true });
  };

  const supportUrl = buildWhatsAppUrl(
    buildGeneralSupportWhatsAppMessage(user.publicId),
  );

  const invitedCount = referralStats?.invitedCount ?? 0;
  const rewardedCount = referralStats?.rewardedCount ?? 0;
  const maxRewardedInvites = referralStats?.maxRewardedInvites ?? 3;
  const maxTotalReward = referralStats?.maxTotalReward ?? 60;
  const bonusPerReferral = referralStats?.bonusPerReferral ?? 20;
  const totalReferralCoins = referralStats?.totalEarned ?? 0;
  const recentReferrals = referralStats?.recentReferrals ?? [];
  const referralRewardLimitReached = rewardedCount >= maxRewardedInvites;

  return (
    <div className="px-1 py-2 sm:py-5 pb-8">
      <section
        aria-label="Perfil del jugador"
        className="casino-card-gold p-4 sm:p-5 space-y-4"
      >
        {/* 1. Nombre y estado de cuenta arriba */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="min-w-0">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
              Cuenta de {user.role.toLowerCase()}
            </span>
            <h1 className="text-2xl font-black text-white mt-0.5 truncate">
              {user.displayName}
            </h1>
            <div className="mt-2 flex items-center gap-1.5" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6, 7].map((dot) => (
                <span
                  key={dot}
                  className={`h-2 w-2 rounded-[2px] ${
                    dot < 3
                      ? 'bg-sky-300 shadow-[0_0_6px_rgba(125,211,252,0.75)]'
                      : 'bg-sky-400/35'
                  }`}
                />
              ))}
            </div>
            <p className="mt-1.5 text-xs font-medium text-slate-300 break-all">
              {user.email}
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#16E69A]/75 bg-[#16E69A]/15 px-3 py-1 text-xs font-black text-[#16E69A] shadow-[0_0_12px_rgba(22,230,154,0.22)]">
            <span className="h-2 w-2 rounded-full bg-[#16E69A]" />
            {user.status}
          </span>
        </div>

        {/* 2. ID público en oro vivo con botón Copiar ID */}
        <div className="flex flex-wrap items-center justify-between gap-3 py-1">
          <div>
            <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
              Tu ID público de jugador
            </span>
            <span
              data-testid="profile-public-id"
              className="text-2xl font-black text-[#FFC83D] tabular-nums tracking-wide"
            >
              {user.publicId}
            </span>
          </div>
          <CopyPlayerIdButton publicId={user.publicId} size="sm" label="Copiar ID" />
        </div>

        {/* 3. Disponible y Reservado para retiro juntos */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-[#3B69B0]/45 bg-gradient-to-br from-[#0F2F6C]/85 to-[#07193D]/90 p-3.5 shadow-inner">
            <span className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-slate-200">
              <Coins className="h-4 w-4 text-[#FFC83D] shrink-0" />
              <span>Disponible</span>
            </span>
            <span
              data-testid="profile-available-balance"
              className="mt-1 block text-2xl font-black text-[#FFC83D] tabular-nums"
            >
              {user.balance}
            </span>
            <span className="text-xs font-extrabold text-white">monedas</span>
          </div>

          <div className="rounded-2xl border border-[#3B69B0]/45 bg-gradient-to-br from-[#0F2F6C]/85 to-[#07193D]/90 p-3.5 shadow-inner">
            <span className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wider text-slate-200">
              <Lock className="h-4 w-4 text-[#FFC83D] shrink-0" />
              <span>Reservado retiro</span>
            </span>
            <span
              data-testid="profile-reserved-balance"
              className="mt-1 block text-2xl font-black text-white tabular-nums"
            >
              {user.reservedBalance ?? 0}
            </span>
            <span className="text-xs font-extrabold text-slate-300">monedas</span>
          </div>
        </div>

        {/* 4. Invita amigos y gana 20 monedas (máx. 3 compartidas = 60 monedas) */}
        <div
          data-testid="profile-referral-section"
          className="rounded-2xl border border-[#16E69A]/45 bg-gradient-to-br from-[#0A2B2C]/90 via-[#081F44]/95 to-[#06142E]/95 p-4 shadow-[0_0_24px_rgba(22,230,154,0.12)] space-y-3.5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-[#16E69A]/60 bg-[#16E69A]/20 text-[#16E69A] shadow-[0_0_12px_rgba(22,230,154,0.25)]">
                <Gift className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm sm:text-base font-black text-white leading-tight">
                  Invita amigos y gana monedas
                </h2>
                <p className="text-[11px] font-semibold text-[#6EE7B7]">
                  +{bonusPerReferral} monedas para ti · +{bonusPerReferral} para tu amigo (máx. {maxRewardedInvites} amigos = {maxTotalReward})
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-wider tabular-nums ${
                referralRewardLimitReached
                  ? 'border-slate-400/50 bg-slate-700/60 text-slate-200'
                  : 'border-[#FFC83D]/55 bg-[#FFC83D]/15 text-[#FFC83D]'
              }`}
            >
              {rewardedCount}/{maxRewardedInvites} bonos
            </span>
          </div>

          <p className="text-xs font-medium text-slate-200 leading-relaxed">
            {referralRewardLimitReached ? (
              <>
                ¡Completaste tus{' '}
                <strong className="text-[#FFC83D]">
                  {maxTotalReward} monedas ({maxRewardedInvites} de {maxRewardedInvites} compartidas)
                </strong>
                ! Puedes seguir compartiendo tu enlace personal (
                <strong className="text-[#FFC83D] font-mono">{user.publicId}</strong>
                ) para invitar más amigos, aunque ya no entregará monedas adicionales.
              </>
            ) : (
              <>
                Comparte tu enlace personal con tu nombre e ID (
                <strong className="text-[#FFC83D] font-mono">{user.publicId}</strong>
                ). En tus primeras{' '}
                <strong className="text-white">{maxRewardedInvites} compartidas</strong>,{' '}
                <strong className="text-[#16E69A]">
                  ambos recibirán {bonusPerReferral} monedas gratis automáticamente
                </strong>{' '}
                (hasta <strong className="text-[#FFC83D]">{maxTotalReward} monedas</strong> en total). Luego podrás seguir compartiendo tu enlace sin recompensa adicional.
              </>
            )}
          </p>

          {/* Estadísticas de referidos */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-white/10 bg-[#051024]/75 p-2.5">
              <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
                <Users className="h-3.5 w-3.5 text-[#16E69A]" />
                <span>Amigos invitados</span>
              </span>
              <span
                data-testid="profile-referral-count"
                className="mt-1 block text-xl font-black text-white tabular-nums"
              >
                {invitedCount}{' '}
                <span className="text-[11px] font-bold text-slate-300">
                  ({rewardedCount}/{maxRewardedInvites} con bono)
                </span>
              </span>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#051024]/75 p-2.5">
              <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
                <Coins className="h-3.5 w-3.5 text-[#FFC83D]" />
                <span>Ganado por referidos</span>
              </span>
              <span
                data-testid="profile-referral-earned"
                className="mt-1 block text-xl font-black text-[#FFC83D] tabular-nums"
              >
                +{totalReferralCoins}{' '}
                <span className="text-[11px] font-bold text-slate-300">
                  / {maxTotalReward} monedas
                </span>
              </span>
            </div>
          </div>

          {/* Enlace personal listo para copiar */}
          <div className="space-y-1.5">
            <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
              Tu enlace personal de invitación ({user.displayName})
            </span>
            <div className="flex items-center gap-2 rounded-xl border border-[#FFC83D]/35 bg-[#040D1E] px-3 py-2">
              <span
                data-testid="profile-referral-link"
                className="min-w-0 flex-1 truncate font-mono text-[11px] sm:text-xs font-bold text-[#FFF5CC]"
              >
                {shareUrl}
              </span>
              <button
                type="button"
                onClick={handleCopyInviteLink}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#FFC83D]/50 bg-[#FFC83D]/15 px-2.5 py-1.5 text-[11px] font-black text-[#FFC83D] hover:bg-[#FFC83D]/25 active:scale-95 transition"
              >
                {copiedInvite ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#16E69A]" />
                    <span className="text-[#16E69A]">Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Botones de compartir optimizados para celular */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Button
              asChild
              variant="default"
              size="default"
              className="w-full justify-center"
            >
              <a
                href={whatsappInviteUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <MessageCircle className="h-4 w-4" />
                <span>Compartir por WhatsApp</span>
              </a>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={handleNativeShare}
              className="w-full justify-center border-[#FFC83D]/45 text-[#FFC83D] hover:text-[#FFF5CC]"
            >
              <Share2 className="h-4 w-4 text-[#FFC83D]" />
              <span>Compartir enlace</span>
            </Button>
          </div>

          <p className="text-[11px] text-slate-300/90 leading-snug">
            Nota: La recompensa por invitación ({bonusPerReferral} monedas para cada uno, máx. {maxRewardedInvites} compartidas = {maxTotalReward} monedas) reemplaza el bono de bienvenida oficial de 20 monedas.
          </p>

          {/* Lista compacta de últimos amigos invitados */}
          {recentReferrals.length > 0 && (
            <div className="border-t border-white/10 pt-3 space-y-2">
              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
                Últimos amigos que se unieron con tu enlace
              </span>
              <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                {recentReferrals.map((ref) => (
                  <div
                    key={ref.publicId}
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#051024]/70 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-extrabold text-white truncate">
                        {ref.displayName}
                      </p>
                      <p className="text-[10px] font-medium text-slate-300">
                        <span className="font-mono text-[#FFC83D]">
                          {ref.publicId}
                        </span>{' '}
                        · {formatShortDate(ref.createdAt)}
                      </p>
                    </div>
                    {ref.rewardAmount > 0 ? (
                      <span className="shrink-0 rounded-full border border-[#16E69A]/45 bg-[#16E69A]/15 px-2 py-0.5 text-[11px] font-black text-[#16E69A] tabular-nums">
                        +{ref.rewardAmount}
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-slate-500/40 bg-slate-700/40 px-2 py-0.5 text-[10px] font-bold text-slate-300">
                        Sin bono
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 5. Operaciones rápidas */}
        <div className="space-y-2 border-t border-white/10 pt-3.5">
          <span className="block text-[11px] font-extrabold uppercase tracking-wider text-slate-300">
            Operaciones rápidas
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={openSendCoinsModal}
              className="justify-start border-[#FFC83D]/45 text-[#FFC83D] hover:text-[#FFF5CC]"
            >
              <Send className="h-4 w-4 mr-1 text-[#FFC83D]" />
              <span>Enviar monedas a otro jugador</span>
            </Button>

            <Button
              type="button"
              variant="secondary"
              size="default"
              onClick={openNotificationsModal}
              className="justify-start border-[#16E69A]/45 text-[#6EE7B7] hover:text-white"
            >
              <Bell className="h-4 w-4 mr-1 text-[#16E69A]" />
              <span>Ver mis notificaciones</span>
            </Button>
          </div>
        </div>

        {/* 5. Metadatos, Soporte por WhatsApp y Cerrar sesión */}
        <div className="border-t border-white/10 pt-3.5 space-y-3">
          <div className="flex items-center justify-between text-xs font-medium text-slate-200">
            <span>Miembro desde</span>
            <strong className="inline-flex items-center gap-1.5 font-extrabold text-white">
              <Calendar className="h-3.5 w-3.5 text-[#FFC83D]" />
              {formatShortDate(user.createdAt)}
            </strong>
          </div>

          <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
            <Button asChild variant="outline" size="default">
              <a
                href={supportUrl}
                target="_blank"
                rel="noopener noreferrer"
                data-testid="profile-whatsapp-link"
              >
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
              data-testid="profile-logout-btn"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{isLoggingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}</span>
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
};
