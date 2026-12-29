import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';

const AppContext = createContext(null);

const TOAST_EVENT = 'mealmate:toast';

export function AppProvider({ children }) {
  const [state, setState] = useState({ loading: true, user: null, profile: null, subscription: null, meta: null });
  const [toasts, setToasts] = useState([]);

  const pushToast = useCallback((message, tone = 'success') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [me, meta] = await Promise.all([api('/auth/me'), api('/meta')]);
        if (!alive) return;
        setState({ loading: false, user: me.user, profile: me.profile, subscription: me.subscription, meta });
      } catch {
        if (!alive) return;
        setState((s) => ({ ...s, loading: false }));
        pushToast('Could not load your account — please refresh.', 'error');
      }
    })();
    return () => { alive = false; };
  }, [pushToast]);

  const applyAuth = useCallback((data) => {
    setState((s) => ({
      ...s,
      user: data.user,
      profile: data.profile ?? (data.user ? null : null),
      subscription: data.subscription || s.subscription,
    }));
  }, []);

  const signup = useCallback(async (payload) => {
    const data = await api('/auth/signup', { method: 'POST', body: payload });
    applyAuth(data);
    return data;
  }, [applyAuth]);

  const login = useCallback(async (payload) => {
    const data = await api('/auth/login', { method: 'POST', body: payload });
    applyAuth(data);
    return data;
  }, [applyAuth]);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST', body: {} });
    setState((s) => ({ ...s, user: null, profile: null, subscription: null }));
  }, []);

  const saveProfile = useCallback(async (profile) => {
    const data = await api('/profile', { method: 'PUT', body: profile });
    setState((s) => ({ ...s, profile: data.profile }));
    return data.profile;
  }, []);

  const refresh = useCallback(async () => {
    const me = await api('/auth/me');
    setState((s) => ({ ...s, user: me.user, profile: me.profile, subscription: me.subscription }));
    return me;
  }, []);

  const refreshMeta = useCallback(async () => {
    const meta = await api('/meta');
    setState((s) => ({ ...s, meta }));
    return meta;
  }, []);

  const value = useMemo(() => ({
    ...state,
    isPremium: Boolean(state.subscription?.premium),
    toasts, pushToast,
    signup, login, logout, saveProfile, refresh, refreshMeta,
  }), [state, toasts, pushToast, signup, login, logout, saveProfile, refresh, refreshMeta]);

  return <AppContext.Provider value={value}>{children}<ToastStack toasts={toasts} /></AppContext.Provider>;
}

function ToastStack({ toasts }) {
  if (!toasts.length) return null;
  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.tone}`}>
          <span className="toast-dot" aria-hidden="true" />
          {t.message}
        </div>
      ))}
    </div>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export { TOAST_EVENT };
