import React, { Suspense, lazy, useEffect } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OfflineBanner } from './components/OfflineBanner';
import { DemoModeBanner } from './components/DemoModeBanner';
import { captureReferralFromSearch } from './lib/referral';

const LandingPage = lazy(() =>
  import('./pages/LandingPage').then((m) => ({ default: m.LandingPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const PlayerLayout = lazy(() =>
  import('./pages/PlayerDashboardPage').then((m) => ({
    default: m.PlayerLayout,
  })),
);
const PlayerHomeTab = lazy(() =>
  import('./pages/PlayerDashboardPage').then((m) => ({
    default: m.PlayerHomeTab,
  })),
);
const PlayerMovementsTab = lazy(() =>
  import('./pages/PlayerDashboardPage').then((m) => ({
    default: m.PlayerMovementsTab,
  })),
);
const PlayerProfileTab = lazy(() =>
  import('./pages/PlayerDashboardPage').then((m) => ({
    default: m.PlayerProfileTab,
  })),
);
const PlayerTableTab = lazy(() =>
  import('./pages/PlayerTableTab').then((m) => ({
    default: m.PlayerTableTab,
  })),
);
const AdminPanelPage = lazy(() =>
  import('./pages/AdminPanelPage').then((m) => ({
    default: m.AdminPanelPage,
  })),
);

const FullScreenLoader: React.FC = () => (
  <div className="min-h-dvh text-white flex flex-col items-center justify-center gap-3 px-4">
    <Loader2
      className="h-9 w-9 animate-spin text-amber-400"
      aria-hidden="true"
    />
    <p className="text-sm font-extrabold text-amber-300">
      Cargando Bolita Online...
    </p>
  </div>
);

const ProtectedRoute: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isLoading } = useAuth();
  if (isLoading) return <FullScreenLoader />;
  if (!user) return <Navigate to="/ingresar" replace />;
  return <>{children}</>;
};

const GuestOnlyRoute: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, isLoading } = useAuth();
  if (isLoading) return <FullScreenLoader />;
  if (user) {
    return (
      <Navigate
        to={
          user.role === 'ADMINISTRADOR' || user.role === 'MODERADOR'
            ? '/admin'
            : '/panel'
        }
        replace
      />
    );
  }
  return <>{children}</>;
};

const ReferralCaptureEffect: React.FC = () => {
  const location = useLocation();
  useEffect(() => {
    if (location.search) {
      captureReferralFromSearch(location.search);
    }
  }, [location.search]);
  return null;
};

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <BrowserRouter>
        <ReferralCaptureEffect />
        <DemoModeBanner />
        <OfflineBanner />
        <Suspense fallback={<FullScreenLoader />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route
              path="/registro"
              element={
                <GuestOnlyRoute>
                  <RegisterPage />
                </GuestOnlyRoute>
              }
            />
            <Route
              path="/ingresar"
              element={
                <GuestOnlyRoute>
                  <LoginPage />
                </GuestOnlyRoute>
              }
            />
            <Route
              path="/panel"
              element={
                <ProtectedRoute>
                  <PlayerLayout />
                </ProtectedRoute>
              }
            >
              <Route index element={<PlayerHomeTab />} />
              <Route path="mesa" element={<PlayerTableTab />} />
              <Route path="movimientos" element={<PlayerMovementsTab />} />
              <Route path="perfil" element={<PlayerProfileTab />} />
            </Route>
            <Route
              path="/admin"
              element={
                <ProtectedRoute>
                  <AdminPanelPage />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        <Toaster
          theme="dark"
          position="top-center"
          toastOptions={{
            className:
              '!bg-[#081A3D] !text-white !border !border-[#FFC83D]/60 !shadow-[0_10px_28px_rgba(0,0,0,0.75)] !font-sans',
          }}
        />
      </BrowserRouter>
    </AuthProvider>
  );
};
