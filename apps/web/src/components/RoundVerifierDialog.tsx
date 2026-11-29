import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { verifyCommitmentHashInBrowser } from '../lib/round-verification';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';

export interface RoundVerificationTarget {
  roundCode: string;
  formatVersion: string;
  commitmentHash: string;
  winningNumber: number;
  secretHex: string;
  revealedAt?: string | null;
  ticketCode?: string;
  chosenNumber?: number;
}

interface RoundVerifierDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: RoundVerificationTarget | null;
}

export const RoundVerifierDialog: React.FC<RoundVerifierDialogProps> = ({
  open,
  onOpenChange,
  target,
}) => {
  const roundPublicCode = target?.roundCode ?? '';
  const formatVersion = target?.formatVersion ?? 'BOLITA-SHA256-V1';
  const winningNumber = target?.winningNumber ?? 0;
  const secretHex = target?.secretHex ?? '';
  const expectedHash = target?.commitmentHash ?? '';
  const ticketCode = target?.ticketCode;

  const [result, setResult] = useState<{
    verified: boolean;
    preimage: string;
    recomputedHash: string;
    expectedHash: string;
  } | null>(null);

  useEffect(() => {
    if (!open || !target) return;
    let mounted = true;
    verifyCommitmentHashInBrowser({
      formatVersion,
      roundPublicCode,
      winningNumber,
      secretHex,
      expectedHash,
    }).then((res) => {
      if (mounted) {
        setResult(res);
      }
    });
    return () => {
      mounted = false;
    };
  }, [
    open,
    target,
    formatVersion,
    roundPublicCode,
    winningNumber,
    secretHex,
    expectedHash,
  ]);

  if (!target) return null;

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${label} copiado`);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      toast.success(`${label} copiado`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent data-testid="round-verifier-dialog">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-mint-border bg-mint text-forest">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <DialogTitle>Verificación de Ronda {roundPublicCode}</DialogTitle>
            <p className="text-xs font-bold text-petrol-muted">
              {ticketCode
                ? `Comparando contra la huella guardada en tu ticket ${ticketCode}`
                : 'Comprobación criptográfica SHA-256 en tu navegador'}
            </p>
          </div>
        </div>

        <DialogDescription>
          Antes de abrir las apuestas, el servidor fijó el número ganador y un
          secreto aleatorio y publicó su huella digital SHA-256. Tu navegador ha
          recalculado la huella con los datos revelados al cierre.
        </DialogDescription>

        {result && (
          <div className="space-y-3 text-xs">
            {/* Resultado de la comparación */}
            <div
              role="status"
              data-testid="verifier-match-badge"
              className={`flex items-start gap-2.5 rounded-2xl border p-3.5 ${
                result.verified
                  ? 'border-emerald-400/50 bg-emerald-500/15 text-white'
                  : 'border-rose-400/50 bg-rose-500/15 text-rose-200'
              }`}
            >
              {result.verified ? (
                <CheckCircle2
                  className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400"
                  aria-hidden="true"
                />
              ) : (
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-rose-400"
                  aria-hidden="true"
                />
              )}
              <div>
                <p className="text-sm font-extrabold">
                  {result.verified
                    ? 'Verificación exitosa · La huella coincide exactamente'
                    : 'Alerta · La huella recalculada no coincide'}
                </p>
                <p className="mt-0.5 font-medium leading-relaxed text-petrol-muted">
                  {result.verified
                    ? `Queda demostrado matemáticamente que el número ganador #${winningNumber} fue elegido antes de recibir cualquier apuesta en la ronda ${roundPublicCode}.`
                    : 'Los datos revelados no producen la huella original.'}
                </p>
              </div>
            </div>

            {/* Datos revelados */}
            <dl className="divide-y divide-ivory-border rounded-2xl border border-ivory-border bg-ivory px-3.5 py-2">
              <div className="flex items-center justify-between py-1.5">
                <dt className="font-bold text-petrol-muted">ID de ronda</dt>
                <dd className="font-extrabold text-petrol tabular-nums">
                  {roundPublicCode}
                </dd>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <dt className="font-bold text-petrol-muted">Número ganador</dt>
                <dd className="rounded-lg border border-petrol bg-gold px-2 py-0.5 font-black text-petrol-deep tabular-nums">
                  #{winningNumber}
                </dd>
              </div>
              <div className="py-1.5 space-y-0.5">
                <dt className="font-bold text-petrol-muted">
                  Secreto revelado (32 bytes)
                </dt>
                <dd
                  data-testid="verifier-secret-hex"
                  className="break-all font-mono text-[11px] font-bold text-petrol"
                >
                  {secretHex}
                </dd>
              </div>
              <div className="py-1.5 space-y-0.5">
                <div className="flex items-center justify-between">
                  <dt className="font-bold text-petrol-muted">
                    Cadena exacta verificada ({formatVersion})
                  </dt>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(result.preimage, 'Cadena de verificación')
                    }
                    className="inline-flex items-center gap-1 font-extrabold text-forest hover:underline"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copiar</span>
                  </button>
                </div>
                <dd
                  data-testid="verifier-preimage"
                  className="break-all rounded-lg border border-slate-600/40 bg-[#040A17] p-2 font-mono text-[10px] font-bold text-amber-300"
                >
                  {result.preimage}
                </dd>
              </div>
            </dl>

            {/* Comparación de huellas SHA-256 */}
            <div className="rounded-2xl border border-slate-500/35 bg-[#071226] p-3 space-y-2">
              <div>
                <span className="block text-[10px] font-extrabold uppercase text-petrol-muted">
                  Código o Huella original publicada antes del sorteo
                </span>
                <span
                  data-testid="verifier-expected-hash"
                  className="block break-all font-mono text-[11px] font-bold text-petrol"
                >
                  {result.expectedHash}
                </span>
              </div>
              <div className="border-t border-ivory-border pt-1.5">
                <span className="block text-[10px] font-extrabold uppercase text-forest">
                  Código SHA-256 recalculado en tu navegador
                </span>
                <span
                  data-testid="verifier-recomputed-hash"
                  className="block break-all font-mono text-[11px] font-extrabold text-forest"
                >
                  {result.recomputedHash}
                </span>
              </div>
            </div>

            {/* Comprobación externa en internet */}
            <div className="rounded-2xl border border-dashed border-ivory-border bg-ivory p-3 space-y-2 text-[11px]">
              <div className="flex items-center gap-1.5 font-extrabold text-petrol">
                <ShieldCheck className="h-4 w-4 text-forest" />
                <span>Comprobación 100% independiente en internet:</span>
              </div>
              <p className="text-petrol-muted leading-relaxed">
                Puedes copiar este texto y pegarlo en cualquier calculadora gratuita de SHA-256 en internet (como <em>sha256online.com</em>). Verás por tu cuenta que genera exactamente el mismo código publicado.
              </p>
              <button
                type="button"
                onClick={() =>
                  copyText(result.preimage, 'Texto para calculadora externa')
                }
                className="inline-flex min-h-[36px] w-full items-center justify-center gap-1.5 rounded-xl border border-mint-border bg-mint px-3 py-1.5 font-black text-forest hover:bg-mint/80 cursor-pointer"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>Copiar texto para calculadora externa SHA-256</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex justify-end pt-1">
          <Button
            type="button"
            variant="default"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Entendido
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};
