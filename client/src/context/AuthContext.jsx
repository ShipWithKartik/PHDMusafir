import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api from '../services/api';

const AuthContext = createContext(null);

const TOKEN_KEY = 'phdmusafir_token';
const USER_KEY = 'phdmusafir_user';
export const SESSION_EXPIRED_EVENT = 'phdmusafir:session-expired';

const readStoredUser = () => {
  try {
    if (!localStorage.getItem(TOKEN_KEY)) return null;
    return JSON.parse(localStorage.getItem(USER_KEY)) || null;
  } catch {
    return null;
  }
};

export function AuthProvider({ children }) {
  // Start from the cached user so the UI paints immediately …
  const [user, setUser] = useState(readStoredUser);
  // … but treat it as unverified until the server confirms the token.
  const [loading, setLoading] = useState(() => !!localStorage.getItem(TOKEN_KEY));

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    setUser(null);
  }, []);

  // Verify a stored token once on start-up. The role and name come from the
  // server, never from what is in localStorage (which anyone can edit).
  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) return undefined;
    let alive = true;
    api.get('/auth/me')
      .then(({ data }) => {
        if (!alive) return;
        localStorage.setItem(USER_KEY, JSON.stringify(data.data));
        setUser(data.data);
      })
      .catch((err) => {
        // Only a rejected token logs the user out; a network blip keeps the session
        if (alive && err?.response?.status === 401) clearSession();
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [clearSession]);

  // Any API call that comes back 401 with our token → the session is over
  useEffect(() => {
    const onExpired = () => clearSession();
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [clearSession]);

  // Called after successful login/register
  const loginUser = useCallback((userData, token) => {
    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, JSON.stringify(userData));
    setUser(userData);
    setLoading(false);
  }, []);

  const value = {
    user,
    loading,
    isLoggedIn: !!user,
    loginUser,
    logoutUser: clearSession,
    updateUser: setUser,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider');
  return ctx;
}
