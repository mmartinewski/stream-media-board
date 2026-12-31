import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { api, setCsrfToken } from '../lib/api';

interface AuthState {
  loading: boolean;
  configured: boolean;
  authenticated: boolean;
  error: string | null;
}

interface AuthContextValue extends AuthState {
  refresh: () => Promise<void>;
  setup: (password: string) => Promise<void>;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({
    loading: true,
    configured: false,
    authenticated: false,
    error: null,
  });

  const refresh = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const session = await api.getAuthSession();
      setCsrfToken(session.csrfToken ?? null);
      setState({
        loading: false,
        configured: session.configured,
        authenticated: session.authenticated,
        error: null,
      });
    } catch (err) {
      setCsrfToken(null);
      setState((current) => ({
        ...current,
        loading: false,
        error: err instanceof Error ? err.message : 'Request failed.',
      }));
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const handleUnauthorized = () => {
      setCsrfToken(null);
      setState((current) => ({ ...current, authenticated: false }));
    };
    window.addEventListener('smb:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('smb:unauthorized', handleUnauthorized);
  }, []);

  const setup = useCallback(async (password: string) => {
    const session = await api.setupAuth(password);
    setCsrfToken(session.csrfToken ?? null);
    setState({
      loading: false,
      configured: session.configured,
      authenticated: session.authenticated,
      error: null,
    });
  }, []);

  const login = useCallback(async (password: string) => {
    const session = await api.loginAuth(password);
    setCsrfToken(session.csrfToken ?? null);
    setState({
      loading: false,
      configured: session.configured,
      authenticated: session.authenticated,
      error: null,
    });
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logoutAuth();
    } catch {
      /* clear local state even if the session already expired */
    }
    setCsrfToken(null);
    setState((current) => ({ ...current, authenticated: false, error: null }));
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, refresh, setup, login, logout }),
    [state, refresh, setup, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider.');
  return value;
}
