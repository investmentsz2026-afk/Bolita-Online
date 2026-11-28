import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  ExternalLink,
  MessageCircle,
  ShieldCheck,
} from 'lucide-react';
import {
  APP_CONFIG,
  buildGeneralSupportWhatsAppMessage,
  buildRechargeWhatsAppMessage,
  buildWhatsAppUrl,
  buildWithdrawWhatsAppMessage,
} from '../config/constants';
import { Button } from './ui/Button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from './ui/Dialog';
import { Input } from './ui/Input';

export type CoinActionType = 'RECARGAR' | 'RETIRAR';

interface WhatsAppCoinsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actionType: CoinActionType;
  publicId: string;
  availableBalance: number;
}

const amountFormSchema = z.object({
  amount: z
    .string({
      required_error: 'Ingresa la cantidad de monedas.',
    })
    .trim()
    .min(1, 'Ingresa la cantidad de monedas.')
    .refine((val) => /^\d+$/.test(val), {
      message: 'La cantidad debe ser un número entero positivo sin decimales.',
    })
    .transform((val) => Number(val))
    .refine((num) => Number.isInteger(num) && num > 0, {
      message: 'Ingresa una cantidad entera mayor a 0.',
    })
    .refine((num) => num <= 1000000, {
      message: 'Ingresa una cantidad válida de hasta 1,000,000 de monedas.',
    }),
});

type AmountFormInput = { amount: string };

export const WhatsAppCoinsModal: React.FC<WhatsAppCoinsModalProps> = ({
  open,
  onOpenChange,
  actionType,
  publicId,
  availableBalance,
}) => {
  const isRecharge = actionType === 'RECARGAR';
  const [exceededAmount, setExceededAmount] = useState<number | null>(null);

  const {
    register,
    handleSubmit,
    watch,
    reset,
    setValue,
    formState: { errors },
  } = useForm<AmountFormInput>({
    resolver: zodResolver(amountFormSchema) as any,
    defaultValues: {
      amount: isRecharge
        ? '500'
        : availableBalance > 0
          ? String(availableBalance)
          : '',
    },
  });

  useEffect(() => {
    if (open) {
      setExceededAmount(null);
      reset({
        amount: isRecharge
          ? '500'
          : availableBalance > 0
            ? String(availableBalance)
            : '',
      });
    }
  }, [open, isRecharge, availableBalance, reset]);

  const rawWatchedAmount = watch('amount');
  const parsedAmount =
    rawWatchedAmount && /^\d+$/.test(rawWatchedAmount.trim())
      ? Number(rawWatchedAmount.trim())
      : null;

  const previewMessage =
    parsedAmount && parsedAmount > 0
      ? isRecharge
        ? buildRechargeWhatsAppMessage(parsedAmount, publicId)
        : buildWithdrawWhatsAppMessage(parsedAmount, publicId)
      : isRecharge
        ? buildRechargeWhatsAppMessage(500, publicId)
        : buildWithdrawWhatsAppMessage(200, publicId);

  const generalContactUrl = buildWhatsAppUrl(
    buildGeneralSupportWhatsAppMessage(publicId),
  );

  const onSubmit = (rawValues: unknown) => {
    const parsed = amountFormSchema.safeParse(rawValues);
    if (!parsed.success) return;

    const amount = parsed.data.amount;

    if (!isRecharge && amount > availableBalance) {
      setExceededAmount(amount);
      return;
    }

    setExceededAmount(null);
    const message = isRecharge
      ? buildRechargeWhatsAppMessage(amount, publicId)
      : buildWithdrawWhatsAppMessage(amount, publicId);

    const whatsappUrl = buildWhatsAppUrl(message);
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const quickAmounts = isRecharge ? [100, 200, 500, 1000] : [100, 200, 500];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
              isRecharge
                ? 'border-mint-border bg-mint text-forest'
                : 'border-gold-edge/40 bg-gold-light text-petrol'
            }`}
          >
            {isRecharge ? (
              <ArrowDownLeft className="h-5 w-5" aria-hidden="true" />
            ) : (
              <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
            )}
          </div>
          <div>
            <DialogTitle>
              {isRecharge ? 'Recargar monedas' : 'Retirar monedas'}
            </DialogTitle>
            <p className="text-xs font-bold text-petrol-muted">
              Tu ID:{' '}
              <span className="font-extrabold text-forest tabular-nums">
                {publicId}
              </span>
            </p>
          </div>
        </div>

        <DialogDescription>
          Indica el importe y se abrirá WhatsApp con el administrador (
          {APP_CONFIG.adminWhatsapp.displayNumber}). Tú revisas el mensaje y
          decides si lo envías.
        </DialogDescription>

        {/* Estado informativo si es retiro y el saldo disponible es cero */}
        {!isRecharge && availableBalance === 0 && (
          <div
            role="status"
            className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0 text-amber-700"
                aria-hidden="true"
              />
              <div className="space-y-1.5">
                <p className="font-extrabold text-amber-900">
                  Tu saldo disponible actual es 0 monedas
                </p>
                <p className="leading-relaxed text-amber-900/90 font-medium">
                  No puedes solicitar un retiro porque aún no tienes monedas
                  disponibles. Si tienes dudas sobre tu saldo, escribe al
                  contacto general del administrador.
                </p>
                <a
                  href={generalContactUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-amber-400 bg-white px-3 py-1.5 text-xs font-extrabold text-petrol hover:bg-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
                >
                  <MessageCircle className="h-4 w-4 text-forest" aria-hidden="true" />
                  <span>Contacto general por WhatsApp</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-3.5">
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="coins-amount-input"
                className="block text-xs font-extrabold text-petrol"
              >
                Importe en monedas
              </label>
              <span className="text-xs font-bold text-petrol-muted tabular-nums">
                Disponible:{' '}
                <strong className="text-forest">{availableBalance}</strong>
              </span>
            </div>

            <Input
              id="coins-amount-input"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              placeholder={isRecharge ? 'Ej: 500' : 'Ej: 200'}
              hasError={Boolean(errors.amount || exceededAmount !== null)}
              aria-invalid={Boolean(errors.amount || exceededAmount !== null)}
              aria-describedby={
                errors.amount
                  ? 'coins-amount-error'
                  : exceededAmount !== null
                    ? 'coins-exceeded-error'
                    : undefined
              }
              className="tabular-nums font-extrabold text-lg"
              {...register('amount', {
                onChange: () => {
                  if (exceededAmount !== null) setExceededAmount(null);
                },
              })}
            />

            {errors.amount && (
              <p
                id="coins-amount-error"
                role="alert"
                className="mt-1 text-xs font-bold text-rose-700"
              >
                {errors.amount.message}
              </p>
            )}

            {exceededAmount !== null && !errors.amount && (
              <div
                id="coins-exceeded-error"
                role="alert"
                className="mt-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950 space-y-2"
              >
                <p className="font-extrabold text-rose-900">
                  La cantidad solicitada ({exceededAmount} monedas) supera tu
                  saldo disponible ({availableBalance} monedas).
                </p>
                <p className="font-medium text-rose-900/90 leading-relaxed">
                  Solo puedes solicitar retiros por un monto entero igual o menor
                  a tu disponible.
                </p>
                <a
                  href={generalContactUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-3 py-1.5 font-extrabold text-petrol hover:bg-rose-100/50"
                >
                  <MessageCircle className="h-4 w-4 text-forest" aria-hidden="true" />
                  <span>Contactar al administrador por WhatsApp</span>
                </a>
              </div>
            )}

            {/* Botones rápidos de importe con altura táctil >= 44px */}
            <div className="mt-2 flex flex-wrap gap-2">
              {quickAmounts.map((qty) => (
                <button
                  key={qty}
                  type="button"
                  onClick={() => {
                    setExceededAmount(null);
                    setValue('amount', String(qty), { shouldValidate: true });
                  }}
                  className="min-h-[44px] rounded-xl border border-ivory-border bg-ivory px-3.5 py-1.5 text-xs font-extrabold text-petrol hover:border-forest hover:bg-mint-soft hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest tabular-nums"
                >
                  +{qty}
                </button>
              ))}
            </div>
          </div>

          {/* Vista previa del mensaje */}
          <div className="rounded-xl border border-mint-border bg-mint-soft p-3">
            <p className="text-[11px] font-extrabold uppercase tracking-wider text-petrol-muted">
              Mensaje para WhatsApp
            </p>
            <p className="mt-0.5 text-xs font-bold text-petrol break-words">
              «{previewMessage}»
            </p>
          </div>

          {/* Aclaración obligatoria */}
          <div className="flex items-start gap-2 rounded-xl border border-ivory-border bg-ivory p-2.5 text-[11px] font-medium text-petrol-muted">
            <ShieldCheck
              className="mt-0.5 h-4 w-4 shrink-0 text-forest"
              aria-hidden="true"
            />
            <p className="leading-relaxed">
              <strong className="font-bold text-petrol">
                El administrador revisará tu solicitud por WhatsApp.
              </strong>{' '}
              Abrir el chat no acredita, descuenta ni reserva monedas.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button type="submit" variant="default">
              <MessageCircle className="h-4 w-4" aria-hidden="true" />
              <span>Continuar a WhatsApp</span>
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
