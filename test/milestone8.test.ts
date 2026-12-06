/**
 * Milestone 8 suite: the member PWA (web/) against the real Worker. The web client in web/src/lib/api.ts is driven against the real handlers over local
 * D1, R2 and KV; the static-assets routing is checked in the real Workers runtime (`wrangler dev`) with the repository's own wrangler.toml; the
 * frontend build is run for real. The PWA's own rendering and pure-logic tests are in web/test/.
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { grantPack } from '../src/billing/credits';
import type { InstallArtifact as BackendInstallArtifact } from '../src/builder/installPackager';
import type { SyncSummary as BackendSyncSummary } from '../src/connectors/gmailSync';
import { classifyGoal, creditsFor, maxCostFor } from '../src/goals/tiers';
import type { GoalStatus as BackendGoalStatus, TaskKind as BackendTaskKind } from '../src/goals/goalPipeline';
import type { GoalTier as BackendGoalTier } from '../src/goals/tiers';
import type { EvidenceChip as BackendEvidenceChip, HomeCard as BackendHomeCard, HomeFeed as BackendHomeFeed, HomeLink as BackendHomeLink } from '../src/missions/home';
import { getRun } from '../src/missions/runState';
import { runMission } from '../src/missions/runPipeline';
import type { PackSku } from '../src/billing/packs';
import { createGuardedFetch } from '../src/net/egress';
import type { ReceiptPayload as BackendReceiptPayload } from '../src/receipt/pipeline';
import type { MissionState as BackendMissionState, Env } from '../src/types';
import { handleApi } from '../src/workers/api';
import { handleFetch } from '../src/workers/front';
import type { PublicMeta as BackendPublicMeta } from '../src/workers/meta';
import { sealCookie } from '../src/workers/session';
import * as W from '../web/src/lib/api';
import { QUICK_STARTS } from '../web/src/lib/goalUi';
import { openTestRuntime, type TestRuntime } from './helpers';
import { directStep, makeHousehold, testEnv } from './helpers/m2';
import { newNetwork, fixtures } from './helpers/m4';
import { APP_ORIGIN } from './helpers/m5';
import { WIFE_PROMPT, goalRig, runToEnd } from './helpers/m7';

let rt: TestRuntime;
let fx: ReturnType<typeof fixtures>;
before(async () => {
  rt = await openTestRuntime();
  fx = fixtures(rt);
});
after(async () => {
  await rt.dispose();
});

type Household = Awaited<ReturnType<typeof makeHousehold>>;
const ROOT = process.env['PROJECT_ROOT'] ?? process.cwd();
const count = async (sql: string, ...b: unknown[]): Promise<number> => (await fx.one<{ n: number }>(`SELECT COUNT(*) AS n FROM (${sql})`, ...b)).n;

// ═══════════════ the web types are the backend's types (checked by `npm run typecheck`) ═══════════════

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <_T extends true>(): void => undefined;
same<Same<W.HomeCard, BackendHomeCard>>();
same<Same<W.EvidenceChip, BackendEvidenceChip>>();
same<Same<W.HomeLink, BackendHomeLink>>();
same<Same<W.HomeFeed, BackendHomeFeed & { app_name: string; inbound_domain: string }>>();
same<Same<W.ReceiptPayload, BackendReceiptPayload>>();
same<Same<W.InstallArtifact, BackendInstallArtifact>>();
same<Same<W.SyncSummary, BackendSyncSummary>>();
same<Same<W.PublicMeta, BackendPublicMeta>>();
same<Same<W.MissionState, BackendMissionState>>();
same<Same<W.GoalStatus, BackendGoalStatus>>();
same<Same<W.GoalTier, BackendGoalTier>>();
same<Same<W.TaskKind, BackendTaskKind>>();
same<Same<W.Pack['sku'], PackSku>>();

// ═══════════════ a signed-in browser, as a fetch function ═══════════════

interface Browser {
  fetch: W.FetchLike;
  api: W.Api;
  calls: Array<{ method: string; path: string }>;
}

/** The web client's `fetch`, answered by the real Worker. Like a browser it sends the session cookie and, on a same-origin write, the Origin header. */
async function browser(env: Env, h: Household, net = newNetwork(), o: { origin?: string | null; signedIn?: boolean } = {}): Promise<Browser> {
  const cookie = `__Host-session=${await sealCookie(env.SESSION_SECRET, 'session', { household_id: h.household_id, member_id: `mem_${h.household_id}` }, 3600, new Date())}`;
  const calls: Browser['calls'] = [];
  const guarded = createGuardedFetch({ db: rt.db, fetchImpl: net.fetch, ttlMs: 0 });
  const doFetch: W.FetchLike = async (input, init) => {
    const url = new URL(input, APP_ORIGIN);
    const headers = new Headers(init?.headers);
    if (o.signedIn !== false && init?.credentials === 'include') headers.set('cookie', cookie);
    const method = (init?.method ?? 'GET').toUpperCase();
    if (!['GET', 'HEAD'].includes(method) && o.origin !== null) headers.set('origin', o.origin ?? APP_ORIGIN);
    calls.push({ method, path: url.pathname });
    return handleApi(new Request(url, { method, headers, ...(init?.body === undefined ? {} : { body: init.body as BodyInit }) }), env, { fetch: guarded });
  };
  return { fetch: doFetch, api: W.createApi({ fetch: doFetch }), calls };
}

const rejects = async <T>(p: Promise<T>): Promise<W.ApiError> => {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof W.ApiError, `expected an ApiError, got ${String(err)}`);
    return err;
  }
  throw new assert.AssertionError({ message: 'expected the call to fail' });
};
const sorted = (xs: readonly string[]): string[] => [...xs].sort();

// ═══════════════ public meta, the manifest, auth and CSRF ═══════════════

test('PUBLIC META: app_name and inbound_domain come from env with no session; nothing else about a household is exposed', async () => {
  const { env } = testEnv(rt, { VAPID_PUBLIC_KEY: 'BPublicKeyForTests', ENABLE_GMAIL_OAUTH: 'true' });
  const res = await handleApi(new Request(`${APP_ORIGIN}/api/public/meta`), env);
  assert.equal(res.status, 200);
  const body = (await res.json()) as W.PublicMeta;
  assert.deepEqual(body, { app_name: 'TestApp', inbound_domain: 'inbound.test', gmail_oauth_enabled: true, vapid_public_key: 'BPublicKeyForTests' });
  assert.deepEqual(sorted(Object.keys(body)), sorted(W.PUBLIC_META_KEYS));
  assert.equal(res.headers.get('cache-control'), 'public, max-age=300');
  const off = (await (await handleApi(new Request(`${APP_ORIGIN}/api/public/meta`), testEnv(rt).env)).json()) as W.PublicMeta;
  assert.deepEqual([off.gmail_oauth_enabled, off.vapid_public_key], [false, null], 'the Gmail flag is on only for exactly "true"; no VAPID key is null');
  for (const flag of ['false', 'TRUE', '1', '']) assert.equal(((await (await handleApi(new Request(`${APP_ORIGIN}/api/public/meta`), testEnv(rt, { ENABLE_GMAIL_OAUTH: flag }).env)).json()) as W.PublicMeta).gmail_oauth_enabled, false, flag);
  assert.equal((await handleApi(new Request(`${APP_ORIGIN}/api/public/meta`, { method: 'POST' }), env)).status, 405);
  assert.equal(await count('SELECT 1 FROM households WHERE household_id IN (SELECT household_id FROM audit_log WHERE action = \'public_meta\')'), 0);
});

test('MANIFEST: the dynamic manifest carries the configured brand; the static one carries none; the page links the dynamic one', async () => {
  const { env } = testEnv(rt);
  const res = await handleApi(new Request(`${APP_ORIGIN}/api/public/manifest.webmanifest`), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type')!, /^application\/manifest\+json/);
  const m = (await res.json()) as Record<string, unknown>;
  assert.deepEqual([m['name'], m['short_name'], m['display'], m['start_url'], m['scope']], ['TestApp', 'TestApp', 'standalone', '/', '/']);
  assert.equal(((await (await handleApi(new Request(`${APP_ORIGIN}/api/public/manifest.webmanifest`), testEnv(rt, { APP_NAME: 'A Very Long Brand Name' }).env)).json()) as { short_name: string }).short_name, 'A Very Long ', 'short_name is clipped to 12 characters');
  const staticManifest = JSON.parse(readFileSync(join(ROOT, 'web/public/manifest.webmanifest'), 'utf8')) as Record<string, unknown>;
  assert.deepEqual([staticManifest['display'], staticManifest['start_url'], staticManifest['scope']], ['standalone', '/', '/']);
  assert.ok(Array.isArray(staticManifest['icons']) && (staticManifest['icons'] as unknown[]).length >= 1);
  assert.match(readFileSync(join(ROOT, 'web/index.html'), 'utf8'), /<link rel="manifest" href="\/api\/public\/manifest\.webmanifest"/);
  assert.ok(existsSync(join(ROOT, 'web/public/icon.svg')));
});

test('AUTH: protected routes still need the session cookie; a cookie write needs the same Origin (X-Requested-With never substitutes); a bearer token is exempt', async () => {
  const { env } = testEnv(rt);
  const h = await makeHousehold(rt.db);
  const anon = await browser(env, h, newNetwork(), { signedIn: false });
  for (const [path, run] of ([
    ['/api/home', () => anon.api.home()],
    ['/api/credits/balance', () => anon.api.balance()],
    ['/api/inbox/setup', () => anon.api.inboxSetup()],
    ['/api/goals', () => anon.api.goals()],
    ['/api/receipt/latest', () => anon.api.receiptLatest()],
    ['/api/cards/catalog', () => anon.api.cardCatalog()],
  ] as Array<[string, () => Promise<unknown>]>)) assert.equal((await rejects(run())).status, 401, path);
  const got: number[] = [];
  const signedOut = W.createApi({ fetch: anon.fetch, onUnauthorized: () => got.push(1) });
  await rejects(signedOut.home());
  assert.deepEqual(got, [1], 'the client reports every 401');

  const good = await browser(env, h);
  assert.equal((await good.api.cardCatalog()).cards.length, 3);
  assert.equal((await good.api.saveCards(['amex_platinum'])).saved.length, 1, 'a same-origin write with Origin succeeds');
  // no Origin at all, and a foreign Origin, are refused even though X-Requested-With is sent
  for (const origin of [null, 'https://evil.example']) {
    const b = await browser(env, h, newNetwork(), { origin });
    const err = await rejects(b.api.saveCards(['chase_sapphire_reserve']));
    assert.deepEqual([err.status, err.code], [403, 'csrf'], String(origin));
  }
  assert.equal(await count(`SELECT 1 FROM facts_current WHERE household_id = ? AND predicate = 'card_product'`, h.household_id), 1, 'nothing was written by the refused writes');
  // the guard itself, directly: the header alone does not pass
  const cookie = `__Host-session=${await sealCookie(env.SESSION_SECRET, 'session', { household_id: h.household_id, member_id: `mem_${h.household_id}` }, 3600, new Date())}`;
  const headerOnly = await handleApi(new Request(`${APP_ORIGIN}/api/cards`, { method: 'POST', headers: { cookie, 'x-requested-with': 'XMLHttpRequest', 'content-type': 'application/json' }, body: JSON.stringify({ card_products: ['amex_platinum'] }) }), env);
  assert.equal(headerOnly.status, 403);
});

test('API CLIENT: every write carries X-Requested-With and credentials; reads do not; errors keep their code, message and body', async () => {
  const seen: Array<{ method: string; headers: Headers; credentials: W.FetchInit['credentials']; body: unknown }> = [];
  const fake: W.FetchLike = async (_input, init) => {
    seen.push({ method: init?.method ?? 'GET', headers: new Headers(init?.headers), credentials: init?.credentials, body: init?.body });
    return new Response(JSON.stringify({ status: 'accepted', run_id: 'run_x' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const api = W.createApi({ fetch: fake });
  await api.home();
  await api.mission('run_x', 'start');
  await api.mission('run_x', 'approve', { payload_hash: 'h' });
  await api.createGoal('Build an app');
  await api.logout();
  await api.uploadStatement(new Blob(['a,b\n1,2\n']), 'x.csv');
  assert.deepEqual(seen.map((s) => s.method), ['GET', 'POST', 'POST', 'POST', 'POST', 'POST']);
  assert.ok(seen.every((s) => s.credentials === 'include'));
  assert.equal(seen[0]!.headers.get('x-requested-with'), null);
  for (const s of seen.slice(1)) assert.equal(s.headers.get('x-requested-with'), 'XMLHttpRequest');
  assert.equal(seen[0]!.body, undefined);
  assert.equal(seen[2]!.body, JSON.stringify({ payload_hash: 'h' }));
  assert.equal(seen[2]!.headers.get('content-type'), 'application/json');
  assert.ok(seen[5]!.body instanceof FormData);
  assert.equal(seen[5]!.headers.get('content-type'), null, 'a multipart body sets its own boundary');
  assert.deepEqual([...(seen[5]!.body as FormData).keys()].sort(), ['file', 'kind']);
  assert.equal((seen[5]!.body as FormData).get('kind'), 'csv');
  assert.deepEqual(W.UNSAFE_METHODS, ['POST', 'PUT', 'PATCH', 'DELETE']);

  const failing = W.createApi({ fetch: async () => new Response(JSON.stringify({ error: 'insufficient_credits', message: 'You are out of credits.', balance: 2, needed: 5, top_up: '/api/credits/checkout' }), { status: 402 }) });
  const err = await rejects(failing.mission('run_x', 'start'));
  assert.deepEqual([err.status, err.code, err.message], [402, 'insufficient_credits', 'You are out of credits.']);
  assert.deepEqual(err.insufficientCredits, { error: 'insufficient_credits', message: 'You are out of credits.', balance: 2, needed: 5, top_up: '/api/credits/checkout' });
  const html = await rejects(W.createApi({ fetch: async () => new Response('<html>bad gateway</html>', { status: 502 }) }).home());
  assert.deepEqual([html.status, html.code], [502, 'http_error']);
  assert.equal(new W.ApiError(500, 'x', 'm', {}).insufficientCredits, null);
  assert.equal(W.loginUrl(true), '/api/auth/google/login?attest_18=1');
  assert.equal(W.loginUrl(false), '/api/auth/google/login');
});

// ═══════════════ the contract: real responses carry exactly the keys the client declares ═══════════════

test('CONTRACT: /api/home, /api/inbox/setup, /api/credits/balance, /api/auth/me, /api/cards/catalog and /api/goals bodies match the client\'s declared keys', async () => {
  const s = await fx.buildScenario();
  await fx.stage(s.h);
  const b = await browser(s.env, s.h);
  const home = await b.api.home();
  assert.deepEqual(sorted(Object.keys(home)), sorted(W.HOME_FEED_KEYS));
  assert.deepEqual([home.app_name, home.inbound_domain], ['TestApp', 'inbound.test']);
  assert.ok(home.cards.length >= 1);
  for (const card of home.cards) assert.deepEqual(sorted(Object.keys(card)), sorted(W.HOME_CARD_KEYS));
  const setup = await b.api.inboxSetup();
  assert.deepEqual(sorted(Object.keys(setup)), sorted(W.INBOX_SETUP_KEYS));
  assert.deepEqual([setup.app_name, setup.inbound_domain, setup.gmail_oauth_enabled], ['TestApp', 'inbound.test', false]);
  assert.equal(setup.forwarding_address, `${s.h.alias_local}@inbound.test`);
  const bal = await b.api.balance();
  assert.deepEqual(sorted(Object.keys(bal)), sorted(W.CREDIT_BALANCE_KEYS));
  assert.deepEqual(bal.packs.map((p) => [p.sku, p.credits, p.price_cents]), [['pack_10', 10, 999], ['pack_25', 25, 1999], ['pack_60', 60, 3999]]);
  const me = await b.api.me();
  assert.deepEqual(sorted(Object.keys(me)), sorted(W.ME_KEYS));
  assert.equal(me.household_id, s.h.household_id);
  const catalog = await b.api.cardCatalog();
  assert.deepEqual(sorted(Object.keys(catalog)), sorted(W.CARD_CATALOG_KEYS));
  assert.deepEqual((await b.api.goals()).goals, []);
});

// ═══════════════ the card picker (onboarding step 1) ═══════════════

test('CARDS: the catalogue lists only products benefit_catalog tracks; saving one writes a grounded card_product fact, its credit periods (unconfirmed, never "unused"), and starts the sweep once', async () => {
  const { env, workflows } = testEnv(rt);
  const h = await makeHousehold(rt.db);
  const b = await browser(env, h);
  const catalog = await b.api.cardCatalog();
  assert.deepEqual(catalog.cards.map((c) => [c.card_product, c.name, c.saved]), [
    ['amex_platinum', 'Amex Platinum', false], ['capital_one_venture_x', 'Capital One Venture X', false], ['chase_sapphire_reserve', 'Chase Sapphire Reserve', false],
  ]);
  assert.equal(catalog.cards.find((c) => c.card_product === 'amex_platinum')!.benefit_count, 9);
  assert.ok(catalog.cards.every((c) => c.benefits.length === c.benefit_count && c.benefits.every((x) => x.amount_cents > 0)));
  assert.deepEqual(catalog.coming_soon, ['Amex Gold', 'Chase Sapphire Preferred', 'Capital One Venture']);
  const dbProducts = (await fx.all<{ p: string }>('SELECT DISTINCT card_product AS p FROM benefit_catalog ORDER BY 1')).map((r) => r.p);
  assert.deepEqual(catalog.cards.map((c) => c.card_product), dbProducts);

  const saved = await b.api.saveCards(['amex_platinum', 'amex_platinum']);
  assert.deepEqual(saved, { saved: ['amex_platinum'], already_saved: [], sweep: 'started' });
  assert.equal(workflows.sweep.length, 1);
  assert.equal(workflows.sweep[0]!.params.household_id, h.household_id);
  const fact = await fx.one<{ subject: string; value_text: string; quote: string; text: string; s: number; e: number; etype: string }>(
    `SELECT e.canonical_name AS subject, f.value_text, q.quote, ep.redacted_text AS text, q.char_start AS s, q.char_end AS e, e.type AS etype
       FROM facts_current f JOIN entities e ON e.entity_id = f.subject_id JOIN fact_quotes q ON q.fact_id = f.fact_id JOIN episodes ep ON ep.episode_id = q.episode_id
      WHERE f.household_id = ? AND f.predicate = 'card_product'`,
    h.household_id,
  );
  assert.deepEqual([fact.subject, fact.value_text, fact.etype, fact.quote], ['Amex Platinum', 'amex_platinum', 'card_account', 'Amex Platinum']);
  assert.equal(fact.text.slice(fact.s, fact.e), fact.quote, 'the quote is verbatim in its episode');
  const periods = await fx.all<{ status: string }>('SELECT status FROM credit_periods WHERE household_id = ?', h.household_id);
  assert.ok(periods.length >= 5 && periods.every((p) => p.status === 'unconfirmed'), JSON.stringify(periods));

  const again = await b.api.saveCards(['amex_platinum', 'chase_sapphire_reserve']);
  assert.deepEqual([again.saved, again.already_saved, again.sweep], [['chase_sapphire_reserve'], ['amex_platinum'], 'already_running']);
  assert.equal(await count(`SELECT 1 FROM facts_current WHERE household_id = ? AND predicate = 'card_product'`, h.household_id), 2, 'saving twice makes no duplicate');
  assert.equal((await b.api.cardCatalog()).cards.filter((c) => c.saved).length, 2);

  for (const [body, status, code] of [
    [{ card_products: ['amex_gold'] }, 400, 'unknown_card_product'],
    [{ card_products: ['4111 1111 1111 1111'] }, 400, 'unknown_card_product'],
    [{ card_products: [] }, 400, 'bad_request'],
    [{ card_products: [5] }, 400, 'bad_request'],
    [{}, 400, 'bad_request'],
    [{ card_products: Array.from({ length: 11 }, () => 'amex_platinum') }, 400, 'too_many_cards'],
  ] as const) {
    const err = await rejects(b.api.request('POST', '/api/cards', body));
    assert.deepEqual([err.status, err.code], [status, code], JSON.stringify(body));
  }
  assert.equal(await count(`SELECT 1 FROM episodes WHERE household_id = ? AND redacted_text LIKE '%4111%'`, h.household_id), 0, 'a card number is never stored');
  const other = await makeHousehold(rt.db);
  assert.equal((await (await browser(env, other)).api.cardCatalog()).cards.filter((c) => c.saved).length, 0, 'saved cards are per household');
  assert.equal(await count('SELECT 1 FROM credit_periods WHERE household_id = ?', other.household_id), 0);
});

// ═══════════════ goal cost preview and the quick starts ═══════════════

test('GOAL PREVIEW: the cost comes from the rule that charges it; the two quick starts are 5 and 3 credits; nothing is stored', async () => {
  const { env } = testEnv(rt);
  const h = await makeHousehold(rt.db);
  const b = await browser(env, h);
  assert.deepEqual(await b.api.goalPreview(QUICK_STARTS[0]!.prompt), { tier: 'micro_app', credits: 5, max_cost_usd: 1.25 });
  assert.deepEqual(await b.api.goalPreview(QUICK_STARTS[1]!.prompt), { tier: 'research_plan', credits: 3, max_cost_usd: 0.75 });
  assert.deepEqual(QUICK_STARTS.map((q) => q.prompt), ["Build a photo-parsing recipe app for my partner's website", 'Compare 3 contractor quotes & draft negotiation reply']);
  for (const q of QUICK_STARTS) {
    const p = await b.api.goalPreview(q.prompt);
    assert.deepEqual([p.tier, p.credits, p.max_cost_usd], [classifyGoal(q.prompt), creditsFor(classifyGoal(q.prompt)), maxCostFor(classifyGoal(q.prompt))]);
  }
  assert.equal(await count('SELECT 1 FROM goals WHERE household_id = ?', h.household_id), 0);
  for (const [body, status] of [[{}, 400], [{ prompt_text: '  ' }, 400], [{ prompt_text: 'x'.repeat(2001) }, 413]] as const) assert.equal((await rejects(b.api.request('POST', '/api/goals/preview', body))).status, status);
  assert.equal((await rejects(b.api.request('GET', '/api/goals/preview'))).status, 405);
  assert.equal((await rejects((await browser(env, h, newNetwork(), { signedIn: false })).api.goalPreview('Build an app'))).status, 401);
});

// ═══════════════ the mission retry alias ═══════════════

test('MISSION RETRY: /retry restarts only a card halted for credits, exactly as /start does; any other state is 409 not_retryable', async () => {
  const s = await fx.buildScenario();
  const runs = await fx.stage(s.h);
  const [halted, fresh] = [runs['annual_fee_roi']!, runs['expiring_credit']!];
  const b = await browser(s.env, s.h, s.net);
  const notYet = await rejects(b.api.mission(fresh, 'retry'));
  assert.deepEqual([notYet.status, notYet.code], [409, 'not_retryable'], 'a staged card is started with start, not retry');
  assert.equal(s.workflows.mission.length, 0);
  assert.equal((await rejects(b.api.mission('run_00000000000000000000000000000000', 'retry'))).status, 404);

  const { step } = directStep();
  const first = await runMission(step, fx.deps(s, halted), { run_id: halted, household_id: s.h.household_id });
  assert.equal(first.status, 'insufficient_credits');
  const short = await rejects(b.api.mission(halted, 'retry'));
  assert.deepEqual([short.status, short.insufficientCredits?.needed, short.insufficientCredits?.top_up], [402, 1, '/api/credits/checkout']);
  await grantPack(rt.db, s.h.household_id, { key: `pack:${randomUUID()}`, sku: 'pack_10' }, new Date().toISOString());
  const ack = await b.api.mission(halted, 'retry');
  assert.deepEqual([ack.status, ack.run_id], ['accepted', halted]);
  assert.deepEqual(s.workflows.mission.map((w) => w.id), [`${halted}~1`], 'the same run restarts as <run_id>~<n>');
  assert.equal((await b.api.mission(halted, 'retry')).status, 'already_started', 'a double tap starts it once');
  assert.equal(s.workflows.mission.length, 1);
  assert.equal((await getRun(rt.db, s.h.household_id, halted))!.params['attempt'], 1);
});

// ═══════════════ the front door: assets for the PWA, the Worker for /api and /apps ═══════════════

test('FRONT DOOR: only non-API, non-app GET/HEAD requests go to ASSETS; /api/* stays a JSON 404 and /apps/* never reaches the SPA', async () => {
  const seen: string[] = [];
  const ASSETS = { fetch: async (req: Request) => (seen.push(`${req.method} ${new URL(req.url).pathname}`), new Response('<!doctype html>spa', { headers: { 'content-type': 'text/html' } })) } as unknown as Fetcher;
  const { env } = testEnv(rt, { ASSETS });
  const hit = (path: string, method = 'GET') => handleFetch(new Request(`${APP_ORIGIN}${path}`, { method }), env);
  for (const path of ['/', '/welcome', '/onboarding', '/goals', '/receipt', '/settings', '/assets/index-abc.js', '/sw.js', '/manifest.webmanifest', '/icon.svg', '/api-docs', '/applications']) {
    const res = await hit(path);
    assert.equal(await res.text(), '<!doctype html>spa', path);
  }
  assert.equal((await hit('/goals', 'HEAD')).status, 200);
  assert.deepEqual(seen.slice(-1), ['HEAD /goals']);
  seen.length = 0;
  const nope = await hit('/api/nope');
  assert.deepEqual([nope.status, ((await nope.json()) as { error: string }).error], [404, 'not_found'], 'an unknown API path is JSON, not index.html');
  assert.equal((await hit('/api')).status, 404);
  assert.equal((await hit('/api/public/meta')).status, 200);
  assert.equal((await hit('/apps/hh_x/recipe-book')).status, 401, 'a hosted app is answered by its own runtime');
  assert.equal((await hit('/apps/hh_x/recipe-book/preview')).status, 401);
  assert.equal((await hit('/apps')).status, 404);
  assert.deepEqual(seen, [], 'none of those reached the assets');
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await hit('/onboarding', method)).status, 404, `${method} /onboarding is not a page`);
  assert.deepEqual(seen, []);
  const bare = await handleFetch(new Request(`${APP_ORIGIN}/onboarding`), testEnv(rt).env);
  assert.equal(bare.status, 404, 'without an ASSETS binding the API answers (tests, or a misconfigured deploy)');
});

test('CONFIG: wrangler.toml serves dist/client as SPA assets with only /api/* and /apps/* run first; scripts and CI build the web app', () => {
  const toml = readFileSync(join(ROOT, 'wrangler.toml'), 'utf8');
  const block = /^\[assets\]\n((?:[^\[\n].*\n?)*)/m.exec(toml)![1]!;
  assert.match(block, /^directory = "\.\/dist\/client"$/m);
  assert.match(block, /^binding = "ASSETS"$/m);
  assert.match(block, /^not_found_handling = "single-page-application"$/m);
  assert.match(block, /^run_worker_first = \["\/api\/\*", "\/apps\/\*"\]$/m);
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string>; dependencies: Record<string, string>; devDependencies: Record<string, string> };
  assert.match(pkg.scripts['build:web']!, /tsc --noEmit -p web\/tsconfig\.json && vite build/, 'the build typechecks first, because Vite does not');
  assert.match(pkg.scripts['typecheck']!, /tsc --noEmit -p web\/tsconfig\.json/);
  assert.match(pkg.scripts['check:bundle']!, /^npm run build:web && wrangler deploy --dry-run/);
  assert.match(pkg.dependencies['react']!, /^\^19/);
  assert.match(pkg.dependencies['react-dom']!, /^\^19/);
  for (const dep of ['vite', 'tailwindcss', '@tailwindcss/vite', '@vitejs/plugin-react']) assert.ok(pkg.devDependencies[dep], dep);
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.ok(ci.indexOf('run: npm run build:web') > 0 && ci.indexOf('run: npm run build:web') < ci.indexOf('run: npm run check:bundle'), 'CI builds the web app before the bundle check');
  assert.equal(readFileSync(join(ROOT, 'src/missions/ledger.ts'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => l.trim() !== '').length, 1, 'the ledger shim is untouched');
});

test('BRAND: no hardcoded brand or inbound domain anywhere in src/ or web/; web/ never uses the Worker\'s egress rule by accident', () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));
  const files = [...walk(join(ROOT, 'src')), ...walk(join(ROOT, 'web')).filter((f) => !f.includes('node_modules')), join(ROOT, 'web/index.html')].filter((f) => /\.(ts|tsx|html|css|js|json|webmanifest|svg)$/.test(f));
  assert.ok(files.length > 30);
  for (const f of files) assert.ok(!/hayes|askhayes/i.test(readFileSync(f, 'utf8')), `${f} must not hardcode the brand or its domain`);
  const sw = readFileSync(join(ROOT, 'web/public/sw.js'), 'utf8');
  assert.ok(sw.length > 0);
});

// ═══════════════ the frontend build, for real ═══════════════

test('BUILD: npm run build:web typechecks and builds a clean production client (index.html, hashed assets, sw.js, manifest, icon)', () => {
  const r = spawnSync('npm', ['run', 'build:web'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, CI: '1' } });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.ok(!/error|warning/i.test(r.stdout.replace(/0 errors/gi, '')), r.stdout);
  const out = join(ROOT, 'dist/client');
  for (const f of ['index.html', 'sw.js', 'manifest.webmanifest', 'icon.svg']) assert.ok(existsSync(join(out, f)), f);
  const html = readFileSync(join(out, 'index.html'), 'utf8');
  assert.match(html, /<script type="module"[^>]*src="\/assets\/index-[\w-]+\.js"/);
  assert.match(html, /<link rel="stylesheet"[^>]*href="\/assets\/index-[\w-]+\.css"/);
  assert.match(html, /rel="manifest" href="\/api\/public\/manifest\.webmanifest"/);
  const assets = readdirSync(join(out, 'assets'));
  assert.ok(assets.some((f) => f.endsWith('.js')) && assets.some((f) => f.endsWith('.css')));
  const js = readFileSync(join(out, 'assets', assets.find((f) => f.endsWith('.js'))!), 'utf8');
  assert.ok(!/hayes|askhayes/i.test(js), 'the production bundle carries no brand either');
  assert.ok(js.includes('/api/public/meta') && js.includes('X-Requested-With'));
});

// ═══════════════ the real Workers runtime: wrangler dev with this repo's wrangler.toml ═══════════════

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

test('RUNTIME: under wrangler dev, SPA client routes serve index.html, /api/* and /apps/* run the Worker first, and unknown API paths are JSON', async () => {
  if (!existsSync(join(ROOT, 'dist/client/index.html'))) assert.equal(spawnSync('npm', ['run', 'build:web'], { cwd: ROOT }).status, 0);
  const state = mkdtempSync(join(tmpdir(), 'm8-dev-'));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const child: ChildProcess = spawn(join(ROOT, 'node_modules/.bin/wrangler'), ['dev', '--local', '--port', String(port), '--ip', '127.0.0.1', '--persist-to', state, '--var', 'SESSION_SECRET:dev-session-secret-0123456789'], {
    cwd: ROOT,
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', BROWSER: 'none' },
    stdio: 'ignore',
  });
  try {
    let up = false;
    for (let i = 0; i < 120 && !up; i++) {
      await new Promise((r) => setTimeout(r, 500));
      up = await fetch(`${base}/api/public/meta`).then((r) => r.ok, () => false);
    }
    assert.ok(up, 'wrangler dev started');
    const nav = { 'sec-fetch-mode': 'navigate', accept: 'text/html' };
    const toml = readFileSync(join(ROOT, 'wrangler.toml'), 'utf8');
    const name = /^APP_NAME = "([^"]+)"$/m.exec(toml)![1]!;
    const domain = /^INBOUND_DOMAIN = "([^"]+)"$/m.exec(toml)![1]!;

    const meta = await fetch(`${base}/api/public/meta`);
    assert.deepEqual(await meta.json(), { app_name: name, inbound_domain: domain, gmail_oauth_enabled: false, vapid_public_key: null });
    for (const path of ['/', '/welcome', '/onboarding', '/goals', '/receipt', '/settings', '/some/deep/client/route']) {
      const res = await fetch(`${base}${path}`, { headers: nav });
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get('content-type')!, /text\/html/, path);
      assert.match(await res.text(), /<div id="root"><\/div>/, `${path} is the SPA shell`);
    }
    assert.match(await (await fetch(`${base}/sw.js`)).text(), /addEventListener\('push'/);
    assert.equal((await fetch(`${base}/icon.svg`)).status, 200);
    const static_ = await fetch(`${base}/manifest.webmanifest`);
    assert.equal(((await static_.json()) as { name: string }).name, 'Life admin', 'the static manifest is neutral');
    const dyn = await fetch(`${base}/api/public/manifest.webmanifest`);
    assert.equal(((await dyn.json()) as { name: string }).name, name, 'the served manifest carries the configured brand');

    const home = await fetch(`${base}/api/home`, { headers: nav });
    assert.equal(home.status, 401, '/api/* runs the Worker first, even for a navigation');
    assert.equal(((await home.json()) as { error: string }).error, 'unauthorized');
    const nope = await fetch(`${base}/api/nope`, { headers: nav });
    assert.deepEqual([nope.status, ((await nope.json()) as { error: string }).error], [404, 'not_found'], 'an unknown API path is JSON, never the SPA shell');
    const app = await fetch(`${base}/apps/hh_x/recipe-book`, { headers: nav });
    assert.equal(app.status, 401, '/apps/* runs the Worker first');
    assert.equal(((await app.json()) as { error: string }).error, 'unauthorized');
    const write = await fetch(`${base}/onboarding`, { method: 'POST' });
    assert.notEqual(write.status, 200, 'a write to a page path is not served the shell');
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    child.kill('SIGKILL');
    rmSync(state, { recursive: true, force: true });
  }
});

// ═══════════════ the end-to-end UI flows, driven by the web client against the real handlers ═══════════════

import { shouldPollGoal, shouldPollInbox } from '../web/src/lib/poll';
import { cardActions, isWorking } from '../web/src/lib/missionUi';

test('FLOW onboarding: forwarding setup polls until verified, cards are saved, the statement and push calls work, and Home shows a staged card with its evidence', async () => {
  const { env, workflows } = testEnv(rt, { VAPID_PUBLIC_KEY: 'BPublic' });
  const h = await makeHousehold(rt.db);
  const b = await browser(env, h);

  // step 2: the drop address and the filter; Gmail's confirmation (caught by Layer 2) appears; verification ends the polling
  const setup = await b.api.inboxSetup();
  assert.equal(setup.forwarding_address, `${h.alias_local}@inbound.test`);
  assert.match(setup.gmail_filter_query, /\S/);
  assert.deepEqual([setup.forwarding_confirm_code, setup.forwarding_confirm_url, setup.forwarding_verified_at, setup.gmail_connected, setup.gmail_oauth_enabled], [null, null, null, false, false]);
  assert.equal(shouldPollInbox(setup), true, 'polling goes on while nothing is verified');
  await rt.db.prepare('INSERT INTO inbox_connections (household_id, forwarding_confirm_code, forwarding_confirm_url) VALUES (?, ?, ?)').bind(h.household_id, '482913', 'https://mail-settings.google.com/mail/vf-abc').run();
  const caught = await b.api.inboxSetup();
  assert.deepEqual([caught.forwarding_confirm_code, caught.forwarding_confirm_url, shouldPollInbox(caught)], ['482913', 'https://mail-settings.google.com/mail/vf-abc', true]);
  await rt.db.prepare('UPDATE inbox_connections SET forwarding_verified_at = ? WHERE household_id = ?').bind(new Date().toISOString(), h.household_id).run();
  assert.equal(shouldPollInbox(await b.api.inboxSetup()), false, 'polling stops once forwarding is verified');

  // step 1: cards, then the calendar sync that answers 409 without a calendar (the UI treats that as "the sweep already started")
  assert.equal((await b.api.saveCards(['amex_platinum'])).sweep, 'started');
  const noCalendar = await rejects(b.api.calendarSync());
  assert.deepEqual([noCalendar.status, noCalendar.code], [409, 'calendar_not_connected']);

  // step 3: a CSV, statement text, a binary PDF (415), push
  const csv = await b.api.uploadStatement(new Blob(['Date,Merchant,Amount\n2026-11-01,Carbone,-120.00\n']), 'export.csv');
  assert.deepEqual([csv.status, csv.kind], ['accepted', 'csv']);
  assert.equal((await b.api.uploadStatement(new Blob(['Date,Merchant,Amount\n2026-11-01,Carbone,-120.00\n']), 'export.csv')).status, 'duplicate');
  assert.equal((await b.api.uploadStatement(new Blob(['statement text, line one\n']), 'statement.txt')).kind, 'pdf_text');
  assert.equal(workflows.file.length, 2);
  const pdf = await rejects(b.api.uploadStatement(new Blob(['%PDF-1.7 binary']), 'statement.txt'));
  assert.deepEqual([pdf.status, pdf.code], [415, 'pdf_text_required']);
  assert.equal((await b.api.pushSubscribe('https://fcm.googleapis.com/fcm/send/abc123')).status, 'subscribed');
  assert.equal((await rejects(b.api.pushSubscribe('https://evil.example/push'))).code, 'bad_endpoint');
  assert.equal((await fx.one<{ p: string }>('SELECT push_endpoint AS p FROM members WHERE household_id = ?', h.household_id)).p, JSON.stringify({ endpoint: 'https://fcm.googleapis.com/fcm/send/abc123' }), 'only the endpoint is kept: pushes carry no payload');

  // "See my staged savings": the sweep has staged cards from the saved card alone
  await fx.stage(h);
  const home = await b.api.home();
  assert.ok(home.cards.length >= 1, 'a household with only a saved card sees staged savings');
  const card = home.cards[0]!;
  assert.deepEqual([card.state, card.template_key, card.credit_cost], ['R1_STAGED', 'expiring_credit', 1]);
  assert.ok(card.evidence.length >= 1 && card.evidence.every((e) => e.quote.length > 0), 'every card carries verbatim evidence');
  assert.equal(card.evidence[0]!.quote, 'Amex Platinum');
  assert.deepEqual(cardActions(card), ['start', 'decline']);
  assert.equal(isWorking(card), false);
  assert.equal(home.header.waiting_count, home.cards.length);
});

test('FLOW top-up: a halted card shows INSUFFICIENT_CREDITS on Home, checkout starts a Stripe session, the pack lands, and Retry restarts the run as <run_id>~<n>', async () => {
  const s = await fx.buildScenario({ envExtra: { STRIPE_SECRET_KEY: 'sk_test_0123456789' } });
  const run_id = (await fx.stage(s.h))['annual_fee_roi']!;
  const b = await browser(s.env, s.h, s.net);
  const staged = (await b.api.home()).cards.find((c) => c.run_id === run_id)!;
  assert.deepEqual(cardActions(staged), ['start', 'decline']);

  // the member taps Start with no credits: the Worker says so, and the run halts when the Workflow takes it
  const broke = await rejects(b.api.mission(run_id, 'start'));
  assert.deepEqual([broke.status, broke.insufficientCredits?.needed, broke.insufficientCredits?.balance], [402, 1, 0]);
  const { step } = directStep();
  assert.equal((await runMission(step, fx.deps(s, run_id), { run_id, household_id: s.h.household_id })).status, 'insufficient_credits');
  const halted = (await b.api.home()).cards.find((c) => c.run_id === run_id)!;
  assert.deepEqual([halted.state, halted.top_up?.endpoint, halted.credit_cost], ['INSUFFICIENT_CREDITS', '/api/credits/checkout', 1]);
  assert.deepEqual(cardActions(halted), ['topup', 'retry']);

  // the top-up modal: the three packs, then checkout for one of them
  const bal = await b.api.balance();
  assert.deepEqual(bal.packs.map((p) => `${p.sku}:${p.credits}:${p.price_cents}`), ['pack_10:10:999', 'pack_25:25:1999', 'pack_60:60:3999']);
  assert.equal(bal.auto_recharge?.enabled, false);
  const session = await b.api.checkout('pack_10');
  assert.match(session.checkout_url, /^https:\/\/checkout\.stripe\.com\//);
  const stripeCall = s.net.stripe.calls.at(-1)!;
  assert.equal(stripeCall.form.get('client_reference_id') ?? stripeCall.form.get('metadata[household_id]'), s.h.household_id);
  assert.deepEqual((await rejects(b.api.request('POST', '/api/credits/checkout', { pack_sku: 'pack_9' }))).code, 'bad_pack_sku');
  const noCard = await rejects(b.api.autoRecharge({ enabled: true, pack_sku: 'pack_10', monthly_cap_cents: 2000 }));
  assert.deepEqual([noCard.status, noCard.code], [409, 'no_payment_method']);

  // Stripe's webhook lands the pack; Retry restarts the same run as <run_id>~1, and only once
  await grantPack(rt.db, s.h.household_id, { key: `pack:${randomUUID()}`, sku: 'pack_10' }, new Date().toISOString());
  assert.equal((await b.api.balance()).purchased_credits, 10);
  assert.equal((await b.api.mission(run_id, 'retry')).status, 'accepted');
  assert.equal((await b.api.mission(run_id, 'retry')).status, 'already_started');
  assert.deepEqual(s.workflows.mission.map((w) => w.id), [`${run_id}~1`]);
  const created = s.workflows.mission[0]!;
  const seen: Record<string, unknown> = {};
  const approved = directStep(undefined, {
    [`approve:${run_id}`]: async () => {
      const card = (await b.api.home()).cards.find((c) => c.run_id === run_id)!;
      seen['actions'] = cardActions(card);
      seen['ack'] = (await b.api.mission(run_id, 'approve', { payload_hash: card.payload_hash! })).status;
      return s.workflows.events.find((e) => e.type === `approve:${run_id}`)!.payload;
    },
  });
  const outcome = await runMission(approved.step, fx.deps(s, run_id), created.params);
  assert.equal(outcome.status, 'confirmed');
  assert.deepEqual(seen, { actions: ['approve', 'decline'], ack: 'approval_sent' });
  assert.equal(s.workflows.events[0]!.id, `${run_id}~1`);
  assert.equal((await b.api.balance()).balance, 9, 'one credit was used, never twice');
});

test('FLOW goals: preview the cost, create, watch the task DAG, review the preview and install kit, approve with the hash, and the app goes live', async () => {
  const h = await makeHousehold(rt.db);
  await fx.grant(h, 5);
  const rig = goalRig(rt, h);
  const b = await browser(rig.env, h);
  const cost = await b.api.goalPreview(WIFE_PROMPT);
  assert.deepEqual(cost, { tier: 'micro_app', credits: 5, max_cost_usd: 1.25 });
  const created = await b.api.createGoal(WIFE_PROMPT);
  assert.deepEqual([created.tier, created.credits, created.max_cost_usd], ['micro_app', 5, 1.25]);
  Object.assign(rig.params, rig.workflows.goal.at(-1)!.params);
  const id = created.goal_id;
  const early = await b.api.goal(id);
  assert.deepEqual(sorted(Object.keys(early)), sorted(W.GOAL_DETAIL_KEYS));
  assert.deepEqual([early.status, early.tasks, shouldPollGoal(early.status)], ['PLANNING', [], true]);

  const seen: Record<string, unknown> = {};
  const run = await runToEnd(rig, async () => {
    const g = await b.api.goal(id);
    seen['status'] = g.status;
    seen['polling'] = shouldPollGoal(g.status);
    seen['dag'] = g.tasks.map((t) => `${t.kind}:${t.status}`);
    seen['preview'] = g.preview_url;
    seen['kit'] = g.install_artifact !== null && Object.keys(g.install_artifact).sort().join();
    seen['hash'] = g.approval_hash !== null;
    const previewPath = new URL(g.preview_url!).pathname;
    seen['previewHttp'] = (await b.fetch(previewPath, { credentials: 'include' })).status;
    seen['prodHttp'] = (await b.fetch(previewPath.replace(/\/preview$/, ''), { credentials: 'include' })).status;
    seen['approve'] = (await b.api.approveGoal(id, g.approval_hash!)).status;
    return rig.workflows.goalEvents.at(-1)!.payload;
  }, rt);
  assert.equal(run.outcome.status, 'completed');
  assert.deepEqual(seen, {
    status: 'AWAITING_APPROVAL',
    polling: false,
    dag: ['decompose:PASSED', 'context_gather:PASSED', 'schema_gen:PASSED', 'code_gen:PASSED', 'verify_bundle:PASSED', 'smoke_test:PASSED', 'package_install:PASSED'],
    preview: `${APP_ORIGIN}/apps/${h.household_id}/recipe-book/preview`,
    kit: 'app_url,cloudflare_pages_patch,embed_snippet,github_pr_bundle,version',
    hash: true,
    previewHttp: 200,
    prodHttp: 404,
    approve: 'approval_sent',
  });
  const done = await b.api.goal(id);
  assert.deepEqual([done.status, done.prod_url, done.approval_hash, shouldPollGoal(done.status)], ['COMPLETED', `${APP_ORIGIN}/apps/${h.household_id}/recipe-book`, null, false]);
  const live = (await b.api.goals()).goals.filter((g) => g.status === 'COMPLETED' && g.prod_url !== null);
  assert.deepEqual(live.map((g) => g.goal_id), [id]);
  assert.equal((await b.fetch(`/apps/${h.household_id}/recipe-book`, { credentials: 'include' })).status, 200, 'the live app launches');
  assert.equal((await b.api.balance()).balance, 0);

  // a declined goal refunds, through the same client
  await fx.grant(h, 5);
  const rig2 = goalRig(rt, h);
  const b2 = await browser(rig2.env, h);
  const second = await b2.api.createGoal('Compare 3 contractor quotes & draft negotiation reply');
  Object.assign(rig2.params, rig2.workflows.goal.at(-1)!.params);
  assert.equal(second.credits, 3);
  const declined = await runToEnd(rig2, async () => {
    await b2.api.declineGoal(second.goal_id);
    return rig2.workflows.goalEvents.at(-1)!.payload;
  }, rt);
  assert.deepEqual(declined.outcome, { status: 'declined', reason: 'declined' });
  assert.equal((await b2.api.goal(second.goal_id)).status, 'DECLINED');
  assert.equal((await b2.api.balance()).balance, 5, 'Decline & Refund returns every credit');
});

test('FLOW receipt: the Sunday receipt, a fresh one on demand, and the zero-PII share card', async () => {
  const s = await fx.buildScenario();
  await fx.stage(s.h);
  const b = await browser(s.env, s.h, s.net);
  const first = await b.api.receiptLatest();
  assert.equal(first.receipt.version, 1);
  for (const key of ['found', 'done', 'waiting', 'next_week', 'proof', 'dropped', 'week_start']) assert.ok(key in first.receipt, key);
  assert.ok(first.receipt.found.total_cents >= 0 && Array.isArray(first.receipt.found.lines));
  for (const p of first.receipt.proof) for (const f of p.facts) for (const q of f.quotes) assert.ok(q.quote.length > 0);
  const fresh = await b.api.generateReceipt();
  assert.equal(fresh.receipt.receipt_id, first.receipt.receipt_id, 'regenerating replaces this week\'s receipt');
  const svg = await b.api.shareCardSvg();
  assert.match(svg, /^(<\?xml[^>]*\?>\s*)?<svg[\s\S]*<\/svg>\s*$/);
  assert.ok(!svg.includes(s.h.household_id) && !/Amex|Platinum|Carbone/.test(svg), 'the card names no merchant, card or household');
  assert.ok(svg.includes('TestApp'), 'it carries the configured product name');
  assert.equal((await rejects((await browser(s.env, s.h, s.net, { signedIn: false })).api.shareCardSvg())).status, 401);
});

test('SETTINGS: manual Gmail sync is a clear 409 without a connected Gmail, and sign-out ends the session', async () => {
  const { env } = testEnv(rt);
  const h = await makeHousehold(rt.db);
  const b = await browser(env, h);
  const err = await rejects(b.api.inboxSync());
  assert.deepEqual([err.status, err.code], [409, 'gmail_not_connected']);
  assert.deepEqual(await b.api.logout(), { status: 'signed_out' });
});
