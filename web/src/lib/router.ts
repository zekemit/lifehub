/**
 * web/src/lib/router.ts — a minimal History-API router (five client routes do not need a library). `parseRoute` is pure; the hook subscribes to
 * popstate and to our own navigate() calls. Unknown paths are the Home route's problem: App sends them to "/" (or /welcome when signed out).
 */

import { useSyncExternalStore } from 'react';

export const ROUTES = ['/welcome', '/onboarding', '/', '/goals', '/receipt', '/settings'] as const;
export type RoutePath = (typeof ROUTES)[number];

/** Routes a signed-out visitor may see. Everything else needs a session. */
export const PUBLIC_ROUTES: readonly RoutePath[] = ['/welcome'];

export function parseRoute(pathname: string): RoutePath | null {
  const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return (ROUTES as readonly string[]).includes(clean) ? (clean as RoutePath) : null;
}

const listeners = new Set<() => void>();
const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  window.addEventListener('popstate', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('popstate', cb);
  };
};

export function navigate(path: string, replace = false): void {
  if (window.location.pathname === path) return;
  if (replace) window.history.replaceState(null, '', path);
  else window.history.pushState(null, '', path);
  for (const cb of listeners) cb();
  window.scrollTo(0, 0);
}

export const usePath = (): string => useSyncExternalStore(subscribe, () => window.location.pathname, () => '/');
