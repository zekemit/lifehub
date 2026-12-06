/*
 * sw.js — the service worker. It exists for one job: payload-less Web Push.
 *
 * The server sends a push with NO body (a tickle). So the `push` handler never reads event.data; it asks the signed-in app what is waiting
 * (GET /api/home, with the session cookie) and shows a generic notification built from those counts. Nothing sensitive ever travels in a push,
 * and nothing is cached: there is no fetch handler, so every page and API call goes to the network as usual.
 *
 * `notificationclick` focuses an open window of the app, or opens "/".
 */

const HOME_URL = '/';
const TAG = 'waiting';

async function describeWaiting() {
  try {
    const res = await fetch('/api/home', { credentials: 'include', headers: { accept: 'application/json' } });
    if (!res.ok) return null;
    const home = await res.json();
    const waiting = home && home.header && Number.isFinite(home.header.waiting_count) ? home.header.waiting_count : 0;
    const found = home && home.header && Number.isFinite(home.header.found_cents) ? home.header.found_cents : 0;
    const name = home && typeof home.app_name === 'string' ? home.app_name : '';
    return { waiting, found, name };
  } catch (_err) {
    return null;
  }
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      const state = await describeWaiting();
      const title = state && state.name ? state.name : 'Something is waiting';
      let body = 'Open the app to see what is ready for your tap.';
      if (state && state.waiting > 0) body = state.waiting === 1 ? '1 thing is waiting on your tap.' : state.waiting + ' things are waiting on your tap.';
      await self.registration.showNotification(title, { body, tag: TAG, renotify: true, icon: '/icon.svg', badge: '/icon.svg', data: { url: HOME_URL } });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
          await client.focus();
          if ('navigate' in client && new URL(client.url).pathname !== HOME_URL) await client.navigate(HOME_URL);
          return;
        }
      }
      await self.clients.openWindow(HOME_URL);
    })(),
  );
});
