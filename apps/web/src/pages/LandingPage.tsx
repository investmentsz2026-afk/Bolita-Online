import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CircleDot,
  ExternalLink,
  LogIn,
  MessageCircle,
  Shield,
  Smartphone,
  UserPlus,
} from 'lucide-react';
import {
  APP_CONFIG,
  buildGeneralSupportWhatsAppMessage,
  buildWhatsAppUrl,
} from '../config/constants';
import { useAuth } from '../context/AuthContext';
import { apiRequest } from '../lib/api';
import { BrandLogo } from '../components/BrandLogo';
import { RouletteIllustration } from '../components/RouletteIllustration';
import { Button } from '../components/ui/Button';

export const LandingPage: React.FC = () => {
  const { user } = useAuth();
  const [tableStatusLabel, setTableStatusLabel] = useState<string>(
    APP_CONFIG.tableClosedLabel,
  );

  useEffect(() => {
    let mounted = true;
    apiRequest<{ statusLabel?: string }>('/table/status', { method: 'GET' })
      .then((res) => {
        if (mounted && res?.statusLabel) {
          setTableStatusLabel(res.statusLabel);
        }
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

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
        'Participa del 1 al 100 cuando abra la mesa y consulta el resultado cada hora.',
    },
  ];

  return (
    <div className="min-h-dvh bg-ivory text-petrol flex flex-col">
      {/* Encabezado compacto con el logo oficial adjunto */}
      <header className="border-b border-ivory-border bg-white/90 backdrop-blur">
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
                Cada hora se revela un ganador para toda la mesa.
              </p>
            </div>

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
                    <Link to="/registro">
                      <UserPlus className="h-5 w-5" aria-hidden="true" />
                      <span>Crear cuenta</span>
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
            <div className="w-full max-w-[420px] rounded-3xl border border-ivory-border bg-white p-6 shadow-card">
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
              Elige un número del 1 al 100. Cada hora se revela un ganador para
              toda la mesa.
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {steps.map((step) => (
              <article
                key={step.stepNumber}
                className="rounded-2xl border border-ivory-border bg-white p-4 shadow-card"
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
          <div className="rounded-2xl border border-ivory-border bg-white p-4 shadow-card flex flex-col justify-between gap-3">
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

          <div className="rounded-2xl border border-ivory-border bg-white p-4 shadow-card flex items-start gap-3">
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
        </section>
      </main>

      <footer className="border-t border-ivory-border bg-white py-4 text-xs font-medium text-petrol-muted">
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
  );
};
