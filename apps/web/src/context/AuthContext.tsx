import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  apiRequest,
  AuthMeResponse,
  PlayerMovementItem,
  PublicRoundInfo,
  ReferralStats,
  setInMemoryCsrfToken,
  UserProfile,
} from '../lib/api';

interface AuthContextValue {
  user: UserProfile | null;
  movements: PlayerMovementItem[];
  referralStats: ReferralStats | null;
  isLoading: boolean;
  isRefreshing: boolean;
  tableStatusLabel: string;
  activeRound: PublicRoundInfo | null;
  previousClosedRound: PublicRoundInfo | null;
  serverTimeOffsetMs: number;
  refreshSession: () => Promise<UserProfile | null>;
  applyAuthenticatedUser: (user: UserProfile, csrfToken: string) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [movements, setMovements] = useState<PlayerMovementItem[]>([]);
  const [referralStats, setReferralStats] = useState<ReferralStats | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [tableStatusLabel, setTableStatusLabel] = useState<string>(
    'Consultando estado de la mesa...',
  );
  const [activeRound, setActiveRound] = useState<PublicRoundInfo | null>(null);
  const [previousClosedRound, setPreviousClosedRound] =
    useState<PublicRoundInfo | null>(null);
  const [serverTimeOffsetMs, setServerTimeOffsetMs] = useState<number>(0);

  const refreshSession = useCallback(async (): Promise<UserProfile | null> => {
    setIsRefreshing(true);
    try {
      const data = await apiRequest<AuthMeResponse>('/auth/me', {
        method: 'GET',
      });
      setUser(data.user);
      setMovements(Array.isArray(data.movements) ? data.movements : []);
      setReferralStats(data.referralStats ?? null);
      setInMemoryCsrfToken(data.csrfToken);
      if (data.tableState?.statusLabel) {
        setTableStatusLabel(data.tableState.statusLabel);
      }
      setActiveRound(data.tableState?.activeRound ?? null);
      setPreviousClosedRound(data.tableState?.previousClosedRound ?? null);
      if (data.tableState?.serverTime) {
        const srvMs = new Date(data.tableState.serverTime).getTime();
        if (!Number.isNaN(srvMs)) {
          setServerTimeOffsetMs(srvMs - Date.now());
        }
      }
      return data.user;
    } catch {
      setUser(null);
      setMovements([]);
      setReferralStats(null);
      setInMemoryCsrfToken(null);
      return null;
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  // Al regresar de WhatsApp (cuando la pestaña recupera foco o pasa a visible), actualiza saldos y movimientos desde la API
  useEffect(() => {
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        refreshSession();
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('online', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);

    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('online', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [refreshSession]);

  const applyAuthenticatedUser = useCallback(
    (nextUser: UserProfile, csrfToken: string) => {
      setUser(nextUser);
      setMovements([]);
      setInMemoryCsrfToken(csrfToken);
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // Incluso si la red falla al cerrar sesión, limpiamos el estado local en memoria
    } finally {
      setUser(null);
      setMovements([]);
      setReferralStats(null);
      setInMemoryCsrfToken(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        movements,
        referralStats,
        isLoading,
        isRefreshing,
        tableStatusLabel,
        activeRound,
        previousClosedRound,
        serverTimeOffsetMs,
        refreshSession,
        applyAuthenticatedUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth debe usarse dentro de un AuthProvider');
  }
  return ctx;
}
