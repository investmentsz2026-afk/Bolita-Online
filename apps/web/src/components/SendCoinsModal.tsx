import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Coins,
  Loader2,
  Send,
  User,
  UserCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  searchTransferRecipient,
  sendCoinTransfer,
  SearchRecipientResponse,
} from '../lib/api';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';

interface SendCoinsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  senderPublicId: string;
  senderBalance: number;
  onTransferSuccess?: () => void;
}

export const SendCoinsModal: React.FC<SendCoinsModalProps> = ({
  open,
  onOpenChange,
  senderPublicId,
  senderBalance,
  onTransferSuccess,
}) => {
  // Estado del formulario
  const [targetIdInput, setTargetIdInput] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [recipient, setRecipient] = useState<SearchRecipientResponse['recipient'] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [amount, setAmount] = useState<string>('10');
  const [message, setMessage] = useState<string>('');
  
  // Paso de confirmación previa
  const [isConfirming, setIsConfirming] = useState(false);
  const [isSending, setIsSending] = useState(false);

  // Reiniciar estado al abrir/cerrar
  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      setTimeout(() => {
        setTargetIdInput('');
        setRecipient(null);
        setSearchError(null);
        setAmount('10');
        setMessage('');
        setIsConfirming(false);
        setIsSending(false);
      }, 300);
    }
    onOpenChange(newOpen);
  };

  const handleSearchRecipient = async () => {
    const cleanId = targetIdInput.trim().toUpperCase();
    if (!cleanId) {
      setSearchError('Ingresa el ID del jugador (ej. BL-XXXXXX)');
      return;
    }

    if (cleanId === senderPublicId.toUpperCase()) {
      setSearchError('No puedes enviarte monedas a tu propia cuenta.');
      return;
    }

    setIsSearching(true);
    setSearchError(null);

    try {
      const res = await searchTransferRecipient(cleanId);
      if (res.found && res.recipient) {
        setRecipient(res.recipient);
        setSearchError(null);
      } else {
        setRecipient(null);
        setSearchError(res.message || 'Jugador no encontrado o inactivo.');
      }
    } catch (err: any) {
      setRecipient(null);
      setSearchError(err?.message || 'Error al buscar jugador.');
    } finally {
      setIsSearching(false);
    }
  };

  const numericAmount = Math.floor(Number(amount) || 0);
  const isAmountValid = numericAmount > 0 && numericAmount <= senderBalance;

  const handleProceedToConfirm = () => {
    if (!recipient) {
      toast.error('Primero debes buscar y verificar al jugador destinatario.');
      return;
    }
    if (!numericAmount || numericAmount < 1) {
      toast.error('El monto mínimo para transferir es 1 moneda.');
      return;
    }
    if (numericAmount > senderBalance) {
      toast.error(`Saldo insuficiente. Tienes ${senderBalance} monedas disponibles.`);
      return;
    }
    setIsConfirming(true);
  };

  const handleExecuteTransfer = async () => {
    if (!recipient || !isAmountValid || isSending) return;

    setIsSending(true);
    try {
      const idempotencyKey = `transfer_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      const res = await sendCoinTransfer({
        recipientPublicId: recipient.publicId,
        amount: numericAmount,
        message: message.trim() || undefined,
        idempotencyKey,
      });

      if (res.success) {
        toast.success(`¡Enviaste ${numericAmount} monedas a ${recipient.displayName}!`, {
          description: `Tu nuevo saldo disponible es ${res.transfer.newSenderAvailableCoins} monedas.`,
          duration: 4500,
        });

        if (onTransferSuccess) {
          onTransferSuccess();
        }
        handleOpenChange(false);
      }
    } catch (err: any) {
      toast.error(err?.message || 'No se pudo completar la transferencia.');
      setIsConfirming(false);
    } finally {
      setIsSending(false);
    }
  };

  const quickAmounts = [10, 25, 50, 100];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Encabezado */}
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-gold-edge/40 bg-gold-light text-petrol">
            <Send className="h-5 w-5 text-gold-dark" aria-hidden="true" />
          </div>
          <div>
            <DialogTitle>Enviar Monedas</DialogTitle>
            <DialogDescription>
              Transfiere saldo de forma instantánea a cualquier otro jugador de Bolita Online.
            </DialogDescription>
          </div>
        </div>

        {/* Saldo disponible del emisor */}
        <div className="flex items-center justify-between rounded-2xl border border-mint-border bg-mint/50 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Coins className="h-4 w-4 text-forest" />
            <span className="text-xs font-bold text-petrol">Tu saldo disponible:</span>
          </div>
          <span className="tabular-nums font-black text-forest text-base">
            {senderBalance} <span className="text-xs font-semibold text-petrol-muted">monedas</span>
          </span>
        </div>

        {!isConfirming ? (
          <div className="space-y-4 pt-1">
            {/* Paso 1: Buscador de jugador por ID */}
            <div className="space-y-1.5">
              <label className="block text-xs font-black uppercase tracking-wider text-petrol-muted">
                1. ID del Jugador Destinatario
              </label>

              {!recipient ? (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={targetIdInput}
                      onChange={(e) => {
                        setTargetIdInput(e.target.value.toUpperCase());
                        setSearchError(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSearchRecipient();
                        }
                      }}
                      placeholder="Ejemplo: BL-G293FS"
                      maxLength={15}
                      className="flex-1 rounded-xl border border-slate-500/40 bg-[#071226]/95 px-3.5 py-2.5 text-sm font-bold uppercase tracking-wide text-white placeholder:text-slate-400/70 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      size="default"
                      onClick={handleSearchRecipient}
                      disabled={isSearching || !targetIdInput.trim()}
                      className="shrink-0"
                    >
                      {isSearching ? (
                        <Loader2 className="h-4 w-4 animate-spin text-forest" />
                      ) : (
                        <span>Buscar</span>
                      )}
                    </Button>
                  </div>

                  {searchError && (
                    <div className="flex items-center gap-1.5 rounded-xl border border-rose-400/50 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200">
                      <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
                      <span>{searchError}</span>
                    </div>
                  )}
                </div>
              ) : (
                /* Tarjeta de jugador verificado */
                <div className="rounded-2xl border-2 border-emerald-400/60 bg-emerald-500/15 p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500 text-[#031A14]">
                        <UserCheck className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-black text-white">
                            {recipient.displayName}
                          </span>
                          <span className="rounded-md bg-emerald-400/25 border border-emerald-400/50 px-1.5 py-0.5 text-[10px] font-black text-emerald-300">
                            VERIFICADO
                          </span>
                        </div>
                        <span className="text-xs font-bold text-emerald-300 tabular-nums">
                          ID: {recipient.publicId}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setRecipient(null);
                        setTargetIdInput('');
                      }}
                      className="rounded-lg p-1.5 text-emerald-300 hover:bg-emerald-500/20 transition-colors"
                      title="Cambiar jugador"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Paso 2: Monto a transferir */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-black uppercase tracking-wider text-petrol-muted">
                  2. Cantidad de Monedas a Enviar
                </label>
                <span className="text-[11px] font-bold text-petrol-muted">
                  Mínimo 1 moneda
                </span>
              </div>

              <div className="relative">
                <input
                  type="number"
                  min="1"
                  max={senderBalance}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0"
                  className="w-full rounded-xl border border-slate-500/40 bg-[#071226]/95 px-3.5 py-2.5 text-lg font-black tabular-nums text-white placeholder:text-slate-400/50 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-extrabold text-amber-400">
                  monedas
                </span>
              </div>

              {/* Atajos rápidos de monedas */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {quickAmounts.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={q > senderBalance}
                    onClick={() => setAmount(String(q))}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-black transition-all ${
                      amount === String(q)
                        ? 'border-amber-300 bg-amber-400 text-[#050C1B]'
                        : 'border-slate-500/40 bg-[#071226] text-white hover:border-amber-400/60 disabled:opacity-40 disabled:pointer-events-none'
                    }`}
                  >
                    +{q}
                  </button>
                ))}
                {senderBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(senderBalance))}
                    className="rounded-lg border border-gold-edge bg-gold-light px-2.5 py-1 text-xs font-black text-petrol hover:bg-gold transition-all"
                  >
                    Todo ({senderBalance})
                  </button>
                )}
              </div>
            </div>

            {/* Paso 3: Mensaje opcional */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="block text-xs font-black uppercase tracking-wider text-petrol-muted">
                  3. Mensaje para el Receptor (Opcional)
                </label>
                <span className="text-[10px] font-bold text-petrol-muted tabular-nums">
                  {message.length}/140
                </span>
              </div>
              <input
                type="text"
                maxLength={140}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Ej. ¡Para tu jugada en la siguiente ronda!"
                className="w-full rounded-xl border border-slate-500/40 bg-[#071226]/95 px-3.5 py-2 text-xs font-medium text-white placeholder:text-slate-400/60 focus:border-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-400/30"
              />
            </div>

            {/* Botón de Continuar */}
            <div className="pt-2">
              <Button
                type="button"
                variant="default"
                size="lg"
                disabled={!recipient || !isAmountValid}
                onClick={handleProceedToConfirm}
                className="w-full justify-center text-sm font-black"
              >
                <span>Revisar y Continuar</span>
                <ArrowRight className="h-4 w-4 ml-1.5" />
              </Button>
            </div>
          </div>
        ) : (
          /* Paso de Confirmación Final */
          <div className="space-y-4 pt-1">
            <div className="rounded-2xl border-2 border-gold-edge bg-gold-light/40 p-4 space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-amber-300 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-amber-400" />
                Confirmación de Transferencia
              </h4>

              <div className="divide-y divide-gold-edge/40 text-xs">
                <div className="flex justify-between py-2">
                  <span className="font-bold text-petrol-muted">Destinatario:</span>
                  <div className="text-right">
                    <span className="font-black text-petrol block">{recipient?.displayName}</span>
                    <span className="text-[11px] font-bold text-forest tabular-nums">{recipient?.publicId}</span>
                  </div>
                </div>

                <div className="flex justify-between py-2">
                  <span className="font-bold text-petrol-muted">Monto a Enviar:</span>
                  <span className="font-black text-base text-forest tabular-nums">
                    {numericAmount} monedas
                  </span>
                </div>

                {message.trim() && (
                  <div className="flex justify-between py-2">
                    <span className="font-bold text-petrol-muted">Mensaje:</span>
                    <span className="font-bold italic text-petrol text-right max-w-[200px] truncate">
                      "{message.trim()}"
                    </span>
                  </div>
                )}

                <div className="flex justify-between py-2">
                  <span className="font-bold text-petrol-muted">Tu saldo restante:</span>
                  <span className="font-black text-petrol tabular-nums">
                    {senderBalance - numericAmount} monedas
                  </span>
                </div>
              </div>
            </div>

            <p className="text-[11px] font-medium leading-relaxed text-petrol-muted text-center">
              Al confirmar, las <strong>{numericAmount} monedas</strong> se descontarán de tu cuenta y se acreditarán de inmediato en la cuenta del jugador con una notificación.
            </p>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="default"
                disabled={isSending}
                onClick={() => setIsConfirming(false)}
                className="justify-center"
              >
                Volver
              </Button>

              <Button
                type="button"
                variant="default"
                size="default"
                disabled={isSending}
                onClick={handleExecuteTransfer}
                className="justify-center font-black bg-forest hover:bg-forest/90"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <Check className="h-4 w-4 mr-1" />
                    <span>Confirmar Envío</span>
                  </>
                )}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
