import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Copy,
  ExternalLink,
  MessageCircle,
  Phone,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  APP_CONFIG,
  buildWhatsAppUrl,
} from '../config/constants';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';

export type CoinActionType = 'RECARGAR' | 'RETIRAR';

interface WhatsAppCoinsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actionType: CoinActionType;
  publicId: string;
  availableBalance: number;
}

export const WhatsAppCoinsModal: React.FC<WhatsAppCoinsModalProps> = ({
  open,
  onOpenChange,
  actionType,
  publicId,
  availableBalance,
}) => {
  const isRecharge = actionType === 'RECARGAR';
  const [copied, setCopied] = useState(false);

  const handleCopyId = async () => {
    try {
      await navigator.clipboard.writeText(publicId);
      setCopied(true);
      toast.success('ID copiado al portapapeles');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.info(`Tu ID es: ${publicId}`);
    }
  };

  const whatsappMessage = isRecharge
    ? `Hola Administrador, quiero recargar monedas en mi cuenta de Bolita Online. Mi ID de jugador es ${publicId}`
    : `Hola Administrador, quiero solicitar un retiro de monedas de mi cuenta de Bolita Online. Mi ID de jugador es ${publicId} (Saldo actual: ${availableBalance} monedas)`;

  const whatsappUrl = buildWhatsAppUrl(whatsappMessage);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Cabecera con icono temático */}
        <div className="flex items-center gap-3">
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border ${
              isRecharge
                ? 'border-mint-border bg-mint text-forest'
                : 'border-gold-edge/40 bg-gold-light text-petrol'
            }`}
          >
            {isRecharge ? (
              <ArrowDownLeft className="h-6 w-6" aria-hidden="true" />
            ) : (
              <ArrowUpRight className="h-6 w-6" aria-hidden="true" />
            )}
          </div>
          <div>
            <DialogTitle>
              {isRecharge ? 'Recargar monedas' : 'Retirar monedas'}
            </DialogTitle>
            <DialogDescription className="text-xs font-semibold text-petrol-muted">
              Atención directa y segura con el administrador oficial
            </DialogDescription>
          </div>
        </div>

        {/* Tarjeta de Tu ID y Saldo */}
        <div className="rounded-2xl border border-ivory-border bg-ivory p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
              Tu ID de Jugador Oficial
            </span>
            <button
              type="button"
              onClick={handleCopyId}
              className="inline-flex items-center gap-1 text-[11px] font-bold text-forest hover:underline cursor-pointer"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-forest" />
                  <span>Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Copiar ID</span>
                </>
              )}
            </button>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-xl font-black text-petrol tabular-nums">
              {publicId}
            </span>
            <span className="text-xs font-extrabold text-petrol-muted">
              Saldo: <strong className="text-forest tabular-nums">{availableBalance}</strong> monedas
            </span>
          </div>
        </div>

        {/* Mensaje de Transparencia y Confianza */}
        <div className="rounded-2xl border border-mint-border bg-mint-soft/80 p-3.5 text-xs text-petrol space-y-2.5">
          <div className="flex items-center gap-2 font-black text-forest text-sm">
            <ShieldCheck className="h-5 w-5 text-forest shrink-0" />
            <span>Toda recarga y retiro es con el Admin por WhatsApp</span>
          </div>
          <p className="font-medium text-petrol-muted leading-relaxed">
            Para que juegues con total confianza y tranquilidad, <strong>todas las recargas y retiros se gestionan directamente con el administrador</strong> por WhatsApp. No usamos intermediarios desconocidos.
          </p>

          <div className="space-y-1.5 pt-1 text-[11px] text-petrol">
            <div className="flex items-start gap-2">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-forest text-[10px] font-black text-white">
                1
              </span>
              <span>Toca el botón verde abajo para abrir el chat con el administrador oficial.</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-forest text-[10px] font-black text-white">
                2
              </span>
              <span>Tu ID (<strong>{publicId}</strong>) ya va incluido en el mensaje para que el admin te identifique de inmediato.</span>
            </div>
            <div className="flex items-start gap-2">
              <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-forest text-[10px] font-black text-white">
                3
              </span>
              <span>El administrador procesará tu {isRecharge ? 'recarga' : 'retiro'} y verás tus monedas reflejadas al instante.</span>
            </div>
          </div>
        </div>

        {/* Contacto Oficial */}
        <div className="flex items-center justify-between rounded-xl border border-slate-500/35 bg-[#071226]/95 px-3 py-2 text-xs">
          <span className="flex items-center gap-1.5 font-bold text-petrol-muted">
            <Phone className="h-3.5 w-3.5 text-forest" />
            <span>Número oficial:</span>
          </span>
          <span className="font-extrabold text-petrol font-mono">
            {APP_CONFIG.adminWhatsapp.displayNumber}
          </span>
        </div>

        {/* Botones de Acción */}
        <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
          >
            Cerrar
          </Button>
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-forest px-4 py-2 text-sm font-extrabold text-white shadow-sm hover:bg-forest/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            <span>Contactar al Admin por WhatsApp</span>
            <ExternalLink className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
          </a>
        </div>
      </DialogContent>
    </Dialog>
  );
};
