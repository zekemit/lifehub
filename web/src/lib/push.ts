/** web/src/lib/push.ts — turning on payload-less Web Push. The server pushes no content; the service worker fetches /api/home when one arrives. */

import type { Api, PublicMeta } from './api';
import { urlBase64ToUint8Array } from './pushKey';

export type PushOutcome = { ok: true } | { ok: false; reason: 'unsupported' | 'no_key' | 'denied' | 'failed'; message: string };

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

export async function enablePush(api: Pick<Api, 'pushSubscribe'>, meta: Pick<PublicMeta, 'vapid_public_key'> | null): Promise<PushOutcome> {
  if (!pushSupported()) return { ok: false, reason: 'unsupported', message: 'This browser cannot receive push alerts. On iPhone, add the app to your Home Screen first.' };
  if (meta?.vapid_public_key == null) return { ok: false, reason: 'no_key', message: 'Alerts are not set up on this server yet.' };
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { ok: false, reason: 'denied', message: 'Alerts are blocked. You can allow them in your browser settings.' };
  try {
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    const subscription = existing ?? (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(meta.vapid_public_key) }));
    await api.pushSubscribe(subscription.endpoint);
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: 'failed', message: err instanceof Error && err.message !== '' ? err.message : 'Alerts could not be turned on.' };
  }
}
