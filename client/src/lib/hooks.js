import { useCallback, useEffect, useRef, useState } from 'react';

/** Fetch-on-mount helper with stale-response protection and a manual reload. */
export function useAsync(fn, deps = [], { immediate = true } = {}) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(immediate);
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!immediate && tick === 0) return undefined;
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.resolve()
      .then(() => fnRef.current())
      .then((res) => { if (!cancelled && mounted.current) { setData(res); setError(null); } })
      .catch((err) => { if (!cancelled && mounted.current && err?.name !== 'AbortError') setError(err); })
      .finally(() => { if (!cancelled && mounted.current) setLoading(false); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick, immediate]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, loading, error, reload, setData };
}

/** Run a callback every `ms` while active. */
export function usePolling(cb, ms, active = true) {
  const cbRef = useRef(cb);
  cbRef.current = cb;
  useEffect(() => {
    if (!active || !ms) return undefined;
    const id = setInterval(() => cbRef.current?.(), ms);
    return () => clearInterval(id);
  }, [ms, active]);
}

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} · CompostIQ` : 'CompostIQ — smart-bin composting for housing societies';
  }, [title]);
}

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

/** Ticking countdown in milliseconds until `target` (ISO string or ms). */
export function useCountdown(target) {
  const compute = () => {
    if (!target) return 0;
    const end = typeof target === 'number' ? target : new Date(target).getTime();
    return Math.max(0, end - Date.now());
  };
  const [remaining, setRemaining] = useState(compute);
  useEffect(() => {
    setRemaining(compute());
    const id = setInterval(() => setRemaining(compute()), 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  return remaining;
}

/** Close a popover when clicking outside of its ref. */
export function useClickOutside(ref, handler, active = true) {
  const h = useRef(handler);
  h.current = handler;
  useEffect(() => {
    if (!active) return undefined;
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) h.current?.(e);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [ref, active]);
}
