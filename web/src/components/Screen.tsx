import type { ReactNode } from 'react';
import { RefreshCw, TriangleAlert } from 'lucide-react';
import type { Loaded } from '../hooks/use-loaded';
import { Loading } from './Loading';

/** Covers loading, error and out-of-date, so every screen handles them the same way. */
export function Screen<T>({ loaded, missing, children }: { loaded: Loaded<T>; missing?: string; children: (data: T) => ReactNode }) {
  const { data, error, reload } = loaded;
  const retry = <button className="btn" onClick={() => void reload()}><RefreshCw />Try again</button>;
  if (error === 'SIGNED_OUT') return <p className="card pad" role="alert">This account cannot open this app, or your sign-in has ended. Sign out and try again.</p>;
  if (error === 'NOT_FOUND' && missing) return <p className="card pad">{missing}</p>;
  if (data === null) {
    return error
      ? <div className="card pad" role="alert"><p>This could not be loaded. Check your connection.</p><div className="acts">{retry}</div></div>
      : <Loading />;
  }
  return (
    <>
      {error && <div className="warn" role="alert"><TriangleAlert /><span>This may be out of date. The last refresh failed.</span>{retry}</div>}
      {children(data)}
    </>
  );
}
