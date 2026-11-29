import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Ticket as TicketIcon,
} from 'lucide-react';
import { PlayerTicketItem, PublicRoundInfo } from '../lib/api';
import { Button } from './ui/Button';

export interface RouletteRoundTarget {
  publicCode: string;
  revealedWinningNumber: number | null;
  spinDurationMs?: number;
  spinStartedAt?: string | null;
  revealedAt?: string | null;
  formatVersion?: string;
  commitmentHash?: string;
}

interface LiveRouletteWheelProps {
  round: RouletteRoundTarget;
  serverOffsetMs?: number;
  myTicketsForRound?: PlayerTicketItem[];
  onVerifyClick?: () => void;
  allowManualReplay?: boolean;
  autoSpinOnMount?: boolean;
}

const WHEEL_SECTOR_COUNT = 12;

/**
 * Construye 12 sectores numerados alrededor de la rueda donde el sector 0
 * (situado bajo el puntero superior a 0°) contiene SIEMPRE el número ganador oficial
 * cuando la rueda completa su giro (`rotation % 360 === 0`).
 */
function buildWheelSectorsForWinner(winningNumber: number): number[] {
  const sectors: number[] = [];
  for (let i = 0; i < WHEEL_SECTOR_COUNT; i++) {
    // Sector 0 = winningNumber; los demás se distribuyen de 1 a 100 de forma determinista
    const num = ((winningNumber - 1 + i * 8) % 100) + 1;
    sectors.push(num);
  }
  return sectors;
}

export const LiveRouletteWheel: React.FC<LiveRouletteWheelProps> = ({
  round,
  serverOffsetMs = 0,
  myTicketsForRound = [],
  onVerifyClick,
  allowManualReplay = false,
  autoSpinOnMount = false,
}) => {
  const winningNumber = round.revealedWinningNumber ?? 0;
  const spinDurationMs = round.spinDurationMs || 10_000;
  const spinStartMs = useMemo(() => {
    if (round.spinStartedAt) {
      const parsed = new Date(round.spinStartedAt).getTime();
      if (!Number.isNaN(parsed)) return parsed;
    }
    if (round.revealedAt) {
      const parsed = new Date(round.revealedAt).getTime();
      if (!Number.isNaN(parsed)) return parsed;
    }
    return Date.now() + serverOffsetMs - spinDurationMs;
  }, [round.spinStartedAt, round.revealedAt, serverOffsetMs, spinDurationMs]);

  const [prefersReducedMotion, setPrefersReducedMotion] =
    useState<boolean>(false);
  const [manualReplayStartMs, setManualReplayStartMs] = useState<number | null>(
    () => (autoSpinOnMount ? Date.now() : null),
  );
  const [progress, setProgress] = useState<number>(autoSpinOnMount ? 0 : 1);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mql.matches);
    const listener = (e: MediaQueryListEvent) =>
      setPrefersReducedMotion(e.matches);
    mql.addEventListener('change', listener);
    return () => mql.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    if (prefersReducedMotion) {
      setProgress(1);
      return;
    }

    let rafId: number | null = null;

    const updateTick = () => {
      const nowMs =
        manualReplayStartMs !== null
          ? Date.now()
          : Date.now() + serverOffsetMs;
      const startRef =
        manualReplayStartMs !== null ? manualReplayStartMs : spinStartMs;
      const elapsed = Math.max(0, nowMs - startRef);
      const rawRatio = Math.min(1, elapsed / spinDurationMs);
      setProgress(rawRatio);

      if (rawRatio < 1) {
        rafId = window.requestAnimationFrame(updateTick);
      }
    };

    updateTick();

    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [
    spinStartMs,
    spinDurationMs,
    serverOffsetMs,
    manualReplayStartMs,
    prefersReducedMotion,
  ]);

  const sectors = useMemo(
    () => buildWheelSectorsForWinner(winningNumber),
    [winningNumber],
  );

  // Curva cubic ease-out: 5 vueltas completas (1800°) que aterrizan exactamente en 1800° (0° mod 360°),
  // donde el sector 0 con `winningNumber` queda exactamente bajo el indicador superior.
  const easeOutCubic = 1 - Math.pow(1 - progress, 3);
  const totalSpinsDeg = 5 * 360;
  const currentRotationDeg = prefersReducedMotion
    ? 0
    : (1 - easeOutCubic) * -totalSpinsDeg;

  const isSpinning = !prefersReducedMotion && progress < 1;

  // Número central visible: durante el giro muestra el sector que pasa bajo el indicador; al terminar muestra el ganador oficial
  const activeSectorIndex = isSpinning
    ? Math.floor(((progress * 15) % 1) * WHEEL_SECTOR_COUNT)
    : 0;
  const displayedCenterNumber = isSpinning
    ? sectors[activeSectorIndex]
    : winningNumber;

  const winningTickets = myTicketsForRound.filter(
    (t) => t.status === 'GANADOR',
  );
  const totalWonInRound = winningTickets.reduce(
    (acc, t) => acc + t.creditedPayout,
    0,
  );

  return (
    <section
      aria-label={`Resultado oficial de la Ronda ${round.publicCode}`}
      data-testid="live-roulette-card"
      className="rounded-3xl border-2 border-gold-edge/60 bg-gradient-to-b from-gold-light/55 via-white to-white p-4 shadow-card space-y-3.5"
    >
      {/* Encabezado que distingue claramente la ronda terminada de la ronda abierta */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory-border pb-2.5">
        <div>
          <span className="inline-flex items-center gap-1 rounded-full border border-gold-edge/40 bg-gold-light px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-petrol-deep">
            <Sparkles className="h-3 w-3 text-gold-dark" aria-hidden="true" />
            <span>
              {isSpinning
                ? 'Apuestas cerradas · Ruleta en giro'
                : 'Ronda finalizada · Resultado oficial'}
            </span>
          </span>
          <h2
            data-testid="roulette-round-code"
            className="mt-1 text-base font-extrabold text-petrol tabular-nums"
          >
            Ronda {round.publicCode}
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          {allowManualReplay && !prefersReducedMotion && (
            <button
              type="button"
              disabled={isSpinning}
              onClick={() => {
                setProgress(0);
                setManualReplayStartMs(Date.now());
              }}
              title="Girar ruleta para ver el resultado oficial"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-forest bg-forest text-white px-3 py-1 text-xs font-black shadow-xs hover:bg-forest-light cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${isSpinning ? 'animate-spin' : ''}`} />
              <span>{isSpinning ? 'Girando...' : '🎡 Girar ruleta'}</span>
            </button>
          )}
          {onVerifyClick && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={onVerifyClick}
              data-testid="btn-verify-round-from-wheel"
            >
              <ShieldCheck className="h-4 w-4 text-forest" />
              <span>Verificar</span>
            </Button>
          )}
        </div>
      </div>

      {/* Rueda en vivo legible a 360 px con sector bajo el indicador sincronizado con el número ganador */}
      <div className="relative mx-auto flex h-56 w-56 items-center justify-center select-none">
        {/* Puntero fijo superior (a las 12 en punto) */}
        <div
          className="pointer-events-none absolute -top-1.5 left-1/2 z-20 -translate-x-1/2"
          aria-hidden="true"
        >
          <svg width="26" height="22" viewBox="0 0 26 22">
            <polygon
              points="13,21 2,2 24,2"
              fill="#F2B44C"
              stroke="#103A38"
              strokeWidth="2.2"
            />
          </svg>
        </div>

        <svg
          viewBox="0 0 240 240"
          className="h-full w-full drop-shadow-md"
          role="img"
          aria-label={`Ruleta de la ronda ${round.publicCode} con número ganador ${winningNumber}`}
        >
          {/* Canto exterior fijo verde petróleo */}
          <circle
            cx="120"
            cy="120"
            r="114"
            fill="#103A38"
            stroke="#076B59"
            strokeWidth="3"
          />
          <circle
            cx="120"
            cy="120"
            r="104"
            fill="#DDF7EC"
            stroke="#A7E6CB"
            strokeWidth="2"
          />

          {/* Plato giratorio con 12 sectores numerados; el sector 0 a las 12 en punto tiene `winningNumber` */}
          <g
            transform={`rotate(${currentRotationDeg} 120 120)`}
            data-testid="roulette-rotating-plate"
          >
            <circle
              cx="120"
              cy="120"
              r="95"
              fill="#FAF9F5"
              stroke="#103A38"
              strokeWidth="2"
            />

            {sectors.map((num, idx) => {
              const deg = idx * (360 / WHEEL_SECTOR_COUNT);
              const lineDeg = deg - 360 / (WHEEL_SECTOR_COUNT * 2);
              const rad = ((deg - 90) * Math.PI) / 180;
              const tx = 120 + 74 * Math.cos(rad);
              const ty = 120 + 74 * Math.sin(rad);
              const isWinnerSector = idx === 0;

              return (
                <g key={`${idx}-${num}`}>
                  <g transform={`rotate(${lineDeg} 120 120)`}>
                    <line
                      x1="120"
                      y1="25"
                      x2="120"
                      y2="68"
                      stroke="#103A38"
                      strokeOpacity="0.28"
                      strokeWidth="1.5"
                    />
                  </g>

                  {isWinnerSector && !isSpinning && (
                    <circle
                      cx={tx}
                      cy={ty}
                      r="16"
                      fill="#F2B44C"
                      stroke="#103A38"
                      strokeWidth="1.8"
                    />
                  )}

                  <text
                    x={tx}
                    y={ty}
                    textAnchor="middle"
                    dominantBaseline="central"
                    data-testid={
                      isWinnerSector
                        ? 'roulette-pointer-sector-number'
                        : undefined
                    }
                    fill={
                      isWinnerSector && !isSpinning ? '#0A2826' : '#103A38'
                    }
                    fontSize={isWinnerSector && !isSpinning ? '14' : '12'}
                    fontWeight="800"
                    fontFamily="Manrope, sans-serif"
                  >
                    {num}
                  </text>
                </g>
              );
            })}
          </g>

          {/* Esfera central con el número grande y legible */}
          <circle
            cx="120"
            cy="120"
            r="46"
            fill="#103A38"
            stroke="#F2B44C"
            strokeWidth="3"
          />
          <circle cx="120" cy="120" r="39" fill="#F2B44C" />
        </svg>

        {/* Número central HTML superpuesto para máxima nitidez y accesibilidad */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[9px] font-black uppercase tracking-wider text-petrol-deep/80">
            {isSpinning ? 'Girando' : 'Ganador'}
          </span>
          <span
            data-testid="roulette-winner-number"
            className="text-3xl font-black leading-none text-petrol-deep tabular-nums"
          >
            {displayedCenterNumber}
          </span>
        </div>
      </div>

      {/* Estado de los tickets del jugador en esta ronda que acaba de terminar */}
      {!isSpinning && (
        <div className="space-y-2">
          {myTicketsForRound.length === 0 ? (
            <div className="rounded-xl border border-slate-500/35 bg-[#071226]/95 px-3.5 py-2.5 text-center text-xs font-bold text-slate-300">
              Número ganador oficial de la ronda {round.publicCode}:{' '}
              <strong className="text-petrol">#{winningNumber}</strong>. No
              participaste en esta ronda.
            </div>
          ) : winningTickets.length > 0 ? (
            <div
              role="status"
              data-testid="roulette-user-won-banner"
              className="rounded-2xl border-2 border-forest bg-mint p-3.5 text-xs text-petrol space-y-1"
            >
              <div className="flex items-center gap-2 text-sm font-extrabold text-forest">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <span>
                  ¡Acertaste al #{winningNumber}! Ganaste {totalWonInRound}{' '}
                  monedas
                </span>
              </div>
              <p className="font-bold text-petrol-muted">
                El premio ya fue acreditado automáticamente a tu saldo
                disponible (
                {winningTickets.map((t) => t.ticketCode).join(', ')}).
              </p>
            </div>
          ) : (
            <div
              role="status"
              data-testid="roulette-user-no-prize-banner"
              className="flex items-center justify-between gap-2 rounded-xl border border-slate-500/35 bg-[#071226]/95 px-3.5 py-2.5 text-xs font-bold text-slate-300"
            >
              <span className="flex items-center gap-1.5">
                <TicketIcon className="h-4 w-4 text-petrol-soft" />
                <span>
                  Ganador #{winningNumber} · Tus tickets de la ronda{' '}
                  {round.publicCode} finalizaron sin premio.
                </span>
              </span>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
