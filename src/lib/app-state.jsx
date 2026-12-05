// Session, permissions, live updates (SSE) and a data-fetching hook that refreshes itself
// whenever the server reports a relevant change.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, setUnauthorizedHandler } from './api.js';

const AuthCtx = createContext(null);
const LiveCtx = createContext(null);

export function AppProvider({ children }) {
  const [session, setSession] = useState({ loading: true, user: null, app: null });

  const refresh = useCallback(async () => {
    try {
      const me = await api('/auth/me');
      setSession({ loading: false, user: me.user, app: me.app });
    } catch {
      setSession({ loading: false, user: null, app: null });
    }
  }, []);

  useEffect(() => {
    refresh();
    setUnauthorizedHandler(() => setSession((s) => (s.user ? { loading: false, user: null, app: s.app } : s)));
  }, [refresh]);

  const logout = useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    setSession({ loading: false, user: null, app: null });
  }, []);

  const can = useCallback((...perms) => perms.some((p) => session.user?.permissions?.includes(p)), [session.user]);
  const value = useMemo(() => ({ ...session, refresh, logout, can }), [session, refresh, logout, can]);

  return (
    <AuthCtx.Provider value={value}>
      <LiveProvider enabled={!!session.user}>{children}</LiveProvider>
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);

// ---------- Live updates ----------
function LiveProvider({ enabled, children }) {
  const listeners = useRef(new Set());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return undefined;
    let es;
    let retry;
    const connect = () => {
      es = new EventSource('/api/events');
      es.addEventListener('hello', () => setConnected(true));
      es.addEventListener('change', (e) => {
        let msg = {};
        try { msg = JSON.parse(e.data); } catch { /* ignore */ }
        listeners.current.forEach((fn) => fn(msg.topic));
      });
      es.onerror = () => {
        setConnected(false);
        es.close();
        retry = setTimeout(connect, 5000);
      };
    };
    connect();
    return () => { clearTimeout(retry); es?.close(); setConnected(false); };
  }, [enabled]);

  const subscribe = useCallback((fn) => {
    listeners.current.add(fn);
    return () => listeners.current.delete(fn);
  }, []);
  const emit = useCallback((topic) => listeners.current.forEach((fn) => fn(topic)), []);
  const value = useMemo(() => ({ subscribe, emit, connected }), [subscribe, emit, connected]);
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>;
}

export const useLive = () => useContext(LiveCtx);

/**
 * useFetch(path, query, { topics }) → { data, error, loading, reload, setData }
 * Re-fetches when path/query change and when a live event for one of `topics` arrives.
 */
export function useFetch(path, query, { topics = [], enabled = true, keepPrevious = true } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: !!enabled });
  const live = useLive();
  const key = JSON.stringify([path, query]);
  const ctrlRef = useRef(null);
  const topicKey = topics.join(',');

  const load = useCallback(async (quiet = false) => {
    if (!enabled || !path) return;
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;
    if (!quiet) setState((s) => ({ data: keepPrevious ? s.data : null, error: null, loading: true }));
    try {
      const data = await api(path, { query, signal: ctrl.signal });
      setState({ data, error: null, loading: false });
    } catch (e) {
      if (e.name !== 'AbortError') setState((s) => ({ ...s, error: e, loading: false }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  useEffect(() => { load(); return () => ctrlRef.current?.abort(); }, [load]);

  useEffect(() => {
    if (!topicKey || !live) return undefined;
    const wanted = topicKey.split(',');
    let t;
    return live.subscribe((topic) => {
      if (wanted.includes(topic) || wanted.includes('*')) {
        clearTimeout(t);
        t = setTimeout(() => load(true), 250);
      }
    });
  }, [topicKey, live, load]);

  return { ...state, reload: () => load(true), setData: (fn) => setState((s) => ({ ...s, data: typeof fn === 'function' ? fn(s.data) : fn })) };
}

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
