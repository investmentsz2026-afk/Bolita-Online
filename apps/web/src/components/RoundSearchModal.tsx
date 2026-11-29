import React, { useState, useEffect } from 'react';
import {
  Search,
  ShieldCheck,
  Clock,
  CheckCircle2,
  AlertCircle,
  Copy,
  ExternalLink,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { apiRequest } from '../lib/api';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';
import { Input } from './ui/Input';
import { RoundVerificationTarget } from './RoundVerifierDialog';

interface RoundSearchModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialQuery?: string;
  onOpenVerifier?: (target: RoundVerificationTarget) => void;
}

export const RoundSearchModal: React.FC<RoundSearchModalProps> = ({
  open,
  onOpenChange,
  initialQuery = '',
  onOpenVerifier,
}) => {
  const [query, setQuery] = useState<string>(initialQuery);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [foundRound, setFoundRound] = useState<any | null>(null);

  useEffect(() => {
    if (open) {
      if (initialQuery) {
        setQuery(initialQuery);
        handleSearch(initialQuery);
      } else {
        setFoundRound(null);
        setError(null);
      }
    }
  }, [open, initialQuery]);

  const handleSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? query).trim();
    if (!q) {
      setError('Por favor ingresa un código de ronda o huella SHA-256.');
      return;
    }

    setIsLoading(true);
    setError(null);
    setFoundRound(null);

    try {
      const res = await apiRequest<{ round: any }>(
        `/table/rounds/${encodeURIComponent(q)}`,
        { method: 'GET' },
      );
      setFoundRound(res.round);
    } catch (err: any) {
      setError(
        err?.message ||
          'No se encontró ninguna ronda con ese código o huella SHA-256.',
      );
    } finally {
      setIsLoading(false);
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado`);
    } catch {
      toast.info('Texto listo para copiar.');
    }
  };

  const isRevealed =
    foundRound &&
    foundRound.status !== 'ABIERTA' &&
    foundRound.revealedWinningNumber !== null &&
    foundRound.revealedWinningNumber !== undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="round-search-modal" className="max-w-md">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-forest bg-mint text-forest">
            <Search className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <DialogTitle>Buscador de Sorteos y Verificación</DialogTitle>
            <p className="text-xs font-bold text-petrol-muted">
              Comprueba el número ganador y la huella sellada antes del sorteo
            </p>
          </div>
        </div>

        <DialogDescription>
          Ingresa el ID de la ronda (ej. <strong>RD-SUXK2Y</strong>) o el código
          criptográfico SHA-256 que se publicó al inicio de la hora.
        </DialogDescription>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSearch();
          }}
          className="space-y-3"
        >
          <div className="flex gap-2">
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Ej. RD-SUXK2Y o fadfc7cf..."
              className="font-mono text-xs"
              autoFocus
            />
            <Button
              type="submit"
              disabled={isLoading || !query.trim()}
              className="shrink-0 gap-1.5"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              <span>Buscar</span>
            </Button>
          </div>
        </form>

        {error && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-400/50 bg-rose-500/15 p-3 text-xs font-bold text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        {foundRound && (
          <div className="space-y-3 rounded-2xl border border-ivory-border bg-ivory p-3.5 text-xs animate-in fade-in-50 duration-200">
            {/* Cabecera del sorteo encontrado */}
            <div className="flex items-center justify-between border-b border-ivory-border pb-2.5">
              <div>
                <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                  Identificador de Ronda
                </span>
                <span className="text-sm font-black text-petrol tabular-nums">
                  {foundRound.publicCode}
                </span>
              </div>
              <div className="text-right">
                <span
                  className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-black uppercase ${
                    foundRound.status === 'ABIERTA'
                      ? 'bg-amber-400/20 text-amber-300 border border-amber-400/50'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                  }`}
                >
                  {foundRound.status === 'ABIERTA'
                    ? '🟡 En curso (Apuestas abiertas)'
                    : '🟢 Sorteo Finalizado'}
                </span>
              </div>
            </div>

            {/* Si la ronda aún está en curso */}
            {foundRound.status === 'ABIERTA' ? (
              <div className="space-y-2 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-slate-100">
                <div className="flex items-center gap-1.5 font-black text-amber-300">
                  <Clock className="h-4 w-4 text-amber-400" />
                  <span>Sorteo en Curso · Número Oculto y Sellado</span>
                </div>
                <p className="text-[11px] font-medium leading-relaxed text-slate-300">
                  El número ganador de esta ronda ya fue escogido mediante un
                  generador criptográfico y sellado en el código SHA-256 de abajo
                  antes de recibir cualquier apuesta.
                </p>
                <p className="text-[11px] font-extrabold text-amber-200">
                  Al terminar la hora se revelará automáticamente el número y la
                  palabra secreta. Nadie puede cambiarlo ni alterarlo.
                </p>
                <div className="rounded-lg border border-amber-400/40 bg-[#040A17] p-2">
                  <div className="flex items-center justify-between text-[10px] font-bold text-petrol-muted mb-1">
                    <span>Código SHA-256 Sellado:</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(foundRound.commitmentHash, 'Código SHA-256')
                      }
                      className="font-extrabold text-forest hover:underline"
                    >
                      Copiar
                    </button>
                  </div>
                  <span className="block break-all font-mono text-[10px] font-bold text-petrol">
                    {foundRound.commitmentHash}
                  </span>
                </div>
              </div>
            ) : isRevealed ? (
              /* Si la ronda ya terminó y fue revelada */
              <div className="space-y-3">
                <div className="flex items-center gap-3 rounded-xl border border-gold-edge/40 bg-gold-light/40 p-3">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border-2 border-petrol bg-gold text-lg font-black text-petrol-deep tabular-nums">
                    #{foundRound.revealedWinningNumber}
                  </span>
                  <div>
                    <span className="block text-xs font-black text-petrol">
                      Número Ganador Oficial
                    </span>
                    <p className="text-[11px] font-medium leading-snug text-petrol-muted">
                      Escogido antes de iniciar las apuestas con el código
                      criptográfico sellado.
                    </p>
                  </div>
                </div>

                <div className="space-y-1 rounded-xl border border-slate-500/35 bg-[#040A17] p-2.5">
                  <div className="flex items-center justify-between text-[10px] font-bold text-petrol-muted">
                    <span>Palabra secreta revelada:</span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          foundRound.revealedSecretHex,
                          'Palabra secreta',
                        )
                      }
                      className="font-extrabold text-forest hover:underline"
                    >
                      Copiar
                    </button>
                  </div>
                  <span className="block break-all font-mono text-[10px] font-bold text-petrol">
                    {foundRound.revealedSecretHex}
                  </span>
                </div>

                {/* Ganadores reales si los hubo */}
                <div>
                  <span className="block text-[11px] font-black uppercase text-petrol-muted mb-1.5">
                    Ganadores de esta ronda ({foundRound.winners?.length || 0})
                  </span>
                  {foundRound.winners && foundRound.winners.length > 0 ? (
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                      {foundRound.winners.map((w: any, idx: number) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between rounded-lg border border-slate-500/35 bg-[#071226] p-2 text-[11px]"
                        >
                          <span className="font-extrabold text-petrol truncate">
                            {w.playerName} ({w.playerPublicId})
                          </span>
                          <span className="font-black text-forest shrink-0 pl-2">
                            +{w.prize} monedas
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-dashed border-slate-500/40 bg-[#071226] p-2 text-center text-[11px] font-bold text-slate-400">
                      Ningún jugador acertó en este sorteo.
                    </div>
                  )}
                </div>

                {/* Botón para abrir el comprobador matemático en el navegador */}
                {onOpenVerifier && (
                  <Button
                    type="button"
                    variant="default"
                    className="w-full gap-1.5 text-xs font-black"
                    onClick={() => {
                      onOpenChange(false);
                      onOpenVerifier({
                        roundCode: foundRound.publicCode,
                        formatVersion: foundRound.formatVersion,
                        commitmentHash: foundRound.commitmentHash,
                        winningNumber: foundRound.revealedWinningNumber,
                        secretHex: foundRound.revealedSecretHex,
                        revealedAt: foundRound.revealedAt,
                      });
                    }}
                  >
                    <ShieldCheck className="h-4 w-4" />
                    <span>Verificar coincidencia SHA-256 en navegador</span>
                  </Button>
                )}
              </div>
            ) : null}
          </div>
        )}

        <div className="flex justify-end pt-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Cerrar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
