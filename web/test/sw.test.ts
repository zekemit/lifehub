/**
 * The service worker, run for real in a Node vm with stubbed `self`, `clients` and `fetch`: the push handler must never read the push payload,
 * must fetch /api/home itself, and must show only generic words; notificationclick must focus an open window or open "/".
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const ROOT = process.env['PROJECT_ROOT'] ?? process.cwd();
const SOURCE = readFileSync(join(ROOT, 'web/public/sw.js'), 'utf8');

interface Win {
  url: string;
  focused: boolean;
  navigated: string | null;
  focus: () => Promise<void>;
  navigate?: (u: string) => Promise<void>;
}

function boot(fetchImpl: (url: string, init?: Record<string, unknown>) => Promise<{ ok: boolean; json: () => Promise<unknown> }>, windows: Win[] = []) {
  const listeners: Record<string, (event: unknown) => void> = {};
  const shown: Array<{ title: string; options: Record<string, unknown> }> = [];
  const opened: string[] = [];
  const fetched: Array<{ url: string; init: Record<string, unknown> | undefined }> = [];
  const self = {
    location: { origin: 'https://app.example' },
    addEventListener: (type: string, fn: (event: unknown) => void) => {
      listeners[type] = fn;
    },
    skipWaiting: () => undefined,
    clients: {
      claim: async () => undefined,
      matchAll: async () => windows,
      openWindow: async (url: string) => {
        opened.push(url);
      },
    },
    registration: {
      showNotification: async (title: string, options: Record<string, unknown>) => {
        shown.push({ title, options });
      },
    },
  };
  vm.runInNewContext(SOURCE, { self, URL, Number, Promise, fetch: (url: string, init?: Record<string, unknown>) => (fetched.push({ url, init }), fetchImpl(url, init)) });
  const run = async (type: string, event: Record<string, unknown>): Promise<void> => {
    let pending: Promise<unknown> = Promise.resolve();
    // copy the property descriptors, not the values: spreading the event would itself read (and trip) the `data` getter
    const ev = Object.defineProperties({}, Object.getOwnPropertyDescriptors(event));
    Object.defineProperty(ev, 'waitUntil', { value: (p: Promise<unknown>) => (pending = p) });
    listeners[type]!(ev);
    await pending;
  };
  return { listeners, shown, opened, fetched, run };
}

const reply = (body: unknown, ok = true) => async () => ({ ok, json: async () => body });
/** A push event whose payload must never be touched. */
const pushEvent = (): Record<string, unknown> => ({
  get data(): never {
    throw new Error('the push handler must not read event.data');
  },
});

test('SW source: no push payload is read, nothing is cached, no fetch interception, no brand', () => {
  const code = SOURCE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/\.data\b/.test(code.replace(/data:\s*\{/g, '')), 'event.data is never read');
  assert.ok(!/\bcaches\b|cache\.put|cache\.add/.test(code), 'nothing is cached');
  assert.ok(!/addEventListener\('fetch'/.test(SOURCE), 'the worker intercepts no requests');
  assert.ok(!new RegExp('ha' + 'yes|ask' + 'ha' + 'yes', 'i').test(SOURCE));
  assert.deepEqual(Object.keys(boot(reply({})).listeners).sort(), ['activate', 'install', 'notificationclick', 'push']);
});

test('SW push: asks /api/home (with the session cookie), then shows only generic words built from the counts', async () => {
  for (const [waiting, expected] of [[0, 'Open the app to see what is ready for your tap.'], [1, '1 thing is waiting on your tap.'], [3, '3 things are waiting on your tap.']] as const) {
    const sw = boot(reply({ header: { waiting_count: waiting, found_cents: 12_300 }, app_name: 'Configured Name', cards: [{ title: 'SECRET CARD TITLE', why: 'secret why' }] }));
    await sw.run('push', pushEvent());
    assert.deepEqual(sw.fetched.map((f) => [f.url, f.init?.['credentials']]), [['/api/home', 'include']]);
    assert.equal(sw.shown.length, 1);
    assert.equal(sw.shown[0]!.title, 'Configured Name');
    assert.equal(sw.shown[0]!.options['body'], expected);
    assert.ok(!JSON.stringify(sw.shown).includes('SECRET'), 'no card text goes into a notification');
    assert.ok(!JSON.stringify(sw.shown).includes('123'), 'no amounts either');
    assert.deepEqual([sw.shown[0]!.options['tag'], (sw.shown[0]!.options['data'] as { url: string }).url], ['waiting', '/']);
  }
});

test('SW push: a response that is not ok is never read, even if its body looks like a feed', async () => {
  const sw = boot(reply({ header: { waiting_count: 9 }, app_name: 'Leaked Name' }, false));
  await sw.run('push', pushEvent());
  assert.equal(sw.shown[0]!.title, 'Something is waiting');
  assert.equal(sw.shown[0]!.options['body'], 'Open the app to see what is ready for your tap.');
});

test('SW push: when /api/home cannot be read (signed out, offline, bad body) a generic notification is still shown', async () => {
  for (const fetchImpl of [reply({}, false), async () => { throw new Error('offline'); }, reply({ header: null }), reply(null)]) {
    const sw = boot(fetchImpl as never);
    await sw.run('push', pushEvent());
    assert.equal(sw.shown.length, 1);
    assert.equal(sw.shown[0]!.title, 'Something is waiting');
    assert.equal(sw.shown[0]!.options['body'], 'Open the app to see what is ready for your tap.');
  }
});

test('SW notificationclick: closes the notification, focuses an open app window (going to "/"), ignores other origins, else opens "/"', async () => {
  const closed: boolean[] = [];
  const click = { notification: { close: () => closed.push(true) } };
  const win = (url: string, withNavigate = true): Win => {
    const w: Win = { url, focused: false, navigated: null, focus: async () => void (w.focused = true) };
    if (withNavigate) w.navigate = async (u) => void (w.navigated = u);
    return w;
  };

  const onHome = win('https://app.example/');
  let sw = boot(reply({}), [onHome]);
  await sw.run('notificationclick', click);
  assert.deepEqual([onHome.focused, onHome.navigated, sw.opened], [true, null, []]);

  const onGoals = win('https://app.example/goals');
  sw = boot(reply({}), [onGoals]);
  await sw.run('notificationclick', click);
  assert.deepEqual([onGoals.focused, onGoals.navigated, sw.opened], [true, '/', []]);

  const noNavigate = win('https://app.example/receipt', false);
  sw = boot(reply({}), [noNavigate]);
  await sw.run('notificationclick', click);
  assert.deepEqual([noNavigate.focused, sw.opened], [true, []]);

  const foreign = win('https://other.example/');
  sw = boot(reply({}), [foreign]);
  await sw.run('notificationclick', click);
  assert.deepEqual([foreign.focused, sw.opened], [false, ['/']]);

  sw = boot(reply({}), []);
  await sw.run('notificationclick', click);
  assert.deepEqual(sw.opened, ['/']);
  assert.equal(closed.length, 5, 'every click closes its notification');
});
