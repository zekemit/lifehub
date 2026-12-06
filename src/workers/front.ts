/**
 * src/workers/front.ts — the Worker's front door: the API and the hosted apps are the Worker's own, everything else is the PWA.
 *
 * In production wrangler.toml's `run_worker_first = ["/api/*", "/apps/*"]` means the platform answers every other path from the static
 * assets itself (an unknown path becomes index.html, the SPA's client routes), so the Worker only ever sees /api/* and /apps/*. The
 * delegation below is the same rule for the cases where the Worker does see the request (local `wrangler dev` with run_worker_first on,
 * or a deployment that runs the Worker first): a GET or HEAD for a non-API, non-app path goes to env.ASSETS.
 *
 * Never delegated: /api/* (an unknown API path stays a JSON 404) and /apps/* (a hosted app is never answered by the PWA's index.html).
 */

import type { Env } from '../types';
import { handleApi } from './api';

const isWorkerPath = (path: string): boolean => path === '/api' || path.startsWith('/api/') || path === '/apps' || path.startsWith('/apps/');

export async function handleFetch(request: Request, env: Env, deps: { now?: () => Date; fetch?: typeof fetch } = {}): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (!isWorkerPath(pathname) && (request.method === 'GET' || request.method === 'HEAD') && env.ASSETS !== undefined) return env.ASSETS.fetch(request);
  return handleApi(request, env, deps);
}
