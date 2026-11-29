import React from 'react';
import { Award, Coins, Sparkles, Trophy, ArrowRight, ShieldCheck } from 'lucide-react';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from './ui/Dialog';
import { PlayerTicketItem } from '../lib/api';
import { FireworksOverlay, triggerFlyingCoins } from './CelebrationEffects';

export interface BetResultNoticeData {
  roundPublicId: string;
  winningNumber: number | null;
  isWinner: boolean;
  totalWon: number;
  tickets: PlayerTicketItem[];
}

interface BetResultNoticeModalProps {
  open: boolean;
  onClose: () => void;
  data: BetResultNoticeData | null;
}

export const BetResultNoticeModal: React.FC<BetResultNoticeModalProps> = ({
  open,
  onClose,
  data,
}) => {
  if (!data) return null;

  const chosenNumbers = Array.from(
    new Set(data.tickets.map((t) => `#${t.chosenNumber}`)),
  ).join(', ');

  const totalBet = data.tickets.reduce((sum, t) => sum + (t.amount || 0), 0);

  const handleCloseAndCollect = () => {
    if (data.isWinner) {
      triggerFlyingCoins();
    }
    onClose();
  };

  return (
    <>
      {/* Animación de luces reventando / fuegos artificiales de fondo cuando el usuario gana */}
      {open && data.isWinner && <FireworksOverlay />}

      <Dialog open={open} onOpenChange={(isOpen) => !isOpen && handleCloseAndCollect()}>
        <DialogContent
          data-testid="bet-result-notice-modal"
          className={`max-w-sm overflow-hidden p-0 border-2 ${
            data.isWinner
              ? 'border-amber-400 shadow-[0_0_50px_rgba(251,191,36,0.35)] bg-gradient-to-b from-[#0E2439] via-[#09162B] to-[#061022]'
              : 'border-slate-500/40 shadow-lg bg-[#0A162D]'
          }`}
        >
          {/* Banner Superior Decorativo */}
          <div
            className={`px-6 pt-6 pb-4 text-center relative overflow-hidden ${
              data.isWinner
                ? 'bg-gradient-to-r from-emerald-600 via-teal-700 to-forest text-white'
                : 'bg-gradient-to-r from-petrol-muted/15 via-ivory to-petrol-muted/10 text-petrol'
            }`}
          >
            {data.isWinner && (
              <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-yellow-300/30 via-transparent to-transparent pointer-events-none" />
            )}

            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-[#071226] border border-amber-400/50 shadow-md relative">
              {data.isWinner ? (
                <Trophy className="h-9 w-9 text-gold-dark animate-bounce" />
              ) : (
                <Sparkles className="h-8 w-8 text-gold-dark" />
              )}
            </div>

            <DialogTitle
              className={`mt-3 text-lg font-black tracking-tight ${
                data.isWinner ? 'text-white drop-shadow-sm' : 'text-petrol'
              }`}
            >
              {data.isWinner
                ? '🎉 ¡FELICITACIONES, GANASTE! 🎉'
                : `Resultado de tu Jugada · ${data.roundPublicId}`}
            </DialogTitle>

            <p
              className={`mt-1 text-xs font-bold ${
                data.isWinner ? 'text-emerald-100' : 'text-petrol-muted'
              }`}
            >
              Sorteo verificado por SHA-256
            </p>
          </div>

          {/* Cuerpo del Mensaje */}
          <div className="p-5 space-y-3.5 text-xs">
            {data.isWinner ? (
              /* GANADOR */
              <div className="space-y-3">
                <div className="rounded-2xl border-2 border-[#FFC83D]/65 bg-gradient-to-b from-[#FFC83D]/18 to-[#061535] p-4 text-center space-y-1.5 shadow-sm">
                  <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-200">
                    Premio Ganado (80 por 1)
                  </span>
                  <div className="text-4xl font-black text-[#16E69A] tabular-nums tracking-tight">
                    +{data.totalWon}{' '}
                    <span className="text-base font-extrabold text-white">
                      monedas
                    </span>
                  </div>
                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-petrol bg-gold px-3 py-1 font-black text-petrol-deep text-xs shadow-xs">
                    <span>Número Ganador</span>
                    <span className="text-sm">#{data.winningNumber}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-mint-border bg-mint-soft p-3 text-xs space-y-1.5 text-petrol">
                  <div className="flex justify-between items-center py-0.5">
                    <span className="font-bold text-petrol-muted">Tu apuesta realizada:</span>
                    <span className="font-extrabold text-petrol tabular-nums">
                      {totalBet} monedas al #{data.winningNumber}
                    </span>
                  </div>
                  <div className="flex justify-between items-center py-0.5 border-t border-mint-border/60">
                    <span className="font-bold text-petrol-muted">Premio acreditado (80x):</span>
                    <span className="font-black text-forest tabular-nums">
                      +{data.totalWon} monedas
                    </span>
                  </div>
                </div>

                <p className="text-[11px] font-medium text-center text-petrol-muted">
                  Al pulsar cobrar, tus monedas se sumarán a tu cuenta en el encabezado.
                </p>
              </div>
            ) : (
              /* NO GANÓ */
              <div className="space-y-3">
                <div className="flex items-center justify-around rounded-2xl border border-ivory-border bg-ivory p-3.5">
                  <div className="text-center">
                    <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                      Salió ganador
                    </span>
                    <span className="mt-0.5 inline-block rounded-lg border border-petrol bg-gold px-2.5 py-0.5 text-sm font-black text-petrol-deep tabular-nums">
                      #{data.winningNumber ?? '?'}
                    </span>
                  </div>

                  <div className="h-8 w-px bg-ivory-border" />

                  <div className="text-center">
                    <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                      Tus números
                    </span>
                    <span className="mt-0.5 inline-block rounded-lg border border-slate-500/40 bg-[#071226] px-2.5 py-0.5 text-sm font-extrabold text-white tabular-nums">
                      {chosenNumbers}
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-500/35 bg-[#071226]/95 p-3.5 text-[11px] leading-relaxed text-slate-300 space-y-2">
                  <p className="font-medium">
                    En esta ronda no lograste acertar el número premiado ({data.roundPublicId}).
                  </p>
                  <p className="font-extrabold text-petrol">
                    ¡Mucho ánimo! Cada hora se abre una nueva ronda independiente
                    con probabilidad exacta de 1% por número. ¡La suerte puede
                    estar esperándote en la siguiente jugada!
                  </p>
                </div>
              </div>
            )}

            <div className="pt-2">
              <Button
                type="button"
                variant={data.isWinner ? 'default' : 'secondary'}
                className="w-full gap-2 font-black text-xs py-2.5 shadow-sm"
                onClick={handleCloseAndCollect}
              >
                {data.isWinner ? (
                  <>
                    <Coins className="h-4 w-4 text-gold-light" />
                    <span>¡Cobrar y Sumar {data.totalWon} Monedas!</span>
                  </>
                ) : (
                  <>
                    <span>Ver próxima ronda</span>
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
};
