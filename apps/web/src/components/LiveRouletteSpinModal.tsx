import React, { useEffect, useState } from 'react';
import { Sparkles, Trophy, ShieldCheck, ArrowRight } from 'lucide-react';
import { LiveRouletteWheel } from './LiveRouletteWheel';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';
import { Button } from './ui/Button';
import { PlayerTicketItem, PublicRoundInfo } from '../lib/api';

interface LiveRouletteSpinModalProps {
  open: boolean;
  onClose: () => void;
  round: PublicRoundInfo | null;
  serverOffsetMs: number;
  myTickets: PlayerTicketItem[];
  onOpenVerifier?: () => void;
}

export const LiveRouletteSpinModal: React.FC<LiveRouletteSpinModalProps> = ({
  open,
  onClose,
  round,
  serverOffsetMs,
  myTickets,
  onOpenVerifier,
}) => {
  const [spinFinished, setSpinFinished] = useState(false);

  useEffect(() => {
    if (open && round) {
      setSpinFinished(false);
      // Tras 10.5 segundos del giro de ruleta, marcar como terminado
      const timer = setTimeout(() => {
        setSpinFinished(true);
      }, 10_500);
      return () => clearTimeout(timer);
    }
  }, [open, round?.publicCode]);

  if (!round || round.revealedWinningNumber === null) return null;

  const roundTickets = myTickets.filter(
    (t) => t.roundPublicId === round.publicCode,
  );
  const userWon = roundTickets.some(
    (t) =>
      t.status === 'GANADOR' ||
      t.chosenNumber === round.revealedWinningNumber,
  );
  const winningTicket = roundTickets.find(
    (t) =>
      t.status === 'GANADOR' ||
      t.chosenNumber === round.revealedWinningNumber,
  );

  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent
        data-testid="live-roulette-spin-modal"
        className="max-w-md p-4 sm:p-5 border-2 border-[#FFC83D]/75 shadow-[0_0_40px_rgba(0,0,0,0.85)] bg-gradient-to-b from-[#0C2558] via-[#07183B] to-[#040E24] text-white overflow-hidden"
      >
        {/* Cabecera del Sorteo en Vivo */}
        <div className="text-center space-y-1">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/60 bg-rose-500/20 px-3 py-1 text-xs font-black text-rose-200">
            <span className="h-2 w-2 rounded-full bg-rose-400 animate-ping" />
            <span>EN VIVO · SORTEO OFICIAL</span>
          </div>

          <DialogTitle className="text-lg font-black text-white pr-0">
            Ronda {round.publicCode}
          </DialogTitle>

          <DialogDescription className="text-xs font-medium text-slate-200">
            El número ganador fue sellado con SHA-256 antes de abrir apuestas. La
            ruleta revela el resultado en vivo.
          </DialogDescription>
        </div>

        {/* Componente de la Ruleta en Vivo girando */}
        <div className="my-2">
          <LiveRouletteWheel
            round={round}
            serverOffsetMs={serverOffsetMs}
            allowManualReplay={false}
            autoSpinOnMount={true}
            myTicketsForRound={roundTickets}
            onVerifyClick={onOpenVerifier}
          />
        </div>

        {/* Acciones tras completar el giro */}
        <div className="pt-1 space-y-2">
          {userWon ? (
            <div className="rounded-xl border border-mint-border bg-mint-soft p-3 text-center space-y-1 animate-in fade-in-50">
              <span className="text-xs font-black text-forest flex items-center justify-center gap-1">
                <Trophy className="h-4 w-4 text-gold-dark" />
                <span>¡Acertaste al #{round.revealedWinningNumber}!</span>
              </span>
              <p className="text-[11px] font-bold text-petrol-muted">
                Has ganado {winningTicket?.creditedPayout ?? 800} monedas.
              </p>
            </div>
          ) : roundTickets.length > 0 ? (
            <div className="rounded-xl border border-slate-500/35 bg-[#071226]/95 p-2.5 text-center text-xs text-slate-300">
              Número ganador: <strong>#{round.revealedWinningNumber}</strong>. Tus jugadas fueron a otros números.
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-ivory-border bg-ivory p-2.5 text-center text-xs font-bold text-petrol-muted">
              Número ganador oficial: <strong>#{round.revealedWinningNumber}</strong>
            </div>
          )}

          <Button
            type="button"
            variant="default"
            className="w-full gap-2 font-black text-xs py-2.5 shadow-sm"
            onClick={onClose}
          >
            <span>{userWon ? '🎉 Ver premio y cobrar monedas' : 'Continuar'}</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
