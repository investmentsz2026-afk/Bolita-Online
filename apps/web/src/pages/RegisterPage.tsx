import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertCircle,
  ArrowLeft,
  Gift,
  Loader2,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  ApiError,
  apiRequest,
  ReferralLookupResponse,
  RegistrationBonusInfo,
  UserProfile,
  WelcomePromoResponse,
} from '../lib/api';
import {
  captureReferralFromSearch,
  clearStoredReferralCode,
  getStoredReferralCode,
} from '../lib/referral';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';
import { AnimatedBackdrop } from '../components/AnimatedBackdrop';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

const registerFormSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2, 'El nombre visible debe tener al menos 2 caracteres.')
    .max(60, 'El nombre visible no puede superar 60 caracteres.'),
  email: z
    .string()
    .trim()
    .min(1, 'Ingresa tu correo electrónico.')
    .email('Ingresa un correo electrónico válido.'),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(128, 'La contraseña no puede superar 128 caracteres.'),
});

type RegisterFormValues = z.infer<typeof registerFormSchema>;

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { applyAuthenticatedUser, refreshSession } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [referrerInfo, setReferrerInfo] = useState<{
    publicId: string;
    displayName: string;
    bonusAmount: number;
    bonusAvailable: boolean;
  } | null>(null);
  const [welcomePromo, setWelcomePromo] = useState<WelcomePromoResponse | null>(
    null,
  );
  const [isCheckingPromo, setIsCheckingPromo] = useState<boolean>(true);

  const loadWelcomePromo = () => {
    apiRequest<WelcomePromoResponse>('/auth/welcome-promo', { method: 'GET' })
      .then((promo) => setWelcomePromo(promo))
      .catch(() => undefined)
      .finally(() => setIsCheckingPromo(false));
  };

  useEffect(() => {
    let mounted = true;
    const urlCode = captureReferralFromSearch(location.search);
    const activeRefCode = urlCode || getStoredReferralCode();

    if (activeRefCode) {
      apiRequest<ReferralLookupResponse>(
        `/auth/referral/${encodeURIComponent(activeRefCode)}`,
        { method: 'GET' },
      )
        .then((res) => {
          if (!mounted) return;
          if (res?.valid && res.referrer) {
            setReferrerInfo({
              publicId: res.referrer.publicId,
              displayName: res.referrer.displayName,
              bonusAmount: res.bonusAmount || 20,
              bonusAvailable: res.bonusAvailable !== false,
            });
            setIsCheckingPromo(false);
          } else {
            clearStoredReferralCode();
            setReferrerInfo(null);
            loadWelcomePromo();
          }
        })
        .catch(() => {
          if (!mounted) return;
          setIsCheckingPromo(false);
        });
    } else {
      loadWelcomePromo();
    }

    return () => {
      mounted = false;
    };
  }, [location.search]);

  const handleClearReferral = () => {
    clearStoredReferralCode();
    setReferrerInfo(null);
    loadWelcomePromo();
    if (location.search) {
      navigate('/registro', { replace: true });
    }
  };

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      displayName: '',
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: RegisterFormValues) => {
    setServerError(null);
    try {
      const payload = referrerInfo
        ? { ...values, referralCode: referrerInfo.publicId }
        : values;

      const response = await apiRequest<{
        user: UserProfile;
        csrfToken: string;
        bonus?: RegistrationBonusInfo | null;
      }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      clearStoredReferralCode();
      applyAuthenticatedUser(response.user, response.csrfToken);
      void refreshSession();

      if (response.bonus?.type === 'REFERRAL') {
        toast.success(`¡Cuenta creada con +${response.bonus.amount} monedas!`, {
          description: `Tú y ${response.bonus.referrerName || response.bonus.referrerPublicId} recibieron ${response.bonus.amount} monedas por invitación. Tu ID es ${response.user.publicId}.`,
          duration: 6000,
        });
      } else if (response.bonus?.type === 'WELCOME') {
        toast.success(`¡Bono de bienvenida: +${response.bonus.amount} monedas!`, {
          description: `Eres el jugador oficial #${response.bonus.slotNumber} de ${response.bonus.maxSlots}. Tu ID único es ${response.user.publicId}.`,
          duration: 6000,
        });
      } else {
        toast.success('¡Cuenta creada con éxito!', {
          description: `Tu ID único de jugador es ${response.user.publicId}`,
        });
      }

      navigate('/panel', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) {
          Object.entries(err.fieldErrors).forEach(([field, message]) => {
            if (
              field === 'displayName' ||
              field === 'email' ||
              field === 'password'
            ) {
              setError(field, { type: 'server', message });
            }
          });
        }
        setServerError(err.message);
      } else {
        setServerError(
          'No se pudo completar el registro. Verifica tu conexión e inténtalo de nuevo.',
        );
      }
    }
  };

  return (
    <div className="relative min-h-dvh text-slate-100 flex flex-col justify-between px-4 py-5">
      <AnimatedBackdrop />
      <div className="relative z-10 flex flex-1 flex-col justify-between">
      <div className="mx-auto w-full max-w-md">
        <div className="mb-4 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2 text-xs font-extrabold text-petrol-muted hover:text-forest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Volver al inicio</span>
          </Link>
          <BrandLogo variant="full" size="sm" />
        </div>

        <main className="casino-card-gold p-5 sm:p-6">
          <div className="mb-4">
            <h1 className="text-xl font-extrabold text-petrol">
              Crear cuenta de jugador
            </h1>
            <p className="mt-1 text-xs font-medium text-petrol-muted leading-relaxed">
              Recibirás al instante tu ID público único (ej.{' '}
              <span className="font-extrabold text-forest">BL-7K4M9Q</span>)
              para operar tus monedas por WhatsApp.
            </p>
          </div>

          {/* Tarjeta informativa de Bono por Invitación (+25/+25) o Bono Oficial (+50 primeros 200) */}
          {!isCheckingPromo && referrerInfo && (
            <div
              data-testid="register-referral-banner"
              className="mb-4 rounded-2xl border border-[#16E69A]/60 bg-gradient-to-br from-[#0A302B]/90 via-[#07203A]/95 to-[#051329]/95 p-3.5 shadow-[0_0_20px_rgba(22,230,154,0.16)]"
            >
              <div className="flex items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#16E69A]/60 bg-[#16E69A]/20 text-[#16E69A]">
                  <Gift className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-xs font-black uppercase tracking-wider text-[#16E69A]">
                      Invitado por {referrerInfo.displayName}
                    </p>
                    <button
                      type="button"
                      onClick={handleClearReferral}
                      title="Quitar enlace de invitación"
                      aria-label="Quitar enlace de invitación"
                      className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="mt-0.5 text-xs font-semibold text-white leading-snug">
                    ID{' '}
                    <span className="font-mono font-black text-[#FFC83D]">
                      {referrerInfo.publicId}
                    </span>{' '}
                    {referrerInfo.bonusAvailable ? (
                      <>
                        · Al crear tu cuenta,{' '}
                        <strong className="text-[#16E69A]">
                          tú y {referrerInfo.displayName} recibirán +{referrerInfo.bonusAmount} monedas
                        </strong>{' '}
                        automáticamente.
                      </>
                    ) : (
                      <>
                        · Este enlace ya completó sus 3 compartidas con bono; puedes crear tu cuenta normalmente sin bono adicional.
                      </>
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-300">
                    {referrerInfo.bonusAvailable
                      ? 'Este bono por invitación reemplaza el bono de bienvenida oficial de 20 monedas.'
                      : 'Las cuentas creadas desde enlaces compartidos no aplican al bono oficial de los primeros 200.'}
                  </p>
                </div>
              </div>
            </div>
          )}

          {!isCheckingPromo && !referrerInfo && welcomePromo?.isActive && (
            <div
              data-testid="register-welcome-banner"
              className="mb-4 rounded-2xl border border-[#FFC83D]/60 bg-gradient-to-br from-[#2B1F06]/85 via-[#141E38]/95 to-[#07142C]/95 p-3.5 shadow-[0_0_20px_rgba(255,200,61,0.14)]"
            >
              <div className="flex items-start gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FFC83D]/60 bg-[#FFC83D]/20 text-[#FFC83D]">
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <p className="text-xs font-black uppercase tracking-wider text-[#FFC83D]">
                      Bono de Bienvenida: +{welcomePromo.welcomeBonusAmount} monedas
                    </p>
                    <span className="rounded-full border border-[#FFC83D]/40 bg-[#FFC83D]/15 px-2 py-0.5 text-[10px] font-black text-[#FFF5CC] tabular-nums">
                      Quedan {welcomePromo.remainingSlots} de {welcomePromo.maxUsers}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs font-medium text-slate-200 leading-snug">
                    Recibirás{' '}
                    <strong className="text-[#FFC83D]">
                      {welcomePromo.welcomeBonusAmount} monedas gratis
                    </strong>{' '}
                    automáticamente al crear tu cuenta desde el enlace oficial (solo para los primeros {welcomePromo.maxUsers} usuarios).
                  </p>
                </div>
              </div>
            </div>
          )}

          {serverError && (
            <div
              role="alert"
              className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-400/60 bg-rose-500/20 p-3.5 text-xs font-semibold text-rose-200"
            >
              <AlertCircle
                className="mt-0.5 h-4 w-4 shrink-0 text-rose-600"
                aria-hidden="true"
              />
              <span>{serverError}</span>
            </div>
          )}

          <form
            onSubmit={handleSubmit(onSubmit)}
            noValidate
            className="space-y-3.5"
          >
            <div>
              <label
                htmlFor="register-displayName"
                className="mb-1 block text-xs font-bold text-petrol"
              >
                Nombre visible
              </label>
              <Input
                id="register-displayName"
                type="text"
                autoComplete="name"
                placeholder="Ej: Carlos Méndez"
                hasError={Boolean(errors.displayName)}
                aria-invalid={Boolean(errors.displayName)}
                aria-describedby={
                  errors.displayName ? 'register-displayName-error' : undefined
                }
                {...register('displayName')}
              />
              {errors.displayName && (
                <p
                  id="register-displayName-error"
                  role="alert"
                  className="mt-1 text-xs font-bold text-rose-300"
                >
                  {errors.displayName.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="register-email"
                className="mb-1 block text-xs font-bold text-petrol"
              >
                Correo electrónico
              </label>
              <Input
                id="register-email"
                type="email"
                autoComplete="email"
                placeholder="tucorreo@ejemplo.com"
                hasError={Boolean(errors.email)}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={
                  errors.email ? 'register-email-error' : undefined
                }
                {...register('email')}
              />
              {errors.email && (
                <p
                  id="register-email-error"
                  role="alert"
                  className="mt-1 text-xs font-bold text-rose-300"
                >
                  {errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="register-password"
                className="mb-1 block text-xs font-bold text-petrol"
              >
                Contraseña
              </label>
              <Input
                id="register-password"
                type="password"
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres"
                hasError={Boolean(errors.password)}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? 'register-password-error' : undefined
                }
                {...register('password')}
              />
              {errors.password ? (
                <p
                  id="register-password-error"
                  role="alert"
                  className="mt-1 text-xs font-bold text-rose-300"
                >
                  {errors.password.message}
                </p>
              ) : (
                <p className="mt-1 text-[11px] font-medium text-petrol-soft">
                  Mínimo 8 caracteres. Cifrada con Argon2id.
                </p>
              )}
            </div>

            <div className="pt-1.5">
              <Button
                type="submit"
                variant="default"
                size="full"
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      className="h-5 w-5 animate-spin"
                      aria-hidden="true"
                    />
                    <span>Creando tu cuenta...</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="h-5 w-5" aria-hidden="true" />
                    <span>Crear cuenta</span>
                  </>
                )}
              </Button>
            </div>
          </form>

          <div className="mt-5 border-t border-ivory-border pt-4 text-center text-xs font-medium text-petrol-muted">
            ¿Ya tienes una cuenta registrada?{' '}
            <Link
              to="/ingresar"
              className="font-extrabold text-forest hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest rounded"
            >
              Iniciar sesión
            </Link>
          </div>
        </main>
      </div>

      <p className="mt-4 text-center text-[11px] font-medium text-petrol-soft">
        El registro público crea exclusivamente cuentas de jugador.
      </p>
      </div>
    </div>
  );
};
