import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { SessionEstablishmentError, authErrorMessage, authSessionClient } from '@/features/auth/auth-session';
import type { User } from '@/shared/types/common';

type AuthContextValue = {
  user: User | null;
  role: User['role'] | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  csrfToken: string | null;
  authError: string | null;
  login: (email: string, password: string) => Promise<User>;
  register: (payload: {
    fullName: string;
    group: string;
    email: string;
    password: string;
  }) => Promise<User>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
  clearAuthError: () => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [csrfToken, setCsrfToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    void authSessionClient.initialize().then((session) => {
      if (!mounted) return;
      setUser(session.user);
      setCsrfToken(session.csrfToken);
      setAuthError(session.error);
      setIsLoading(false);
    });

    return () => {
      mounted = false;
    };
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<User> => {
    setAuthError(null);
    try {
      const session = await authSessionClient.login(email.trim().toLowerCase(), password);
      setUser(session.user);
      setCsrfToken(session.csrfToken);
      return session.user;
    } catch (error) {
      if (error instanceof SessionEstablishmentError) {
        setUser(error.user);
        setCsrfToken(null);
        setAuthError(authErrorMessage(error.originalError));
      }
      throw error;
    }
  }, []);

  const register = useCallback(async (payload: {
    fullName: string;
    group: string;
    email: string;
    password: string;
  }): Promise<User> => {
    setAuthError(null);
    try {
      const session = await authSessionClient.register({
        fullName: payload.fullName.trim(),
        group: payload.group.trim(),
        email: payload.email.trim().toLowerCase(),
        password: payload.password,
      });
      setUser(session.user);
      setCsrfToken(session.csrfToken);
      return session.user;
    } catch (error) {
      if (error instanceof SessionEstablishmentError) {
        setUser(error.user);
        setCsrfToken(null);
        setAuthError(authErrorMessage(error.originalError));
      }
      throw error;
    }
  }, []);

  const logout = useCallback(async (): Promise<void> => {
    setAuthError(null);
    try {
      await authSessionClient.logout(csrfToken ?? undefined);
      setUser(null);
      setCsrfToken(null);
      setAuthError(null);
    } catch (error) {
      // Keep user and token intact unless the server confirms the revocation.
      setAuthError(authErrorMessage(error));
      throw error;
    }
  }, [csrfToken]);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    setIsLoading(true);
    try {
      const session = await authSessionClient.refresh();
      if (session.error) {
        // A transport failure is not proof that the user is a guest.
        setAuthError(session.error);
        if (session.user) {
          setUser(session.user);
          setCsrfToken(session.csrfToken);
        }
        return session.user ?? user;
      }

      setUser(session.user);
      setCsrfToken(session.csrfToken);
      setAuthError(null);
      return session.user;
    } finally {
      setIsLoading(false);
    }
  }, [user]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    role: user?.role ?? null,
    isLoading,
    isAuthenticated: user !== null,
    csrfToken,
    authError,
    login,
    register,
    logout,
    refreshUser,
    clearAuthError,
  }), [user, isLoading, csrfToken, authError, login, register, logout, refreshUser, clearAuthError]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext) ?? null;
}

export function useAuth(): AuthContextValue {
  const context = useOptionalAuth();
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
