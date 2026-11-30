import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Award,
  Check,
  CheckCircle2,
  CircleDot,
  Clock,
  Coins,
  Copy,
  Hash,
  History as HistoryIcon,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Ticket as TicketIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../context/AuthContext';
import type { PlayerOutletContextType } from './PlayerDashboardPage';
import {
  ApiError,
  apiRequest,
  PlayerTicketItem,
  PublicRoundHistoryItem,
  PublicRoundInfo,
  PublicTableStatusResponse,
} from '../lib/api';
import { formatDateTime, generateIdempotencyKey } from '../lib/utils';
import { LiveRouletteWheel } from '../components/LiveRouletteWheel';
import {
  RoundVerificationTarget,
  RoundVerifierDialog,
} from '../components/RoundVerifierDialog';
import { RoundSearchModal } from '../components/RoundSearchModal';
import { Button } from '../components/ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../components/ui/Dialog';
import { Input } from '../components/ui/Input';
import { Pagination } from '../components/ui/Pagination';

const NUMBER_RANGES = [
  { label: '1–20', min: 1, max: 20 },
  { label: '21–40', min: 21, max: 40 },
  { label: '41–60', min: 41, max: 60 },
  { label: '61–80', min: 61, max: 80 },
  { label: '81–100', min: 81, max: 100 },
] as const;

function formatCountdownMMSS(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const PlayerTableTab: React.FC = () => {
  const { user, refreshSession } = useAuth();
  const outletContext = useOutletContext<PlayerOutletContextType | undefined>();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialTab = searchParams.get('tab');
  const [viewMode, setViewMode] = useState<'MESA' | 'TICKETS' | 'HISTORIAL'>(
    initialTab === 'tickets'
      ? 'TICKETS'
      : initialTab === 'resultados'
        ? 'HISTORIAL'
        : 'MESA',
  );
  const [tableState, setTableState] =
    useState<PublicTableStatusResponse | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [remainingSecs, setRemainingSecs] = useState<number>(0);
  const [isLoadingTable, setIsLoadingTable] = useState<boolean>(true);

  // Selector de número del 1 al 100 sincronizado con Inicio
  const [localSelectedNumber, setLocalSelectedNumber] = useState<number>(50);
  const selectedNumber = outletContext?.selectedNumber ?? localSelectedNumber;
  const setSelectedNumber = useCallback(
    (num: number) => {
      if (outletContext?.setSelectedNumber) {
        outletContext.setSelectedNumber(num);
      } else {
        setLocalSelectedNumber(num);
      }
    },
    [outletContext],
  );

  const [activeRangeIndex, setActiveRangeIndex] = useState<number>(() => {
    const idx = NUMBER_RANGES.findIndex(
      (r) => selectedNumber >= r.min && selectedNumber <= r.max,
    );
    return idx >= 0 ? idx : 2;
  });
  const [jumpInput, setJumpInput] = useState<string>('');
  const [jumpError, setJumpError] = useState<string | null>(null);

  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab === 'tickets') {
      setViewMode('TICKETS');
      setSearchParams({}, { replace: true });
    } else if (tab === 'resultados') {
      setViewMode('HISTORIAL');
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  // Importe y confirmación de apuesta
  const [betAmountInput, setBetAmountInput] = useState<string>('10');
  const [betError, setBetError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState<boolean>(false);
  const [lockedRoundForConfirm, setLockedRoundForConfirm] =
    useState<PublicRoundInfo | null>(null);
  const [betIdempotencyKey, setBetIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey('bet'),
  );
  const [isSubmittingBet, setIsSubmittingBet] = useState<boolean>(false);
  const [isVerifyingLostBet, setIsVerifyingLostBet] = useState<boolean>(false);
  const [lostConnectionKey, setLostConnectionKey] = useState<string | null>(
    null,
  );

  // Ticket recién emitido, lista de "Mis tickets" e Historial público de resultados
  const [issuedTicket, setIssuedTicket] = useState<PlayerTicketItem | null>(
    null,
  );
  const [myTickets, setMyTickets] = useState<PlayerTicketItem[]>([]);
  const [isLoadingTickets, setIsLoadingTickets] = useState<boolean>(false);
  const [roundsHistory, setRoundsHistory] = useState<PublicRoundHistoryItem[]>(
    [],
  );
  const [isLoadingHistory, setIsLoadingHistory] = useState<boolean>(false);
  const [historyFilterHour, setHistoryFilterHour] = useState<string>('TODAS');
  const [historyFilterSearch, setHistoryFilterSearch] = useState<string>('');
  const [selectedRoundDetail, setSelectedRoundDetail] =
    useState<PublicRoundHistoryItem | null>(null);

  const [ticketsPage, setTicketsPage] = useState<number>(1);
  const [historyPage, setHistoryPage] = useState<number>(1);
  const TICKETS_PER_PAGE = 6;
  const HISTORY_PER_PAGE = 6;

  const paginatedTickets = useMemo(() => {
    const start = (ticketsPage - 1) * TICKETS_PER_PAGE;
    return myTickets.slice(start, start + TICKETS_PER_PAGE);
  }, [myTickets, ticketsPage]);

  const filteredHistory = useMemo(() => {
    return roundsHistory.filter((r) => {
      if (historyFilterHour !== 'TODAS') {
        const d = new Date(r.closesAt || r.revealedAt || '');
        const hourLabel = d.toLocaleTimeString('en-US', {
          timeZone: 'America/New_York',
          hour: 'numeric',
          hour12: true,
        });
        if (hourLabel !== historyFilterHour) return false;
      }
      if (historyFilterSearch.trim()) {
        const query = historyFilterSearch.trim().toLowerCase();
        const winMatch = String(r.revealedWinningNumber) === query;
        const codeMatch = r.publicCode.toLowerCase().includes(query);
        if (!winMatch && !codeMatch) return false;
      }
      return true;
    });
  }, [roundsHistory, historyFilterHour, historyFilterSearch]);

  const paginatedHistory = useMemo(() => {
    const start = (historyPage - 1) * HISTORY_PER_PAGE;
    return filteredHistory.slice(start, start + HISTORY_PER_PAGE);
  }, [filteredHistory, historyPage]);

  // Verificador criptográfico SHA-256 en el navegador
  const [verifierTarget, setVerifierTarget] =
    useState<RoundVerificationTarget | null>(null);
  const [verifierOpen, setVerifierOpen] = useState<boolean>(false);
  const lastSeenRevealedRoundRef = useRef<string | null>(null);

  // Modal de búsqueda de sorteo por ID o Hash
  const [searchModalOpen, setSearchModalOpen] = useState<boolean>(false);
  const [searchModalQuery, setSearchModalQuery] = useState<string>('');

  const loadTableStatus = useCallback(async () => {
    try {
      const data = await apiRequest<PublicTableStatusResponse>(
        '/table/status',
        { method: 'GET' },
      );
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
    } catch {
      // Mantiene el último estado conocido si hay corte temporal
    } finally {
      setIsLoadingTable(false);
    }
  }, []);

  const loadMyTickets = useCallback(async () => {
    setIsLoadingTickets(true);
    try {
      const res = await apiRequest<{ tickets: PlayerTicketItem[] }>(
        '/table/tickets/my',
        { method: 'GET' },
      );
      setMyTickets(res.tickets);
    } catch (err: any) {
      toast.error(err?.message || 'No se pudieron cargar tus tickets.');
    } finally {
      setIsLoadingTickets(false);
    }
  }, []);

  const loadRoundsHistory = useCallback(async () => {
    setIsLoadingHistory(true);
    try {
      const res = await apiRequest<{ rounds: PublicRoundHistoryItem[] }>(
        '/table/rounds/history?limit=25',
        { method: 'GET' },
      );
      setRoundsHistory(res.rounds);
    } catch (err: any) {
      toast.error(
        err?.message || 'No se pudo cargar el historial de resultados.',
      );
    } finally {
      setIsLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    loadTableStatus();
    loadMyTickets();
    loadRoundsHistory();
  }, [loadTableStatus, loadMyTickets, loadRoundsHistory]);

  // Si se acaba de revelar una nueva ronda, sincronizar saldo, tickets e historial
  useEffect(() => {
    const revCode = tableState?.latestRevealedRound?.publicCode ?? null;
    if (revCode && revCode !== lastSeenRevealedRoundRef.current) {
      lastSeenRevealedRoundRef.current = revCode;
      refreshSession();
      loadMyTickets();
      loadRoundsHistory();
    }
  }, [
    tableState?.latestRevealedRound?.publicCode,
    refreshSession,
    loadMyTickets,
    loadRoundsHistory,
  ]);

  // Al volver a la pestaña o recuperar conexión, vuelve a consultar el estado real en el servidor
  useEffect(() => {
    const handleReconnectOrFocus = () => {
      if (document.visibilityState === 'visible') {
        loadTableStatus();
        loadMyTickets();
      }
    };
    window.addEventListener('focus', handleReconnectOrFocus);
    window.addEventListener('online', handleReconnectOrFocus);
    document.addEventListener('visibilitychange', handleReconnectOrFocus);
    return () => {
      window.removeEventListener('focus', handleReconnectOrFocus);
      window.removeEventListener('online', handleReconnectOrFocus);
      document.removeEventListener('visibilitychange', handleReconnectOrFocus);
    };
  }, [loadTableStatus, loadMyTickets]);

  // Reloj regresivo sincronizado con la hora del servidor; al llegar a 0 consulta la siguiente ronda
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
        loadTableStatus();
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [tableState?.activeRound, serverOffsetMs, loadTableStatus]);

  const currentRange = NUMBER_RANGES[activeRangeIndex];
  const numbersInActiveRange = useMemo(() => {
    const list: number[] = [];
    for (let n = currentRange.min; n <= currentRange.max; n++) {
      list.push(n);
    }
    return list;
  }, [currentRange]);

  const selectNumberAndSyncRange = (num: number) => {
    setSelectedNumber(num);
    setJumpError(null);
    const idx = NUMBER_RANGES.findIndex((r) => num >= r.min && num <= r.max);
    if (idx >= 0) {
      setActiveRangeIndex(idx);
    }
  };

  const handleJumpToNumber = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = jumpInput.trim();
    if (!/^\d+$/.test(clean)) {
      setJumpError('Ingresa un número entero del 1 al 100.');
      return;
    }
    const num = Number(clean);
    if (num < 1 || num > 100) {
      setJumpError('El número debe estar entre 1 y 100.');
      return;
    }
    selectNumberAndSyncRange(num);
    setJumpInput('');
  };

  const activeRound = tableState?.activeRound ?? null;
  const multiplier = activeRound?.payoutMultiplier ?? 80;

  const parsedBetAmount =
    betAmountInput.trim() && /^\d+$/.test(betAmountInput.trim())
      ? Number(betAmountInput.trim())
      : 0;
  const possiblePayout = parsedBetAmount * multiplier;
  const availableBalance = user?.balance ?? 0;
  const resultingBalance = Math.max(0, availableBalance - parsedBetAmount);

  const handleOpenConfirmSheet = (e: React.FormEvent) => {
    e.preventDefault();
    setBetError(null);

    if (!activeRound) {
      setBetError(
        'En este momento no hay una ronda abierta para recibir apuestas.',
      );
      return;
    }

    if (remainingSecs <= 60) {
      setBetError(
        'Las apuestas cerraron en el minuto 59. La ruleta girará en vivo en breves segundos. Espera la apertura de la siguiente hora.',
      );
      return;
    }

    if (!Number.isInteger(selectedNumber) || selectedNumber < 1 || selectedNumber > 100) {
      setBetError('Selecciona un número válido del 1 al 100.');
      return;
    }

    const cleanAmt = betAmountInput.trim();
    if (!/^\d+$/.test(cleanAmt)) {
      setBetError('Ingresa una cantidad entera positiva de monedas.');
      return;
    }

    const amount = Number(cleanAmt);
    if (!Number.isInteger(amount) || amount <= 0) {
      setBetError('El importe mínimo de apuesta es 1 moneda.');
      return;
    }

    if (amount > availableBalance) {
      setBetError(
        `Saldo disponible insuficiente. Tienes ${availableBalance} monedas disponibles (las monedas reservadas para retiro no están disponibles para jugar).`,
      );
      return;
    }

    if (tableState?.saturatedNumbers?.includes(selectedNumber)) {
      const msg = `El número #${selectedNumber} ha alcanzado el límite máximo de apuestas permitido para esta ronda. Por favor elige otro número.`;
      setBetError(msg);
      toast.error(msg);
      return;
    }

    // Fijamos la ronda exacta para la que el jugador abrió la hoja de confirmación
    setLockedRoundForConfirm(activeRound);
    setLostConnectionKey(null);
    setBetIdempotencyKey(generateIdempotencyKey('bet'));
    setConfirmOpen(true);
  };

  /**
   * Si se perdió la conexión tras pulsar confirmar, muestra «Verificando tu jugada»
   * y consulta en el servidor si se emitió el ticket antes de permitir otra confirmación.
   */
  const handleVerifyLostBet = async (keyToVerify: string) => {
    setIsVerifyingLostBet(true);
    setBetError(null);
    try {
      const statusRes = await apiRequest<{
        found: boolean;
        ticket?: PlayerTicketItem;
        activeRound?: PublicRoundInfo | null;
      }>(`/table/bets/status/${encodeURIComponent(keyToVerify)}`, {
        method: 'GET',
      });

      if (statusRes.found && statusRes.ticket) {
        setIssuedTicket(statusRes.ticket);
        setLostConnectionKey(null);
        setConfirmOpen(false);
        toast.success(
          `Tu jugada sí fue aceptada. Ticket ${statusRes.ticket.ticketCode}`,
        );
        await Promise.all([refreshSession(), loadTableStatus(), loadMyTickets()]);
        return;
      }

      // No se emitió el ticket. Comprobar si la ronda objetivo ya cerró mientras tanto.
      const targetRoundCode = lockedRoundForConfirm?.publicCode;
      if (
        targetRoundCode &&
        statusRes.activeRound?.publicCode !== targetRoundCode
      ) {
        setLostConnectionKey(null);
        setBetError(
          `La ronda ${targetRoundCode} cerró sin aceptar tu jugada. No se descontaron monedas.`,
        );
        await loadTableStatus();
        return;
      }

      setLostConnectionKey(null);
      toast.info(
        'La jugada no se había procesado aún. Puedes confirmar el envío ahora.',
      );
    } catch (err: any) {
      setBetError(
        err?.message ||
        'Aún no se pudo verificar la conexión. Intenta verificar nuevamente.',
      );
    } finally {
      setIsVerifyingLostBet(false);
    }
  };

  const handleConfirmBet = async () => {
    if (!lockedRoundForConfirm || isSubmittingBet || isVerifyingLostBet) return;

    setIsSubmittingBet(true);
    setBetError(null);

    try {
      const res = await apiRequest<{
        idempotentReplay: boolean;
        ticket: PlayerTicketItem;
      }>('/table/bets', {
        method: 'POST',
        body: JSON.stringify({
          roundPublicId: lockedRoundForConfirm.publicCode,
          chosenNumber: selectedNumber,
          amount: parsedBetAmount,
          idempotencyKey: betIdempotencyKey,
        }),
      });

      setIssuedTicket(res.ticket);
      setConfirmOpen(false);
      setLostConnectionKey(null);
      toast.success(
        `Ticket ${res.ticket.ticketCode} emitido al número ${res.ticket.chosenNumber}`,
      );
      window.dispatchEvent(new CustomEvent('bolita:tickets-updated'));
      await Promise.all([refreshSession(), loadTableStatus(), loadMyTickets()]);
    } catch (err: any) {
      if (err instanceof ApiError && err.code === 'NETWORK_ERROR') {
        setLostConnectionKey(betIdempotencyKey);
        // Intentar verificación automática inmediata
        await handleVerifyLostBet(betIdempotencyKey);
      } else if (err instanceof ApiError && err.code === 'ROUND_CLOSED') {
        setBetError(
          err.message ||
          `La ronda ${lockedRoundForConfirm.publicCode} cerró sin aceptar la jugada. No se descontaron monedas.`,
        );
        await loadTableStatus();
      } else if (
        err instanceof ApiError &&
        (err.code === 'NUMBER_LIMIT_REACHED' || err.code === 'NUMBER_LIMIT_EXCEEDED')
      ) {
        setBetError(err.message);
        toast.error(err.message);
        await loadTableStatus();
      } else {
        setBetError(err?.message || 'No se pudo registrar la jugada.');
      }
    } finally {
      setIsSubmittingBet(false);
    }
  };

  const copyTextToClipboard = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado`, { description: text });
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast.success(`${label} copiado`, { description: text });
    }
  };

  const openVerifier = (target: RoundVerificationTarget) => {
    setVerifierTarget(target);
    setVerifierOpen(true);
  };

  const latestRevealed = tableState?.latestRevealedRound ?? null;

  const myTicketsForLatestRevealed = useMemo(() => {
    if (!latestRevealed) return [];
    return myTickets.filter(
      (t) => t.roundPublicId === latestRevealed.publicCode,
    );
  }, [latestRevealed, myTickets]);

  // Se considera giro en vivo reciente si fue revelado hace menos de 45 segundos
  const isRecentSpin = useMemo(() => {
    if (!latestRevealed?.revealedAt) return false;
    const revMs = new Date(latestRevealed.revealedAt).getTime();
    if (Number.isNaN(revMs)) return false;
    const nowMs = Date.now() + serverOffsetMs;
    return nowMs - revMs < 45_000;
  }, [latestRevealed?.revealedAt, serverOffsetMs]);

  if (!user) return null;

  return (
    <div className="space-y-4">
      {/* Cabecera superior de la Mesa: Ronda, Cuenta regresiva, Saldo disponible y conmutadores */}
      <section
        aria-label="Estado de la ronda activa y saldo disponible"
        className="casino-card-emerald p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-amber-400/50 bg-amber-400/15 text-amber-400 shadow-[0_0_12px_rgba(251,191,36,0.25)]">
              <CircleDot className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div>
              <span className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
                Ronda abierta actual · 1 al 100
              </span>
              <span
                data-testid="table-active-round-code"
                className="text-sm font-black text-amber-400 tabular-nums"
              >
                {activeRound
                  ? `Ronda ${activeRound.publicCode}`
                  : isLoadingTable
                    ? 'Sincronizando ronda...'
                    : 'Apuestas cerradas'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewMode('MESA')}
              data-testid="btn-switch-mesa"
              className={`min-h-[38px] rounded-xl px-3 py-1.5 text-xs font-black transition-all ${viewMode === 'MESA'
                ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-[#050C1B] border border-amber-200 shadow-[0_0_14px_rgba(251,191,36,0.35)]'
                : 'bg-[#081326] text-slate-300 border border-slate-500/35 hover:text-white'
                }`}
            >
              Apostar
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('TICKETS');
                loadMyTickets();
              }}
              data-testid="btn-switch-my-tickets"
              className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-black transition-all ${viewMode === 'TICKETS'
                ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-[#050C1B] border border-amber-200 shadow-[0_0_14px_rgba(251,191,36,0.35)]'
                : 'bg-[#081326] text-slate-300 border border-slate-500/35 hover:text-white'
                }`}
            >
              <TicketIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Mis tickets ({myTickets.length})</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('HISTORIAL');
                loadRoundsHistory();
              }}
              data-testid="btn-switch-history"
              className={`inline-flex min-h-[38px] items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-black transition-all ${viewMode === 'HISTORIAL'
                ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-[#050C1B] border border-amber-200 shadow-[0_0_14px_rgba(251,191,36,0.35)]'
                : 'bg-[#081326] text-slate-300 border border-slate-500/35 hover:text-white'
                }`}
            >
              <HistoryIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Resultados</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchModalQuery(activeRound?.publicCode || '');
                setSearchModalOpen(true);
              }}
              data-testid="btn-open-search-modal"
              className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-emerald-400/45 bg-[#081326] px-2.5 py-1.5 text-xs font-black text-emerald-300 hover:bg-emerald-500/15 cursor-pointer transition-all"
            >
              <Search className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>Buscar / Verificar</span>
            </button>
          </div>
        </div>

        {/* Franja de Cuenta Regresiva del servidor y Saldo Disponible */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-xl border border-amber-400/35 bg-[#071226]/95 px-3 py-2.5">
            <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
              <Clock className="h-3 w-3 text-amber-400" aria-hidden="true" />
              <span>{remainingSecs <= 60 ? 'Giro de ruleta en' : 'Cierre de apuestas'}</span>
            </span>
            <span
              data-testid="table-countdown"
              className={`mt-0.5 block text-xl font-black tabular-nums ${remainingSecs <= 60 ? 'text-amber-400 animate-pulse' : 'text-white'
                }`}
            >
              {activeRound
                ? remainingSecs <= 60
                  ? `00:${String(remainingSecs).padStart(2, '0')}`
                  : formatCountdownMMSS(remainingSecs - 60)
                : '00:00'}
            </span>
            <span className="block text-[10px] font-bold text-slate-400 tabular-nums">
              {remainingSecs <= 60
                ? '⛔ Apuestas cerradas · Sorteo en vivo'
                : 'Apuestas abiertas (Cierre min. 59)'}
            </span>
          </div>

          <div className="rounded-xl border border-emerald-400/35 bg-[#071226]/95 px-3 py-2.5">
            <span className="flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider text-slate-300">
              <Coins className="h-3 w-3 text-emerald-400" aria-hidden="true" />
              <span>Disponible</span>
            </span>
            <span
              data-testid="table-available-balance"
              className="mt-0.5 block text-xl font-black text-emerald-400 tabular-nums"
            >
              {user.balance} <span className="text-xs font-bold text-slate-300">monedas</span>
            </span>
          </div>
        </div>

        {/* Código Criptográfico SHA-256 publicado antes de abrir las apuestas */}
        {activeRound && (
          <div className="rounded-2xl border border-emerald-400/35 bg-[#071226]/95 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-black text-white">
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>Código Criptográfico del Sorteo (SHA-256)</span>
              </span>
              <button
                type="button"
                onClick={() =>
                  copyTextToClipboard(
                    activeRound.commitmentHash,
                    'Código SHA-256 del sorteo',
                  )
                }
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-extrabold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Copiar código</span>
              </button>
            </div>
            <p className="text-[11px] font-medium leading-relaxed text-slate-300">
              El número ganador ya fue elegido con generador seguro y sellado en este código antes de recibir apuestas. Al terminar la hora, se revelará la palabra secreta para que compruebes que el número no cambió.
            </p>
            <div
              data-testid="table-commitment-hash"
              className="break-all rounded-lg border border-slate-600/40 bg-[#040A17] p-2 font-mono text-[10px] font-extrabold text-amber-300"
            >
              {activeRound.commitmentHash}
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={() => {
                  setSearchModalQuery(activeRound.publicCode);
                  setSearchModalOpen(true);
                }}
                className="btn-emerald-3d inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-xl px-3 py-1.5 text-xs cursor-pointer"
              >
                <Search className="h-3.5 w-3.5" />
                <span>Buscar o Verificar Número Ganador con ID / Hash</span>
              </button>
            </div>
          </div>
        )}

        {/* Aviso de ronda anterior cerrada pendiente de resultado */}
        {tableState?.previousClosedRound && (
          <div className="rounded-xl border border-amber-400/45 bg-amber-400/10 px-3 py-2 text-[11px] font-bold text-amber-200">
            <span className="inline-block rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-black uppercase text-[#050C1B] mr-1.5">
              Apuestas cerradas
            </span>
            Ronda{' '}
            <strong className="tabular-nums text-white">
              {tableState.previousClosedRound.publicCode}
            </strong>
            :{' '}
            <span data-testid="previous-round-status">
              {tableState.previousClosedRound.statusLabel}
            </span>
          </div>
        )}

        {/* Aviso si ocurriera una incidencia criptográfica */}
        {tableState?.incident && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-400/50 bg-rose-500/15 p-3 text-xs font-bold text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{tableState.incident.reason}</span>
          </div>
        )}
      </section>

      {/* Ruleta en vivo: SOLO se muestra en la mesa cuando está girando en vivo o recién finalizada (<45s) o en los 10s finales del sorteo */}
      {viewMode === 'MESA' &&
        latestRevealed &&
        latestRevealed.revealedWinningNumber !== null &&
        latestRevealed.revealedSecretHex !== null &&
        (isRecentSpin || remainingSecs <= 10) && (
          <LiveRouletteWheel
            round={latestRevealed}
            serverOffsetMs={serverOffsetMs}
            myTicketsForRound={myTicketsForLatestRevealed}
            allowManualReplay={false}
            onVerifyClick={() =>
              openVerifier({
                roundCode: latestRevealed.publicCode,
                formatVersion: latestRevealed.formatVersion,
                commitmentHash: latestRevealed.commitmentHash,
                winningNumber: latestRevealed.revealedWinningNumber!,
                secretHex: latestRevealed.revealedSecretHex!,
                revealedAt: latestRevealed.revealedAt,
              })
            }
          />
        )}

      {/* Si la ruleta en vivo ya terminó hace rato y estamos en período de apuestas: tarjeta resumen limpia y compacta */}
      {viewMode === 'MESA' &&
        latestRevealed &&
        latestRevealed.revealedWinningNumber !== null &&
        !isRecentSpin &&
        remainingSecs > 10 && (
          <div className="flex items-center justify-between rounded-2xl border border-amber-400/40 bg-[#0A162D]/95 p-3 shadow-[0_0_16px_rgba(251,191,36,0.12)]">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-amber-200 bg-gradient-to-b from-amber-300 to-amber-500 text-sm font-black text-[#050C1B] tabular-nums shadow-[0_0_10px_rgba(251,191,36,0.4)]">
                #{latestRevealed.revealedWinningNumber}
              </span>
              <div>
                <span className="block text-xs font-black text-white">
                  Último Ganador: #{latestRevealed.revealedWinningNumber} (Ronda {latestRevealed.publicCode})
                </span>
                <span className="block text-[10px] font-bold text-slate-400">
                  Sorteo sellado antes de apostar · Verificado por SHA-256
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setViewMode('HISTORIAL');
                loadRoundsHistory();
              }}
              className="inline-flex items-center gap-1 text-xs font-black text-amber-400 hover:text-amber-300 cursor-pointer"
            >
              <span>Ver en historial</span>
              <span>→</span>
            </button>
          </div>
        )}

      {/* Banner de Ticket recién emitido con código y acceso directo a "Mis tickets" */}
      {issuedTicket && (
        <section
          role="status"
          data-testid="issued-ticket-banner"
          className="casino-card-emerald p-4 space-y-2.5 border-emerald-400/70"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2
                className="h-5 w-5 shrink-0 text-emerald-400"
                aria-hidden="true"
              />
              <div>
                <h2 className="text-sm font-black text-white">
                  ¡Jugada aceptada! Ticket{' '}
                  <span
                    data-testid="issued-ticket-code"
                    className="text-amber-400 tabular-nums"
                  >
                    {issuedTicket.ticketCode}
                  </span>
                </h2>
                <p className="text-xs font-bold text-slate-300 tabular-nums">
                  Ronda {issuedTicket.roundPublicId} · Número{' '}
                  <strong className="text-amber-300">
                    {issuedTicket.chosenNumber}
                  </strong>{' '}
                  · Importe:{' '}
                  <strong className="text-white">
                    {issuedTicket.amount} monedas
                  </strong>
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setIssuedTicket(null)}
              className="text-xs font-extrabold text-slate-400 hover:text-white"
            >
              Cerrar
            </button>
          </div>

          <div className="rounded-xl border border-emerald-400/30 bg-[#050C1B]/80 px-3 py-2 text-xs font-bold text-slate-200 tabular-nums">
            Premio total posible ({issuedTicket.multiplier}x1):{' '}
            <strong
              data-testid="issued-ticket-payout"
              className="text-emerald-400 text-sm font-black"
            >
              {issuedTicket.possiblePayout} monedas
            </strong>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                copyTextToClipboard(
                  issuedTicket.ticketCode,
                  'Código de ticket',
                )
              }
            >
              <Copy className="h-3.5 w-3.5 text-amber-400" />
              <span>Copiar código</span>
            </Button>

            <Button
              type="button"
              variant="gold"
              size="sm"
              onClick={() => {
                setViewMode('TICKETS');
                loadMyTickets();
              }}
              data-testid="btn-goto-my-tickets"
            >
              <TicketIcon className="h-3.5 w-3.5" />
              <span>Mis tickets</span>
            </Button>
          </div>
        </section>
      )}

      {/* ==================== VISTA 1: SELECTOR DE NÚMERO Y APUESTA (ESTILO IMAGEN 4) ==================== */}
      {viewMode === 'MESA' && (
        <section
          aria-label="Selector de número del 1 al 100 y formulario de apuesta"
          className="casino-card-gold p-4 space-y-4"
        >
          {/* Indicador permanente del número seleccionado + buscador rápido "Ir al número" */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div
                data-testid="selected-number-badge"
                className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-2xl border-2 border-amber-200 bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 text-[#050C1B] shadow-[0_0_18px_rgba(251,191,36,0.45)]"
              >
                <span className="text-[9px] font-black uppercase leading-none tracking-tight">
                  Elegido
                </span>
                <span className="text-xl font-black leading-tight tabular-nums">
                  {selectedNumber}
                </span>
              </div>
              <div>
                <h1 className="text-sm font-black text-white">
                  Número seleccionado:{' '}
                  <span className="text-amber-400 tabular-nums text-base">
                    #{selectedNumber}
                  </span>
                </h1>
                <p className="text-xs font-semibold text-slate-300">
                  Pago total <strong className="text-emerald-400">{multiplier} por 1</strong> · Elige por rango o escribe el número
                </p>
              </div>
            </div>

            {/* Formulario compacto "Ir al número" */}
            <form onSubmit={handleJumpToNumber} className="flex gap-1.5 w-full sm:w-auto">
              <label htmlFor="jump-to-number-input" className="sr-only">
                Ir al número (1 al 100)
              </label>
              <Input
                id="jump-to-number-input"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="Ir al # (1-100)"
                value={jumpInput}
                onChange={(e) => setJumpInput(e.target.value)}
                className="h-11 flex-1 sm:w-32 text-xs font-extrabold tabular-nums"
              />
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                className="shrink-0 border-[#FFC83D]/55"
              >
                <Hash className="h-3.5 w-3.5 text-[#FFC83D]" />
                <span>Ir</span>
              </Button>
            </form>
          </div>

          {jumpError && (
            <p role="alert" className="text-xs font-bold text-rose-400">
              {jumpError}
            </p>
          )}

          {/* Pestañas de rangos de 20 números */}
          <div>
            <span className="mb-2 block text-[11px] font-black uppercase tracking-wider text-slate-200 text-center">
              Rangos de números
            </span>
            <div className="grid grid-cols-5 gap-1 sm:gap-1.5">
              {NUMBER_RANGES.map((range, idx) => {
                const isRangeActive = idx === activeRangeIndex;
                const containsSelected =
                  selectedNumber >= range.min && selectedNumber <= range.max;
                return (
                  <button
                    key={range.label}
                    type="button"
                    onClick={() => setActiveRangeIndex(idx)}
                    className={`min-h-[44px] rounded-xl border px-0.5 py-1.5 text-[11px] sm:text-xs font-black tabular-nums transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC83D] ${isRangeActive
                      ? 'border-[#16E69A] bg-gradient-to-b from-[#16E69A]/35 via-[#16E69A]/20 to-[#0B3A3B]/60 text-white shadow-[0_0_18px_rgba(22,230,154,0.45)]'
                      : containsSelected
                        ? 'border-[#FFC83D]/75 bg-gradient-to-b from-[#FFC83D]/20 to-[#0B2352]/90 text-[#FFC83D]'
                        : 'border-[#3B69B0]/40 bg-gradient-to-b from-[#10306C]/90 to-[#07183B]/90 text-slate-200 hover:border-[#FFC83D]/60 hover:text-white'
                      }`}
                  >
                    {range.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cuadrícula de 20 números cómoda a 320px / 360px / 430px */}
          <div
            role="group"
            aria-label={`Números del ${currentRange.min} al ${currentRange.max}`}
            className="grid grid-cols-5 gap-1.5 sm:gap-2"
          >
            {numbersInActiveRange.map((num) => {
              const isSelected = num === selectedNumber;
              const isSaturated = Boolean(tableState?.saturatedNumbers?.includes(num));
              return (
                <button
                  key={num}
                  type="button"
                  onClick={() => {
                    setSelectedNumber(num);
                    if (isSaturated) {
                      toast.error(
                        `El número #${num} ha alcanzado el límite máximo de apuestas para esta ronda. Por favor elige otro número.`,
                      );
                    }
                  }}
                  aria-pressed={isSelected}
                  data-testid={`num-btn-${num}`}
                  className={`relative flex min-h-[48px] sm:min-h-[52px] flex-col items-center justify-center rounded-xl text-sm font-black tabular-nums transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFC83D] ${
                    isSelected
                      ? isSaturated
                        ? 'border-2 border-rose-500 bg-gradient-to-b from-rose-600 to-rose-900 text-white shadow-[0_0_18px_rgba(244,63,94,0.6)]'
                        : 'btn-gold-polished shadow-[0_0_22px_rgba(255,200,61,0.58)]'
                      : isSaturated
                      ? 'border border-rose-500/60 border-b-2 border-b-rose-950 bg-gradient-to-b from-rose-950/70 to-[#0A162D] text-rose-300 hover:border-rose-400 active:translate-y-[1px]'
                      : 'border border-[#3B69B0]/40 border-b-2 border-b-[#020817] bg-gradient-to-b from-[#112F68]/95 to-[#081A3D]/95 text-white hover:border-[#FFC83D]/65 active:translate-y-[1px]'
                  }`}
                >
                  <span className="flex items-center gap-0.5 leading-none">
                    {isSelected && !isSaturated && (
                      <Check
                        className="h-3.5 w-3.5 stroke-[3] text-[#030B1B]"
                        aria-hidden="true"
                      />
                    )}
                    {isSaturated && (
                      <span className="text-[10px] mr-0.5" aria-hidden="true">
                        🚫
                      </span>
                    )}
                    <span>{num}</span>
                  </span>
                  {isSelected && !isSaturated && (
                    <span className="mt-0.5 text-[8px] sm:text-[9px] font-black uppercase tracking-tighter text-[#030B1B]">
                      Elegido
                    </span>
                  )}
                  {isSaturated && (
                    <span
                      className={`mt-0.5 text-[7px] sm:text-[8px] font-black uppercase tracking-tighter ${
                        isSelected ? 'text-white' : 'text-rose-400'
                      }`}
                    >
                      Lleno
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Formulario de importe y vista previa de pago 80 por 1 */}
          <form
            onSubmit={handleOpenConfirmSheet}
            noValidate
            className="space-y-3 border-t border-white/10 pt-3.5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="bet-amount-input"
                    className="flex items-center gap-1.5 text-xs font-extrabold text-white"
                  >
                    <Coins className="h-3.5 w-3.5 text-[#FFC83D] shrink-0" />
                    <span>Importe a apostar</span>
                  </label>
                  <span className="text-[11px] font-extrabold text-[#16E69A] tabular-nums shrink-0">
                    Disp: {user.balance}
                  </span>
                </div>
                <Input
                  id="bet-amount-input"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  placeholder="Ej: 10"
                  value={betAmountInput}
                  onChange={(e) => {
                    setBetAmountInput(e.target.value);
                    if (betError) setBetError(null);
                  }}
                  className="font-black text-base tabular-nums"
                />

                {/* Botones rápidos de importe >= 44px */}
                <div className="mt-2 grid grid-cols-5 gap-1.5">
                  {[5, 10, 25, 50, 100].map((qty) => (
                    <button
                      key={qty}
                      type="button"
                      onClick={() => {
                        setBetAmountInput(String(qty));
                        setBetError(null);
                      }}
                      className={`min-h-[44px] rounded-xl border px-1 py-1 text-xs font-black tabular-nums transition-all active:translate-y-[1px] ${betAmountInput === String(qty)
                        ? 'border-[#FFC83D] bg-[#FFC83D]/20 text-[#FFC83D] shadow-[0_0_12px_rgba(255,200,61,0.28)]'
                        : 'border-[#FFC83D]/35 bg-[#071530]/95 text-white hover:border-[#FFC83D]/70'
                        }`}
                    >
                      {qty}
                    </button>
                  ))}
                </div>
              </div>

              {/* Resumen inmediato del premio 80 por 1 */}
              <div className="flex flex-col justify-center rounded-2xl border border-[#16E69A]/45 bg-[#061830]/90 p-3.5 space-y-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-200">
                  Pago total ({multiplier} por 1)
                </span>
                <p
                  data-testid="bet-payout-preview"
                  className="text-sm font-extrabold text-[#16E69A] leading-snug tabular-nums"
                >
                  Si aciertas, se acreditarán{' '}
                  <span className="text-base text-[#FFC83D] font-black underline decoration-[#FFC83D]/70 decoration-2">
                    {possiblePayout} monedas
                  </span>
                </p>
                <p className="text-[11px] font-bold text-slate-300 tabular-nums">
                  Saldo disponible que quedará: <strong className="text-white">{resultingBalance}</strong> monedas
                </p>
              </div>
            </div>

            {betError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3 text-xs font-bold text-rose-200"
              >
                {betError}
              </div>
            )}

            <Button
              type="submit"
              variant={tableState?.saturatedNumbers?.includes(selectedNumber) ? 'danger' : 'gold'}
              size="full"
              disabled={!activeRound || remainingSecs <= 60}
              data-testid="btn-open-bet-confirm"
            >
              <span>
                {remainingSecs <= 60
                  ? '🔒 Apuestas cerradas (Minuto 59) · Ruleta por girar'
                  : tableState?.saturatedNumbers?.includes(selectedNumber)
                  ? `🚫 Número #${selectedNumber} llegó al límite (Elige otro)`
                  : `Revisar jugada: ${parsedBetAmount || 0} monedas al #${selectedNumber}`}
              </span>
            </Button>
          </form>
        </section>
      )}

      {/* ==================== VISTA 2: MIS TICKETS ==================== */}
      {viewMode === 'TICKETS' && (
        <section
          aria-label="Mis tickets emitidos"
          className="casino-card overflow-hidden p-3.5 sm:p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h1 className="text-base font-extrabold text-petrol">
                Mis tickets ({myTickets.length})
              </h1>
              <p className="text-xs font-medium text-petrol-muted">
                Cada ticket conserva el código, la ronda, el multiplicador y la
                huella SHA-256 original.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={loadMyTickets}
              disabled={isLoadingTickets}
              className="shrink-0"
            >
              <RefreshCw
                className={`h-4 w-4 text-forest ${isLoadingTickets ? 'animate-spin' : ''}`}
              />
              <span>Actualizar</span>
            </Button>
          </div>

          {isLoadingTickets ? (
            <div className="py-8 text-center text-xs font-bold text-petrol-muted">
              Cargando tus tickets...
            </div>
          ) : myTickets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center space-y-2">
              <p className="text-xs font-extrabold text-petrol">
                Todavía no tienes tickets emitidos
              </p>
              <p className="text-[11px] font-medium text-petrol-muted">
                Elige un número del 1 al 100 en la mesa activa para recibir tu
                primer ticket verificable.
              </p>
              <Button
                type="button"
                variant="default"
                size="sm"
                onClick={() => setViewMode('MESA')}
              >
                Ir a la mesa
              </Button>
            </div>
          ) : (
            <>
              <div className="space-y-2.5">
                {paginatedTickets.map((t) => {
                const isWinner = t.status === 'GANADOR';
                const isNoPrize = t.status === 'SIN_PREMIO';
                const canVerifyRound =
                  t.revealedWinningNumber !== null &&
                  t.revealedSecretHex !== null;

                return (
                  <article
                    key={t.id}
                    data-testid={`my-ticket-${t.ticketCode}`}
                    className={`overflow-hidden rounded-2xl border p-3 space-y-2.5 ${isWinner
                      ? 'border-2 border-forest bg-mint-soft'
                      : 'border-ivory-border bg-ivory'
                      }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-xl border border-forest bg-gold px-2.5 py-1 text-sm font-black text-petrol-deep tabular-nums">
                          #{t.chosenNumber}
                        </span>
                        <div>
                          <span className="block text-sm font-extrabold text-forest tabular-nums">
                            {t.ticketCode}
                          </span>
                          <span className="block text-[11px] font-bold text-petrol-muted tabular-nums">
                            Ronda {t.roundPublicId} · {formatDateTime(t.acceptedAt)}
                          </span>
                        </div>
                      </div>

                      <span
                        data-testid={`ticket-status-${t.ticketCode}`}
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold ${isWinner
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                          : isNoPrize
                            ? 'border-slate-500/40 bg-[#050C1B] text-slate-400'
                            : 'border-amber-400/50 bg-amber-400/15 text-amber-300'
                          }`}
                      >
                        {t.statusLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-[#071226]/95 p-2.5 text-xs tabular-nums">
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                          Importe apostado
                        </span>
                        <strong className="text-sm font-extrabold text-petrol">
                          {t.amount} monedas
                        </strong>
                      </div>
                      <div>
                        <span className="block text-[10px] font-bold uppercase text-petrol-muted">
                          {isWinner
                            ? `Premio acreditado (${t.multiplier}x1)`
                            : isNoPrize
                              ? 'Importe acreditado'
                              : `Premio posible (${t.multiplier}x1)`}
                        </span>
                        <strong
                          data-testid={`ticket-credited-${t.ticketCode}`}
                          className={`text-sm font-extrabold ${isWinner
                            ? 'text-forest'
                            : isNoPrize
                              ? 'text-petrol-muted'
                              : 'text-forest'
                            }`}
                        >
                          {isWinner
                            ? `+${t.creditedPayout} monedas`
                            : isNoPrize
                              ? '0 monedas'
                              : `${t.possiblePayout} monedas`}
                        </strong>
                      </div>
                    </div>

                    {/* Detalle de resultado de ronda y referencia del movimiento de premio */}
                    {t.revealedWinningNumber !== null && (
                      <div
                        className={`flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs tabular-nums ${isWinner
                          ? 'border border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                          : 'border border-white/10 bg-[#071226]/90 text-slate-200'
                          }`}
                      >
                        <div className="flex items-center gap-1.5 font-extrabold">
                          {isWinner && (
                            <Award
                              className="h-4 w-4 text-gold-dark shrink-0"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            Ganador oficial:{' '}
                            <strong className="text-petrol">
                              #{t.revealedWinningNumber}
                            </strong>
                          </span>
                        </div>
                        {t.payoutReference && (
                          <span
                            data-testid={`ticket-payout-ref-${t.ticketCode}`}
                            className="text-[11px] font-bold text-petrol-muted"
                          >
                            Ref. premio: <strong>{t.payoutReference}</strong>
                          </span>
                        )}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-petrol-muted">
                      <span className="min-w-0 flex-1 truncate font-mono">
                        Huella: {t.commitmentHash}
                      </span>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            copyTextToClipboard(
                              t.commitmentHash,
                              `Huella del ticket ${t.ticketCode}`,
                            )
                          }
                          className="font-extrabold text-petrol-muted hover:text-petrol hover:underline"
                        >
                          Copiar huella
                        </button>
                        {canVerifyRound && (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              openVerifier({
                                roundCode: t.roundPublicId,
                                formatVersion: t.formatVersion,
                                commitmentHash: t.commitmentHash,
                                winningNumber: t.revealedWinningNumber!,
                                secretHex: t.revealedSecretHex!,
                                revealedAt: t.resolvedAt,
                                ticketCode: t.ticketCode,
                                chosenNumber: t.chosenNumber,
                              })
                            }
                            data-testid={`btn-verify-ticket-${t.ticketCode}`}
                          >
                            <ShieldCheck className="h-3.5 w-3.5 text-forest" />
                            <span>Verificar ronda</span>
                          </Button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <Pagination
              currentPage={ticketsPage}
              totalItems={myTickets.length}
              pageSize={TICKETS_PER_PAGE}
              onPageChange={setTicketsPage}
              itemName="tickets"
              className="mt-1"
            />
          </>
        )}
      </section>
    )}

      {/* ==================== VISTA 3: HISTORIAL PÚBLICO DE RESULTADOS ==================== */}
      {viewMode === 'HISTORIAL' && (
        <section
          aria-label="Historial público de resultados de rondas"
          className="casino-card overflow-hidden p-3.5 sm:p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h1 className="text-base font-extrabold text-petrol">
                Historial de Resultados por Hora
              </h1>
              <p className="text-xs font-medium text-petrol-muted">
                Resultados oficiales con hora de EE.UU. y lista real de ganadores.
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={loadRoundsHistory}
              disabled={isLoadingHistory}
              className="shrink-0"
            >
              <RefreshCw
                className={`h-4 w-4 text-forest ${isLoadingHistory ? 'animate-spin' : ''
                  }`}
              />
              <span>Actualizar</span>
            </Button>
          </div>

          {/* Filtros por Hora y Búsqueda */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 pb-1">
            <div className="flex items-center gap-1.5 rounded-xl border border-ivory-border bg-ivory px-3 py-1.5">
              <Clock className="h-4 w-4 text-petrol-muted shrink-0" />
              <div className="min-w-0 flex-1">
                <label htmlFor="history-hour-select" className="block text-[10px] font-bold text-petrol-muted">
                  Filtrar por hora (EE.UU.)
                </label>
                <select
                  id="history-hour-select"
                  value={historyFilterHour}
                  onChange={(e) => {
                    setHistoryFilterHour(e.target.value);
                    setHistoryPage(1);
                  }}
                  className="w-full bg-transparent text-xs font-extrabold text-petrol outline-none cursor-pointer"
                >
                  <option value="TODAS">Todas las horas</option>
                  {Array.from(
                    new Set(
                      roundsHistory.map((r) => {
                        const d = new Date(r.closesAt || r.revealedAt || '');
                        return d.toLocaleTimeString('en-US', {
                          timeZone: 'America/New_York',
                          hour: 'numeric',
                          hour12: true,
                        });
                      }),
                    ),
                  ).map((hourLabel) => (
                    <option key={hourLabel} value={hourLabel}>
                      {hourLabel} (Hora EE.UU.)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex items-center gap-1.5 rounded-xl border border-ivory-border bg-ivory px-3 py-1.5">
              <Hash className="h-4 w-4 text-petrol-muted shrink-0" />
              <div className="min-w-0 flex-1">
                <label htmlFor="history-search-input" className="block text-[10px] font-bold text-petrol-muted">
                  Buscar por número o ronda
                </label>
                <input
                  id="history-search-input"
                  type="text"
                  placeholder="Ej. 82 o RD-XXXX"
                  value={historyFilterSearch}
                  onChange={(e) => {
                    setHistoryFilterSearch(e.target.value);
                    setHistoryPage(1);
                  }}
                  className="w-full bg-transparent text-xs font-extrabold text-petrol outline-none placeholder:text-petrol-muted/60"
                />
              </div>
              {historyFilterSearch && (
                <button
                  type="button"
                  onClick={() => {
                    setHistoryFilterSearch('');
                    setHistoryPage(1);
                  }}
                  className="text-[10px] font-bold text-petrol-muted hover:text-petrol"
                >
                  Limpiar
                </button>
              )}
            </div>
          </div>

          {isLoadingHistory ? (
            <div className="py-8 text-center text-xs font-bold text-petrol-muted">
              Cargando historial de rondas...
            </div>
          ) : roundsHistory.length === 0 ? (
            <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-6 text-center space-y-1.5">
              <p className="text-xs font-extrabold text-petrol">
                Todavía no hay rondas liquidadas
              </p>
              <p className="text-[11px] font-medium text-petrol-muted">
                En cuanto cierre y se revele una ronda, su resultado oficial y
                su secreto SHA-256 aparecerán aquí.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-3">
                {paginatedHistory.map((r) => {
                  const opensEst = new Date(r.openedAt).toLocaleTimeString('en-US', {
                    timeZone: 'America/New_York',
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true,
                  });
                  const closesEst = new Date(r.closesAt).toLocaleTimeString('en-US', {
                    timeZone: 'America/New_York',
                    hour: 'numeric',
                    minute: '2-digit',
                    hour12: true,
                  });
                  const winnersTotal = r.winnersCount ?? (r.winners?.length || 0);

                  return (
                    <article
                      key={r.publicCode}
                      data-testid={`history-round-${r.publicCode}`}
                      className="overflow-hidden rounded-2xl border border-ivory-border bg-ivory p-3.5 space-y-2.5 shadow-sm"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-3">
                          <span
                            data-testid={`history-winner-${r.publicCode}`}
                            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-2 border-petrol bg-gold text-lg font-black text-petrol-deep tabular-nums shadow-sm"
                          >
                            #{r.revealedWinningNumber}
                          </span>
                          <div>
                            <span className="block text-sm font-extrabold text-petrol tabular-nums">
                              Ronda {r.publicCode}
                            </span>
                            <span className="block text-[11px] font-bold text-petrol-muted tabular-nums">
                              Horario: {opensEst} – {closesEst} (EE.UU.)
                            </span>
                          </div>
                        </div>

                        <div className="text-right">
                          <span
                            className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-black ${winnersTotal > 0
                              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                              : 'border-slate-500/40 bg-[#071226] text-slate-400'
                              }`}
                          >
                            {winnersTotal > 0
                              ? `🏆 ${winnersTotal} ganador${winnersTotal > 1 ? 'es' : ''}`
                              : '0 ganadores'}
                          </span>
                          {winnersTotal > 0 && r.creditedTotalPayout ? (
                            <span className="block text-[10px] font-extrabold text-forest tabular-nums">
                              {r.creditedTotalPayout} monedas pagadas
                            </span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ivory-border pt-2 text-[11px] text-petrol-muted">
                        <span className="min-w-0 flex-1 truncate font-mono text-[10px]">
                          SHA-256: {r.commitmentHash}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <Button
                            type="button"
                            variant="default"
                            size="sm"
                            onClick={() => setSelectedRoundDetail(r)}
                            className="h-8 text-xs font-bold"
                          >
                            <Award className="h-3.5 w-3.5" />
                            <span>Ver ganadores</span>
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() =>
                              openVerifier({
                                roundCode: r.publicCode,
                                formatVersion: r.formatVersion,
                                commitmentHash: r.commitmentHash,
                                winningNumber: r.revealedWinningNumber ?? 0,
                                secretHex: r.revealedSecretHex ?? '',
                                revealedAt: r.revealedAt,
                              })
                            }
                            data-testid={`btn-verify-history-${r.publicCode}`}
                            className="h-8 text-xs"
                          >
                            <ShieldCheck className="h-3.5 w-3.5 text-forest" />
                            <span>Verificar</span>
                          </Button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              <Pagination
                currentPage={historyPage}
                totalItems={filteredHistory.length}
                pageSize={HISTORY_PER_PAGE}
                onPageChange={setHistoryPage}
                itemName="rondas"
                className="mt-1"
              />
            </>
          )}

          {/* Diálogo Modal con la Lista Real de Ganadores de la Ronda */}
          <Dialog
            open={Boolean(selectedRoundDetail)}
            onOpenChange={(open) => {
              if (!open) setSelectedRoundDetail(null);
            }}
          >
            <DialogContent className="max-h-[90vh] overflow-y-auto">
              <DialogTitle>
                Detalles y Ganadores de Ronda {selectedRoundDetail?.publicCode}
              </DialogTitle>
              <DialogDescription>
                Información oficial registrada en la base de datos al cierre de la hora.
              </DialogDescription>

              {selectedRoundDetail && (
                <div className="space-y-3 pt-1">
                  {/* Ruleta interactiva oficial de la ronda histórica con botón para girar */}
                  {selectedRoundDetail.revealedWinningNumber !== null && (
                    <LiveRouletteWheel
                      round={{
                        publicCode: selectedRoundDetail.publicCode,
                        revealedWinningNumber:
                          selectedRoundDetail.revealedWinningNumber,
                        formatVersion: selectedRoundDetail.formatVersion,
                        commitmentHash: selectedRoundDetail.commitmentHash,
                        revealedAt: selectedRoundDetail.revealedAt,
                        spinDurationMs: 10_000,
                      }}
                      serverOffsetMs={serverOffsetMs}
                      allowManualReplay={true}
                      autoSpinOnMount={true}
                      myTicketsForRound={myTickets.filter(
                        (t) =>
                          t.roundPublicId === selectedRoundDetail.publicCode,
                      )}
                      onVerifyClick={() => {
                        setVerifierTarget({
                          roundCode: selectedRoundDetail.publicCode,
                          formatVersion: selectedRoundDetail.formatVersion,
                          commitmentHash: selectedRoundDetail.commitmentHash,
                          winningNumber:
                            selectedRoundDetail.revealedWinningNumber ?? 0,
                          secretHex: selectedRoundDetail.revealedSecretHex ?? '',
                          revealedAt: selectedRoundDetail.revealedAt,
                        });
                        setVerifierOpen(true);
                      }}
                    />
                  )}

                  <div className="flex items-center justify-between rounded-xl border border-ivory-border bg-ivory p-3">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border-2 border-petrol bg-gold text-base font-black text-petrol-deep tabular-nums">
                        #{selectedRoundDetail.revealedWinningNumber}
                      </span>
                      <div>
                        <span className="block text-xs font-extrabold text-petrol">
                          Número Ganador Oficial
                        </span>
                        <span className="block text-[11px] font-bold text-petrol-muted">
                          Cierre: {new Date(selectedRoundDetail.closesAt).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit', hour12: true })} (Hora EE.UU.)
                        </span>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="block text-xs font-extrabold text-forest tabular-nums">
                        {selectedRoundDetail.creditedTotalPayout ?? 0} monedas
                      </span>
                      <span className="block text-[10px] font-bold text-petrol-muted">
                        Total acreditado
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-petrol-muted mb-2">
                      Usuarios Ganadores ({selectedRoundDetail.winners?.length || 0})
                    </h3>

                    {selectedRoundDetail.winners && selectedRoundDetail.winners.length > 0 ? (
                      <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                        {selectedRoundDetail.winners.map((w, idx) => (
                          <div
                            key={idx}
                            className="flex items-center justify-between rounded-xl border border-white/10 bg-[#071226]/95 p-2.5 shadow-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="block text-xs font-extrabold text-petrol truncate">
                                {w.playerName}
                              </span>
                              <span className="block font-mono text-[10px] text-petrol-muted">
                                {w.playerPublicId} · Ticket {w.ticketCode}
                              </span>
                            </div>
                            <div className="text-right pl-2 shrink-0">
                              <span className="block text-xs font-black text-forest tabular-nums">
                                +{w.prize} monedas
                              </span>
                              <span className="block text-[10px] text-petrol-muted tabular-nums">
                                Jugó {w.amount}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-3.5 text-center text-xs font-bold text-petrol-muted">
                        Ningún jugador acertó el número #{selectedRoundDetail.revealedWinningNumber} en esta ronda.
                      </div>
                    )}
                  </div>

                  {/* Tus apuestas personales en esta ronda */}
                  <div className="border-t border-ivory-border pt-2.5">
                    <h3 className="text-xs font-black uppercase tracking-wider text-petrol-muted mb-2">
                      Tus apuestas en esta ronda
                    </h3>
                    {(() => {
                      const userRoundTickets = myTickets.filter(
                        (t) =>
                          t.roundPublicId === selectedRoundDetail.publicCode,
                      );
                      if (userRoundTickets.length > 0) {
                        return (
                          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                            {userRoundTickets.map((t) => {
                              const isWinner =
                                t.status === 'GANADOR' ||
                                t.chosenNumber === selectedRoundDetail.revealedWinningNumber;
                              return (
                                <div
                                  key={t.id}
                                  className={`flex items-center justify-between rounded-xl border p-2.5 text-xs ${isWinner
                                    ? 'border-emerald-400/50 bg-emerald-500/15'
                                    : 'border-white/10 bg-[#071226]/95'
                                    }`}
                                >
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg font-black text-xs ${isWinner
                                        ? 'bg-gold text-petrol-deep border border-petrol'
                                        : 'bg-ivory text-petrol border border-ivory-border'
                                        }`}
                                    >
                                      #{t.chosenNumber}
                                    </span>
                                    <div>
                                      <span className="block font-black text-petrol">
                                        {isWinner ? '🎉 ¡Acertaste!' : 'No premiado'}
                                      </span>
                                      <span className="block text-[10px] text-petrol-muted font-mono">
                                        Ticket {t.ticketCode} · Jugaste {t.amount} monedas
                                      </span>
                                    </div>
                                  </div>
                                  <div className="text-right">
                                    {isWinner ? (
                                      <span className="block font-black text-forest tabular-nums">
                                        +{t.creditedPayout} monedas
                                      </span>
                                    ) : (
                                      <span className="block font-bold text-petrol-muted tabular-nums">
                                        0 monedas
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      }
                      return (
                        <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-3 text-center text-xs font-bold text-petrol-muted">
                          Tú no realizaste apuestas en esta ronda.
                        </div>
                      );
                    })()}
                  </div>

                  <div className="rounded-xl border border-ivory-border bg-ivory p-2.5 text-[11px] space-y-1 font-mono text-petrol-muted break-all">
                    <span className="font-bold text-petrol block font-sans">Huella SHA-256 pre-apuestas:</span>
                    <span>{selectedRoundDetail.commitmentHash}</span>
                  </div>

                  {selectedRoundDetail.revealedWinningNumber !== null && (
                    <Button
                      type="button"
                      variant="default"
                      className="w-full gap-1.5 text-xs font-black"
                      onClick={() => {
                        setVerifierTarget({
                          roundCode: selectedRoundDetail.publicCode,
                          formatVersion: selectedRoundDetail.formatVersion,
                          commitmentHash: selectedRoundDetail.commitmentHash,
                          winningNumber: selectedRoundDetail.revealedWinningNumber ?? 0,
                          secretHex: selectedRoundDetail.revealedSecretHex ?? '',
                          revealedAt: selectedRoundDetail.revealedAt,
                        });
                        setVerifierOpen(true);
                      }}
                    >
                      <ShieldCheck className="h-4 w-4" />
                      <span>Verificar coincidencia SHA-256 en tu navegador</span>
                    </Button>
                  )}

                  <div className="flex justify-end pt-1">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setSelectedRoundDetail(null)}
                    >
                      Cerrar
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>
        </section>
      )}

      {/* Diálogo verificador SHA-256 en el navegador */}
      <RoundVerifierDialog
        open={verifierOpen}
        onOpenChange={setVerifierOpen}
        target={verifierTarget}
      />

      {/* Modal de búsqueda y verificación por ID de Ronda o Hash SHA-256 */}
      <RoundSearchModal
        open={searchModalOpen}
        onOpenChange={setSearchModalOpen}
        initialQuery={searchModalQuery}
        onOpenVerifier={(target) => {
          setVerifierTarget(target);
          setVerifierOpen(true);
        }}
      />

      {/* Hoja inferior (Bottom Sheet) para revisar y confirmar la jugada */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent data-testid="bet-confirmation-sheet">
          <DialogTitle>Confirmar tu jugada</DialogTitle>
          <DialogDescription>
            Revisa las condiciones de tu ticket antes de confirmar.
          </DialogDescription>

          {lockedRoundForConfirm && (
            <dl className="divide-y divide-ivory-border rounded-2xl border border-ivory-border bg-ivory px-4 py-2 text-xs">
              <div className="flex items-center justify-between py-2">
                <dt className="font-bold text-petrol-muted">Ronda</dt>
                <dd
                  data-testid="confirm-bet-round"
                  className="font-extrabold text-petrol tabular-nums"
                >
                  {lockedRoundForConfirm.publicCode}
                </dd>
              </div>

              <div className="flex items-center justify-between py-2">
                <dt className="font-bold text-petrol-muted">Número elegido</dt>
                <dd
                  data-testid="confirm-bet-number"
                  className="rounded-lg border border-petrol bg-gold px-2.5 py-0.5 text-sm font-black text-petrol-deep tabular-nums"
                >
                  #{selectedNumber}
                </dd>
              </div>

              <div className="flex items-center justify-between py-2">
                <dt className="font-bold text-petrol-muted">
                  Importe a descontar
                </dt>
                <dd
                  data-testid="confirm-bet-amount"
                  className="text-sm font-extrabold text-petrol tabular-nums"
                >
                  {parsedBetAmount} monedas
                </dd>
              </div>

              <div className="flex items-center justify-between py-2">
                <dt className="font-bold text-petrol-muted">
                  Saldo disponible que quedará
                </dt>
                <dd
                  data-testid="confirm-bet-remaining-balance"
                  className="font-extrabold text-petrol tabular-nums"
                >
                  {resultingBalance} monedas
                </dd>
              </div>

              <div className="flex items-center justify-between py-2.5">
                <dt className="font-extrabold text-petrol">
                  Premio total posible ({lockedRoundForConfirm.payoutMultiplier}x1)
                </dt>
                <dd
                  data-testid="confirm-bet-possible-payout"
                  className="text-sm font-extrabold text-forest tabular-nums"
                >
                  {parsedBetAmount * lockedRoundForConfirm.payoutMultiplier}{' '}
                  monedas
                </dd>
              </div>
            </dl>
          )}

          <div className="rounded-xl border border-mint-border bg-mint-soft p-3 text-xs font-extrabold text-forest tabular-nums">
            Si aciertas, se acreditarán {possiblePayout} monedas
          </div>

          {/* Estado "Verificando tu jugada" si hubo corte de red después de pulsar */}
          {(isVerifyingLostBet || lostConnectionKey) && (
            <div
              role="status"
              data-testid="verifying-bet-banner"
              className="rounded-xl border border-amber-400/50 bg-amber-400/15 p-3 text-xs text-amber-200 space-y-2"
            >
              <div className="flex items-center gap-2 font-extrabold">
                <Loader2
                  className={`h-4 w-4 text-amber-400 ${isVerifyingLostBet ? 'animate-spin' : ''
                    }`}
                />
                <span>Verificando tu jugada</span>
              </div>
              <p className="font-medium leading-relaxed">
                Se interrumpió la conexión al enviar. Estamos comprobando si tu
                ticket fue emitido antes de permitir otra confirmación.
              </p>
              {lostConnectionKey && !isVerifyingLostBet && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleVerifyLostBet(lostConnectionKey)}
                >
                  <RefreshCw className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Comprobar estado del ticket</span>
                </Button>
              )}
            </div>
          )}

          {betError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3 text-xs font-bold text-rose-200"
            >
              {betError}
            </div>
          )}

          {tableState?.saturatedNumbers?.includes(selectedNumber) && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/80 bg-rose-950/40 p-3 text-xs font-bold text-rose-200"
            >
              ⚠️ El número #{selectedNumber} ha alcanzado el límite máximo de apuestas en esta ronda. Por favor elige otro número.
            </div>
          )}

          <div className="flex items-start gap-2 text-[11px] font-medium text-petrol-muted">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-forest" />
            <span>
              Tu ticket quedará vinculado a la huella SHA-256 publicada al abrir
              la ronda.
            </span>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              disabled={isSubmittingBet || isVerifyingLostBet}
              onClick={() => setConfirmOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="default"
              disabled={
                isSubmittingBet ||
                isVerifyingLostBet ||
                Boolean(lostConnectionKey) ||
                Boolean(tableState?.saturatedNumbers?.includes(selectedNumber))
              }
              onClick={handleConfirmBet}
              data-testid="btn-confirm-bet-submit"
            >
              {isSubmittingBet ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Emitiendo ticket...</span>
                </>
              ) : (
                <>
                  <TicketIcon className="h-4 w-4" />
                  <span>
                    Apostar {parsedBetAmount} monedas al {selectedNumber}
                  </span>
                </>
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
