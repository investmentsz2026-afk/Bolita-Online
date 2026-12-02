import React, { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  CircleDot,
  Download,
  ExternalLink,
  Gift,
  LogIn,
  MessageCircle,
  Shield,
  Smartphone,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  APP_CONFIG,
  buildGeneralSupportWhatsAppMessage,
  buildWhatsAppUrl,
} from '../config/constants';
import { useAuth } from '../context/AuthContext';
import {
  apiRequest,
  ReferralLookupResponse,
  WelcomePromoResponse,
} from '../lib/api';
import {
  BeforeInstallPromptEvent,
  captureReferralFromSearch,
  clearDeferredInstallPrompt,
  clearStoredReferralCode,
  getStoredReferralCode,
  subscribeInstallPrompt,
} from '../lib/referral';
import { BrandLogo } from '../components/BrandLogo';
import { AnimatedBackdrop } from '../components/AnimatedBackdrop';
import { RouletteIllustration } from '../components/RouletteIllustration';
import { Button } from '../components/ui/Button';

export const LandingPage: React.FC = () => {
  const { user } = useAuth();
  const location = useLocation();
  const [tableStatusLabel, setTableStatusLabel] = useState<string>(
    APP_CONFIG.tableClosedLabel,
  );
  const [welcomePromo, setWelcomePromo] = useState<WelcomePromoResponse | null>(
    null,
  );
  const [referrerInfo, setReferrerInfo] = useState<{
    publicId: string;
    displayName: string;
    bonusAmount: number;
    bonusAvailable: boolean;
  } | null>(null);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeInstallPrompt(setInstallPrompt);
    return unsubscribe;
  }, []);

  useEffect(() => {
    let mounted = true;
    apiRequest<{ statusLabel?: string }>('/table/status', { method: 'GET' })
      .then((res) => {
        if (mounted && res?.statusLabel) {
          setTableStatusLabel(res.statusLabel);
        }
      })
      .catch(() => undefined);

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
          } else {
            clearStoredReferralCode();
            setReferrerInfo(null);
            // Si el código ya no es válido, mostrar promo oficial
            apiRequest<WelcomePromoResponse>('/auth/welcome-promo', {
              method: 'GET',
            })
              .then((promo) => {
                if (mounted) setWelcomePromo(promo);
              })
              .catch(() => undefined);
          }
        })
        .catch(() => undefined);
    } else {
      apiRequest<WelcomePromoResponse>('/auth/welcome-promo', {
        method: 'GET',
      })
        .then((promo) => {
          if (mounted) setWelcomePromo(promo);
        })
        .catch(() => undefined);
    }

    return () => {
      mounted = false;
    };
  }, [location.search]);

  const handleInstallPwa = async () => {
    if (installPrompt) {
      try {
        await installPrompt.prompt();
        const choice = await installPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          toast.success(
            referrerInfo && referrerInfo.bonusAvailable
              ? `¡App instalada! Al crear tu cuenta recibirás ${referrerInfo.bonusAmount} monedas por invitación de ${referrerInfo.displayName}.`
              : '¡Bolita Online instalada en tu celular!',
          );
          clearDeferredInstallPrompt();
        }
      } catch {
        // Ignorar si el navegador cancela
      }
      return;
    }

    toast.info('Cómo instalar la app en tu celular', {
      description:
        'Abre el menú de tu navegador (⋮ o compartir) y pulsa «Instalar aplicación» o «Agregar a pantalla de inicio». Tu bono quedará guardado.',
      duration: 6000,
    });
  };

  const whatsappContactUrl = buildWhatsAppUrl(
    buildGeneralSupportWhatsAppMessage(user?.publicId),
  );

  const steps = [
    {
      stepNumber: '1',
      title: 'Crea tu cuenta y recibe tu ID',
      description:
        'Obtén al instante un código único fácil de dictar y copiar (ej. BL-7K4M9Q).',
    },
    {
      stepNumber: '2',
      title: 'Recarga o retira por WhatsApp',
      description:
        'Indica el importe desde tu perfil y coordina directamente con el administrador.',
    },
    {
      stepNumber: '3',
      title: 'Elige tu número en la ronda activa',
      description:
        'Participa del 1 al 100 cuando abra la mesa. Cada 1 hora se revela el número ganador.',
    },
  ];

  return (
    <div className="relative min-h-dvh text-slate-100 flex flex-col">
      <AnimatedBackdrop />
      <div className="relative z-10 flex min-h-dvh flex-col">
      {/* Encabezado compacto con el logo oficial adjunto */}
      <header className="border-b border-amber-400/20 bg-[#050C1B]/90 backdrop-blur-lg">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-2.5">
          <Link
            to="/"
            className="inline-flex items-center rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest"
            aria-label="Inicio de Bolita Online"
          >
            <BrandLogo variant="full" size="md" />
          </Link>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                {(user.role === 'ADMINISTRADOR' ||
                  user.role === 'MODERADOR') && (
                  <Button asChild variant="secondary" size="sm">
                    <Link to="/admin">
                      <Shield className="h-4 w-4 text-forest" />
                      <span>Caja</span>
                    </Link>
                  </Button>
                )}
                <Button asChild variant="default" size="sm">
                  <Link to="/panel">Mi cuenta</Link>
                </Button>
              </>
            ) : (
              <Button asChild variant="secondary" size="sm">
                <Link to="/ingresar">
                  <LogIn className="h-4 w-4 text-forest" />
                  <span>Iniciar sesión</span>
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pt-3 pb-10 md:py-10">
        {/* Bloque principal (First fold): A 360x800 muestra logo, propuesta, rueda en perspectiva, Crear cuenta e Iniciar sesión sin desplazar */}
        <section
          aria-label="Presentación principal"
          className="grid grid-cols-1 items-center gap-4 lg:grid-cols-12 lg:gap-10"
        >
          <div className="space-y-3 lg:col-span-6">
            {/* Estado real devuelto por la API */}
            <div className="inline-flex items-center gap-2 rounded-full border border-mint-border bg-mint px-3 py-1 text-xs font-extrabold text-petrol">
              <span
                className="h-2 w-2 rounded-full bg-gold-dark"
                aria-hidden="true"
              />
              <span data-testid="landing-table-status">
                Mesa: {tableStatusLabel}
              </span>
            </div>

            <div className="space-y-1.5">
              <h1 className="text-2xl font-extrabold tracking-tight text-petrol sm:text-4xl lg:text-[42px] lg:leading-[1.12]">
                Elige tu número del 1 al 100
              </h1>
              <p className="text-sm font-semibold leading-snug text-petrol-muted sm:text-base">
                Cada 1 hora se revela el número ganador
              </p>
            </div>

            {/* Banner dinámico de Invitación (+25/+25) o Bono Oficial (+50 primeros 200) */}
            {!user && referrerInfo && (
              <div className="rounded-2xl border border-[#16E69A]/60 bg-gradient-to-br from-[#0A302B]/90 via-[#07203A]/95 to-[#051329]/95 p-3.5 shadow-[0_0_24px_rgba(22,230,154,0.16)] space-y-2.5">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#16E69A]/60 bg-[#16E69A]/20 text-[#16E69A]">
                    <Gift className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black uppercase tracking-wider text-[#16E69A]">
                      Invitación especial de {referrerInfo.displayName}
                    </p>
                    <p className="mt-0.5 text-xs font-semibold text-white leading-snug">
                      ID{' '}
                      <span className="font-mono font-black text-[#FFC83D]">
                        {referrerInfo.publicId}
                      </span>{' '}
                      {referrerInfo.bonusAvailable ? (
                        <>
                          te invitó. Instala la app o crea tu cuenta desde este enlace y{' '}
                          <strong className="text-[#16E69A]">
                            ambos recibirán {referrerInfo.bonusAmount} monedas gratis
                          </strong>{' '}
                          automáticamente.
                        </>
                      ) : (
                        <>
                          te invitó a unirte a Bolita Online. Este enlace ya completó sus 3 bonos de invitación, pero puedes instalar la app y crear tu cuenta normalmente.
                        </>
                      )}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={handleInstallPwa}
                    className="border-[#16E69A]/50 text-[#6EE7B7] hover:text-white"
                  >
                    <Download className="h-4 w-4" />
                    <span>Instalar app desde este enlace</span>
                  </Button>
                </div>
              </div>
            )}

            {!user && !referrerInfo && welcomePromo?.isActive && (
              <div className="rounded-2xl border border-[#FFC83D]/55 bg-gradient-to-br from-[#2B1F06]/85 via-[#141E38]/95 to-[#07142C]/95 p-3.5 shadow-[0_0_22px_rgba(255,200,61,0.14)]">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#FFC83D]/60 bg-[#FFC83D]/20 text-[#FFC83D]">
                    <Sparkles className="h-5 w-5" />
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
                      Exclusivo para los primeros {welcomePromo.maxUsers} usuarios que se registren desde el enlace oficial de la app.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* En móvil la rueda va integrada aquí para que la ilustración y los dos botones quepan en 360x800 */}
            <div className="py-0.5 lg:hidden">
              <RouletteIllustration />
            </div>

            {/* Acciones principales con profundidad táctil */}
            <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
              {user ? (
                <>
                  <Button asChild variant="default" size="lg">
                    <Link to="/panel">Ir a mi panel de jugador</Link>
                  </Button>
                  {(user.role === 'ADMINISTRADOR' ||
                    user.role === 'MODERADOR') && (
                    <Button asChild variant="secondary" size="lg">
                      <Link to="/admin">Abrir caja administrativa</Link>
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Button
                    asChild
                    variant="default"
                    size="lg"
                    data-testid="landing-create-account-btn"
                  >
                    <Link
                      to={
                        referrerInfo
                          ? `/registro?ref=${encodeURIComponent(referrerInfo.publicId)}`
                          : '/registro'
                      }
                    >
                      <UserPlus className="h-5 w-5" aria-hidden="true" />
                      <span>
                        {referrerInfo
                          ? referrerInfo.bonusAvailable
                            ? `Crear cuenta (+${referrerInfo.bonusAmount} monedas)`
                            : 'Crear cuenta'
                          : welcomePromo?.isActive
                            ? `Crear cuenta (+${welcomePromo.welcomeBonusAmount} monedas)`
                            : 'Crear cuenta'}
                      </span>
                    </Link>
                  </Button>
                  <Button
                    asChild
                    variant="secondary"
                    size="lg"
                    data-testid="landing-login-btn"
                  >
                    <Link to="/ingresar">
                      <LogIn className="h-5 w-5 text-forest" aria-hidden="true" />
                      <span>Iniciar sesión</span>
                    </Link>
                  </Button>
                </>
              )}
            </div>
          </div>

          {/* En escritorio, texto y rueda van lado a lado aprovechando el ancho */}
          <div className="hidden lg:col-span-6 lg:flex lg:justify-center">
            <div className="w-full max-w-[420px] casino-card-gold p-6">
              <RouletteIllustration />
            </div>
          </div>
        </section>

        {/* Sección: Cómo funciona en 3 pasos breves */}
        <section
          aria-labelledby="como-funciona-heading"
          className="mt-8 border-t border-ivory-border pt-7 md:mt-12"
        >
          <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2
                id="como-funciona-heading"
                className="text-lg font-extrabold text-petrol sm:text-xl"
              >
                Cómo funciona
              </h2>
              <p className="text-xs font-medium text-petrol-muted">
                Un proceso claro desde tu celular en tres pasos.
              </p>
            </div>
            <span className="text-xs font-bold text-forest">
              Elige un número del 1 al 100. Cada 1 hora se revela el número ganador.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {steps.map((step) => (
              <article
                key={step.stepNumber}
                className="casino-card p-4"
              >
                <div className="mb-2.5 inline-flex h-8 w-8 items-center justify-center rounded-xl border border-mint-border bg-mint font-extrabold text-sm text-forest tabular-nums">
                  {step.stepNumber}
                </div>
                <h3 className="text-sm font-extrabold text-petrol">
                  {step.title}
                </h3>
                <p className="mt-1 text-xs font-medium leading-relaxed text-petrol-muted">
                  {step.description}
                </p>
              </article>
            ))}
          </div>
        </section>

        {/* Contacto por WhatsApp e instalación PWA */}
        <section
          aria-labelledby="contacto-whatsapp-heading"
          className="mt-6 grid grid-cols-1 gap-3.5 md:grid-cols-2"
        >
          <div className="casino-card p-4 flex flex-col justify-between gap-3">
            <div>
              <h2
                id="contacto-whatsapp-heading"
                className="text-sm font-extrabold text-petrol"
              >
                Contacto directo por WhatsApp
              </h2>
              <p className="mt-1 text-xs font-medium leading-relaxed text-petrol-muted">
                ¿Necesitas ayuda con tu registro o tienes consultas sobre la
                mesa? Escribe al administrador al{' '}
                <strong className="font-bold text-petrol tabular-nums">
                  {APP_CONFIG.adminWhatsapp.displayNumber}
                </strong>
                .
              </p>
            </div>
            <div>
              <Button asChild variant="outline" size="sm">
                <a
                  href={whatsappContactUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle className="h-4 w-4" aria-hidden="true" />
                  <span>Escribir al administrador</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </Button>
            </div>
          </div>

          <div className="casino-card p-4 flex flex-col justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-gold-edge/30 bg-gold-light text-petrol">
                <Smartphone className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-petrol">
                  Instálala en tu celular
                </h2>
                <p className="mt-1 text-xs font-medium leading-relaxed text-petrol-muted">
                  Agrégala a tu pantalla de inicio desde el menú del navegador
                  («Instalar aplicación» o «Agregar a inicio») para abrirla a
                  pantalla completa.
                </p>
              </div>
            </div>
            <div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleInstallPwa}
              >
                <Download className="h-4 w-4 text-forest" aria-hidden="true" />
                <span>Instalar app en mi celular</span>
              </Button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-amber-400/20 bg-[#050C1B]/95 py-4 text-xs font-medium text-slate-400">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 sm:flex-row">
          <div className="flex items-center gap-2">
            <BrandLogo variant="symbol" size="sm" />
            <span className="font-bold text-petrol">Bolita Online</span>
          </div>
          <a
            href={whatsappContactUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-forest hover:underline tabular-nums"
          >
            WhatsApp: {APP_CONFIG.adminWhatsapp.displayNumber}
          </a>
        </div>
      </footer>
      </div>
    </div>
  );
};
