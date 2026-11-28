import React from 'react';
import { Award, Frown, Sparkles, Trophy, ArrowRight, ShieldCheck } from 'lucide-react';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';
import { PlayerTicketItem } from '../lib/api';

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

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        data-testid="bet-result-notice-modal"
        className={`max-w-sm overflow-hidden p-0 border-2 ${
          data.isWinner
            ? 'border-gold shadow-2xl bg-gradient-to-b from-mint-soft/80 via-white to-white'
            : 'border-ivory-border shadow-lg bg-white'
        }`}
      >
        {/* Banner Superior Decorativo */}
        <div
          className={`px-6 pt-6 pb-4 text-center ${
            data.isWinner
              ? 'bg-gradient-to-r from-emerald-600 via-teal-700 to-forest text-white'
              : 'bg-gradient-to-r from-petrol-muted/15 via-ivory to-petrol-muted/10 text-petrol'
          }`}
        >
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-white shadow-md">
            {data.isWinner ? (
              <Trophy className="h-9 w-9 text-gold-dark animate-bounce" />
            ) : (
              <Sparkles className="h-8 w-8 text-gold-dark" />
            )}
          </div>

          <DialogTitle
            className={`mt-3 text-lg font-black tracking-tight ${
              data.isWinner ? 'text-white' : 'text-petrol'
            }`}
          >
            {data.isWinner
              ? '🎉 ¡FELICITACIONES, GANASTE!'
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
        <div className="p-5 space-y-4 text-xs">
          {data.isWinner ? (
            /* GANADOR */
            <div className="space-y-3">
              <div className="rounded-2xl border border-gold-edge/40 bg-gold-light/45 p-4 text-center space-y-1">
                <span className="text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
                  Premio total acreditado
                </span>
                <div className="text-3xl font-black text-forest tabular-nums">
                  +{data.totalWon}{' '}
                  <span className="text-sm font-extrabold text-petrol">
                    monedas
                  </span>
                </div>
                <span className="inline-block rounded-md bg-gold px-2 py-0.5 text-[11px] font-black text-petrol-deep">
                  Número Ganador #{data.winningNumber}
                </span>
              </div>

              <div className="rounded-xl border border-mint-border bg-mint-soft p-3 text-[11px] font-medium leading-relaxed text-petrol">
                ¡Tu intuición fue acertada! Tu apuesta al número{' '}
                <strong>#{data.winningNumber}</strong> en la ronda{' '}
                <strong>{data.roundPublicId}</strong> fue premiada. Tu saldo ya
                ha sido actualizado automáticamente.
              </div>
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
                  <span className="mt-0.5 inline-block rounded-lg border border-ivory-border bg-white px-2.5 py-0.5 text-sm font-extrabold text-petrol tabular-nums">
                    {chosenNumbers}
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-ivory-border bg-white p-3.5 text-[11px] leading-relaxed text-petrol-muted space-y-2">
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
              className="w-full gap-2 font-black text-xs py-2.5"
              onClick={onClose}
            >
              <span>
                {data.isWinner ? '¡Genial, gracias!' : 'Ver próxima ronda'}
              </span>
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
