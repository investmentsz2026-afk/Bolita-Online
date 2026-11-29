import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AlertCircle, ArrowLeft, Loader2, LogIn } from 'lucide-react';
import { toast } from 'sonner';
import { ApiError, apiRequest, UserProfile } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { BrandLogo } from '../components/BrandLogo';
import { AnimatedBackdrop } from '../components/AnimatedBackdrop';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';

const loginFormSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'Ingresa tu correo electrónico.')
    .email('Ingresa un correo electrónico válido.'),
  password: z.string().min(1, 'Ingresa tu contraseña.'),
});

type LoginFormValues = z.infer<typeof loginFormSchema>;

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const { applyAuthenticatedUser } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (values: LoginFormValues) => {
    setServerError(null);
    try {
      const response = await apiRequest<{
        user: UserProfile;
        csrfToken: string;
      }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(values),
      });

      applyAuthenticatedUser(response.user, response.csrfToken);
      toast.success(`Bienvenido, ${response.user.displayName}`);

      if (
        response.user.role === 'ADMINISTRADOR' ||
        response.user.role === 'MODERADOR'
      ) {
        navigate('/admin', { replace: true });
      } else {
        navigate('/panel', { replace: true });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.fieldErrors) {
          Object.entries(err.fieldErrors).forEach(([field, message]) => {
            if (field === 'email' || field === 'password') {
              setError(field, { type: 'server', message });
            }
          });
        }
        setServerError(err.message);
      } else {
        setServerError(
          'No se pudo iniciar sesión. Verifica tu conexión e inténtalo de nuevo.',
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
              Iniciar sesión
            </h1>
            <p className="mt-1 text-xs font-medium text-petrol-muted leading-relaxed">
              Ingresa con tu correo y contraseña para consultar tu saldo, tus
              movimientos y el estado de la mesa.
            </p>
          </div>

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
                htmlFor="login-email"
                className="mb-1 block text-xs font-bold text-petrol"
              >
                Correo electrónico
              </label>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="tucorreo@ejemplo.com"
                hasError={Boolean(errors.email)}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={
                  errors.email ? 'login-email-error' : undefined
                }
                {...register('email')}
              />
              {errors.email && (
                <p
                  id="login-email-error"
                  role="alert"
                  className="mt-1 text-xs font-bold text-rose-300"
                >
                  {errors.email.message}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1 block text-xs font-bold text-petrol"
              >
                Contraseña
              </label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                placeholder="Tu contraseña"
                hasError={Boolean(errors.password)}
                aria-invalid={Boolean(errors.password)}
                aria-describedby={
                  errors.password ? 'login-password-error' : undefined
                }
                {...register('password')}
              />
              {errors.password && (
                <p
                  id="login-password-error"
                  role="alert"
                  className="mt-1 text-xs font-bold text-rose-300"
                >
                  {errors.password.message}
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
                    <span>Verificando acceso...</span>
                  </>
                ) : (
                  <>
                    <LogIn className="h-5 w-5" aria-hidden="true" />
                    <span>Iniciar sesión</span>
                  </>
                )}
              </Button>
            </div>
          </form>

          <div className="mt-5 border-t border-ivory-border pt-4 text-center text-xs font-medium text-petrol-muted">
            ¿Todavía no tienes cuenta?{' '}
            <Link
              to="/registro"
              className="font-extrabold text-forest hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-forest rounded"
            >
              Crear cuenta gratis
            </Link>
          </div>
        </main>
      </div>

      <p className="mt-4 text-center text-[11px] font-medium text-petrol-soft">
        Sesión segura protegida mediante cookie HttpOnly.
      </p>
      </div>
    </div>
  );
};
