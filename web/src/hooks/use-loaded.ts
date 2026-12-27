import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../api/client';

export interface Loaded<T> {
  data: T | null;
  /** NOT_FOUND, SIGNED_OUT, or FAILED for anything else. */
  error: 'NOT_FOUND' | 'SIGNED_OUT' | 'FAILED' | null;
  reload: () => Promise<void>;
  replace: (data: T) => void;
}

const EVERY = 30_000;

/** Loads data, refreshes it every 30 seconds while the page is visible, and keeps the last answer if a refresh fails. */
export function useLoaded<T>(load: () => Promise<T>): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Loaded<T>['error']>(null);
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const answer = await load();
      // An older, slower answer must not replace a newer one.
      if (request !== latest.current) return;
      setData(answer);
      setError(null);
    } catch (problem) {
      if (request !== latest.current) return;
      const status = problem instanceof ApiError ? problem.status : 0;
      setError(status === 404 ? 'NOT_FOUND' : status === 401 ? 'SIGNED_OUT' : 'FAILED');
    }
  }, [load]);

  const replace = useCallback((next: T) => {
    latest.current += 1;
    setData(next);
    setError(null);
  }, []);

  useEffect(() => {
    void reload();
    const refresh = () => {
      if (!document.hidden) void reload();
    };
    const timer = setInterval(refresh, EVERY);
    document.addEventListener('visibilitychange', refresh);
    // Two windows side by side are both visible, so going back to one also refreshes it.
    window.addEventListener('focus', refresh);
    return () => {
      latest.current += 1;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [reload]);

  return { data, error, reload, replace };
}
