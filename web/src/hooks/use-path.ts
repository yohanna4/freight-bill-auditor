import { useEffect, useState } from 'react';

/** Links used to look like /#/bills/FB-101. Old ones still open the right screen. */
function replaceOldLink() {
  const old = /^#(\/(?:settings|bills\/FB-\d+)?)$/.exec(window.location.hash);
  if (old && window.location.pathname === '/') window.history.replaceState(null, '', old[1]);
}

/** Opens another screen without loading the page again. */
export function goTo(path: string) {
  if (path === window.location.pathname) return;
  window.history.pushState(null, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** The address of the open screen, such as /bills/FB-101. */
export function usePath(): string {
  const [path, setPath] = useState(() => {
    replaceOldLink();
    return window.location.pathname;
  });
  useEffect(() => {
    const change = () => {
      replaceOldLink();
      setPath(window.location.pathname);
      window.scrollTo(0, 0);
    };
    window.addEventListener('popstate', change);
    return () => window.removeEventListener('popstate', change);
  }, []);
  return path;
}
