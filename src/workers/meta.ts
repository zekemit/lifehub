/**
 * src/workers/meta.ts — what the signed-out PWA needs to render the configured brand, from env and nowhere else.
 *
 *   GET /api/public/meta                  { app_name, inbound_domain, gmail_oauth_enabled, vapid_public_key }, no session
 *   GET /api/public/manifest.webmanifest  the web app manifest, named from APP_NAME (the static copy in web/public carries a neutral name)
 *
 * Nothing here is secret: the VAPID public key is public by design (the browser needs it to create a push subscription), and no household data
 * is read.
 */

import type { Env } from '../types';

type MetaEnv = Pick<Env, 'APP_NAME' | 'INBOUND_DOMAIN' | 'ENABLE_GMAIL_OAUTH' | 'VAPID_PUBLIC_KEY'>;

export interface PublicMeta {
  app_name: string;
  inbound_domain: string;
  gmail_oauth_enabled: boolean;
  vapid_public_key: string | null;
}

export const gmailOauthEnabled = (env: Pick<Env, 'ENABLE_GMAIL_OAUTH'>): boolean => env.ENABLE_GMAIL_OAUTH === 'true';

export function publicMeta(env: MetaEnv): PublicMeta {
  return {
    app_name: env.APP_NAME,
    inbound_domain: env.INBOUND_DOMAIN,
    gmail_oauth_enabled: gmailOauthEnabled(env),
    vapid_public_key: env.VAPID_PUBLIC_KEY ? env.VAPID_PUBLIC_KEY : null,
  };
}

export const handlePublicMeta = (env: MetaEnv): Response =>
  new Response(JSON.stringify(publicMeta(env)), { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=300' } });

export function handleManifest(env: Pick<Env, 'APP_NAME'>): Response {
  const manifest = {
    name: env.APP_NAME,
    short_name: env.APP_NAME.slice(0, 12),
    description: 'Card perks, refunds and return windows, found and staged for your tap.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#f8fafc',
    theme_color: '#0f766e',
    icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
  };
  return new Response(JSON.stringify(manifest), { status: 200, headers: { 'content-type': 'application/manifest+json; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
