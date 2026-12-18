import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, post, get, readCookie, refreshSession, setAccessToken } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);

  const clearLocalSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Access token lives in memory only, so a page refresh restores it via the
        // httpOnly refresh cookie + CSRF double-submit.
        if (readCookie('ciq_csrf')) {
          const refreshed = await refreshSession();
          if (refreshed?.user && !cancelled) {
            setUser(refreshed.user);
          } else if (!cancelled && readCookie('ciq_csrf')) {
            // Cookie present but refresh may have been aborted by a race; stay signed out safely.
            setUser(null);
          }
        }
      } catch {
        if (!cancelled) setUser(null);
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    const onExpired = () => {
      setAccessToken(null);
      setUser(null);
    };
    window.addEventListener('ciq:session-expired', onExpired);
    return () => {
      cancelled = true;
      window.removeEventListener('ciq:session-expired', onExpired);
    };
  }, []);

  const finishAuth = useCallback((data) => {
    setAccessToken(data.accessToken);
    setUser(data.user);
    return data.user;
  }, []);

  const login = useCallback(async (identifier, password) => {
    const data = await post('/auth/login', { identifier, password }, { auth: false });
    return finishAuth(data);
  }, [finishAuth]);

  const demoLogin = useCallback(async (role) => {
    const data = await post('/auth/demo-login', { role }, { auth: false });
    return finishAuth(data);
  }, [finishAuth]);

  const register = useCallback(async (payload) => {
    const data = await post('/auth/register', payload, { auth: false });
    return finishAuth(data);
  }, [finishAuth]);

  const logout = useCallback(async () => {
    try {
      const csrf = readCookie('ciq_csrf');
      if (csrf) await post('/auth/logout', {}, { auth: false });
    } catch {
      /* clear local state even if the server call fails */
    }
    clearLocalSession();
  }, [clearLocalSession]);

  const refreshMe = useCallback(async () => {
    if (!readCookie('ciq_csrf')) return null;
    try {
      const data = await get('/auth/me');
      setUser(data.user);
      return data.user;
    } catch {
      return null;
    }
  }, []);

  const value = useMemo(() => ({
    user, ready, login, demoLogin, register, logout, refreshMe, setUser, clearLocalSession,
  }), [user, ready, login, demoLogin, register, logout, refreshMe, clearLocalSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
