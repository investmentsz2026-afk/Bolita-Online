import React from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { Toaster } from 'sonner';
import { AuthProvider, useAuth } from './context/AuthContext';
import { OfflineBanner } from './components/OfflineBanner';
import { DemoModeBanner } from './components/DemoModeBanner';
import { AmbientCasinoBackground } from './components/AmbientCasinoBackground';
import { LandingPage } from './pages/LandingPage';
import { RegisterPage } from './pages/RegisterPage';
import { LoginPage } from './pages/LoginPage';
import {
  PlayerHomeTab,
  PlayerLayout,
  PlayerMovementsTab,
  PlayerProfileTab,
} from './pages/PlayerDashboardPage';
import { PlayerTableTab } from './pages/PlayerTableTab';
import { AdminPanelPage } from './pages/AdminPanelPage';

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

export const App: React.FC = () => {
  return (
    <AuthProvider>
      <AmbientCasinoBackground />
      <BrowserRouter>
        <DemoModeBanner />
        <OfflineBanner />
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
        <Toaster
          position="top-center"
          toastOptions={{
            className:
              '!bg-white !text-petrol !border !border-ivory-border !shadow-lg !font-sans',
          }}
        />
      </BrowserRouter>
    </AuthProvider>
  );
};
