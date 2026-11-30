import type { AuthUser, Capability, LoginResponse } from '@pm-desk/types';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useNavigate } from 'react-router-dom';

import {
  api,
  onSessionLost,
  refreshAccessToken,
  restoreSession,
  setAccessToken,
} from './api';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthContextValue {
  status: Status;
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<AuthUser>;
  can: (...capabilities: Capability[]) => boolean;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Renew a minute before expiry, and never faster than every 30 seconds. */
function renewDelay(expiresIn: number): number {
  return Math.max(30, expiresIn - 60) * 1000;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const timer = useRef<number | null>(null);
  const navigate = useNavigate();

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  /**
   * Keeps the access token fresh in the background, so a long-lived tab does not
   * fail its first request after fifteen idle minutes.
   */
  const scheduleRenewal = useCallback(
    (expiresIn: number) => {
      clearTimer();
      timer.current = window.setTimeout(async () => {
        const token = await refreshAccessToken();
        if (token) {
          scheduleRenewal(expiresIn);
        } else {
          setAccessToken(null);
          setUser(null);
          setStatus('anonymous');
        }
      }, renewDelay(expiresIn));
    },
    [clearTimer],
  );

  const adopt = useCallback(
    (session: LoginResponse) => {
      setAccessToken(session.accessToken);
      setUser(session.user);
      setStatus('authenticated');
      scheduleRenewal(session.expiresIn);
      return session.user;
    },
    [scheduleRenewal],
  );

  // On load, try the refresh cookie. This is what makes a reload keep you
  // signed in without ever putting a token in storage.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const session = await restoreSession();
      if (cancelled) return;

      if (session) adopt(session);
      else setStatus('anonymous');
    })();

    return () => {
      cancelled = true;
    };
  }, [adopt]);

  useEffect(() => {
    return onSessionLost(() => {
      clearTimer();
      setUser(null);
      setStatus('anonymous');
    });
  }, [clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  const login = useCallback(
    async (email: string, password: string) => {
      const session = await api<LoginResponse>('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      return adopt(session);
    },
    [adopt],
  );

  const logout = useCallback(async () => {
    try {
      await api<void>('/auth/logout', { method: 'POST' });
    } finally {
      clearTimer();
      setAccessToken(null);

      // Leave the protected route *before* going anonymous. Otherwise the
      // route guard redirects on the way out and files the page you were on
      // as "where you were headed" — so the next person to sign in, on the
      // same browser, lands on someone else's last page.
      navigate('/login', { replace: true, state: null });

      setUser(null);
      setStatus('anonymous');
    }
  }, [clearTimer, navigate]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      // The API bumps the token version, which kills the token we are holding —
      // so it hands back a fresh session that we swap in here.
      const session = await api<LoginResponse>('/auth/password', {
        method: 'POST',
        body: { currentPassword, newPassword },
      });
      return adopt(session);
    },
    [adopt],
  );

  const reload = useCallback(async () => {
    const fresh = await api<AuthUser>('/auth/me');
    setUser(fresh);
  }, []);

  const can = useCallback(
    (...capabilities: Capability[]) =>
      capabilities.every((capability) => user?.capabilities.includes(capability) ?? false),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({ status, user, login, logout, changePassword, can, reload }),
    [status, user, login, logout, changePassword, can, reload],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside <AuthProvider>.');
  return context;
}
