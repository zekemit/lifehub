/** What a tap does: the flow functions the screens call, run against stub API objects (and, in test/milestone8.test.ts, against the real handlers). */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, type AutoRecharge } from '../src/lib/api';
import {
  CAP_CHOICES_CENTS, PENDING_ACTION_TTL_MS, PREVIEW_DEBOUNCE_MS, capChoicesFor, cardActionFlow, chooseCap, goalPollingEnabled, homePollingEnabled, inboxPollingEnabled, nextAutoRecharge, prunePending, saveCardsFlow, startCheckout, uploadFlow,
} from '../src/lib/flows';

const apiError = (status: number, code: string, body: Record<string, unknown> = {}): ApiError => new ApiError(status, code, `message for ${code}`, body);

test('saveCardsFlow: saves, then syncs the calendar only when one is connected; a 409 from the sync is expected, anything else is not', async () => {
  const calls: string[] = [];
  const api = (sync: () => Promise<never> | Promise<{ status: 'accepted'; instance_id: string }>) => ({
    saveCards: async (p: string[]) => (calls.push(`save:${p.join(',')}`), { saved: p, already_saved: [], sweep: 'started' as const }),
    calendarSync: async () => (calls.push('sync'), sync()),
  });
  const ok = () => Promise.resolve({ status: 'accepted' as const, instance_id: 'i' });
  await saveCardsFlow(api(ok), ['amex_platinum'], false);
  assert.deepEqual(calls.splice(0), ['save:amex_platinum'], 'no connected calendar: no sync, no 409');
  await saveCardsFlow(api(ok), ['a', 'b'], true);
  assert.deepEqual(calls.splice(0), ['save:a,b', 'sync']);
  await saveCardsFlow(api(() => Promise.reject(apiError(409, 'calendar_not_connected'))), ['a'], true);
  assert.deepEqual(calls.splice(0), ['save:a', 'sync'], 'a 409 is swallowed');
  await assert.rejects(saveCardsFlow(api(() => Promise.reject(apiError(500, 'boom'))), ['a'], true), /message for boom/);
  await assert.rejects(saveCardsFlow(api(() => Promise.reject(new Error('network'))), ['a'], true), /network/);
  calls.length = 0;
  await assert.rejects(saveCardsFlow({ saveCards: async () => Promise.reject(apiError(400, 'unknown_card_product')), calendarSync: async () => (calls.push('sync'), { status: 'accepted' as const, instance_id: 'i' }) }, ['x'], true));
  assert.deepEqual(calls, [], 'a failed save never goes on to sync');
});

test('uploadFlow: a bad file is refused before any request; a good one reports accepted or duplicate; server errors keep their message', async () => {
  let sent = 0;
  const names: string[] = [];
  const api = (res: () => Promise<{ status: 'accepted' | 'duplicate'; instance_id: string; sha256: string }>) => ({ uploadStatement: async (_body: Blob, name: string) => (sent += 1, names.push(name), res()) });
  const body = new Blob(['x']);
  const ok = (status: 'accepted' | 'duplicate') => () => Promise.resolve({ status, instance_id: 'i', sha256: 's' });
  assert.deepEqual(await uploadFlow(api(ok('accepted')), { name: 'a.csv', size: 10, head: 'Date,', body }), { ok: true, status: 'accepted' });
  assert.deepEqual(await uploadFlow(api(ok('duplicate')), { name: 'a.txt', size: 10, head: 'text', body }), { ok: true, status: 'duplicate' });
  assert.equal(sent, 2);
  assert.deepEqual(names, ['a.csv', 'a.txt'], 'the server is told the real file name (it decides csv or text from it)');
  const pdf = await uploadFlow(api(ok('accepted')), { name: 'a.txt', size: 10, head: '%PDF-1.7', body });
  assert.equal(pdf.ok, false);
  assert.match((pdf as { message: string }).message, /PDF/);
  assert.equal((await uploadFlow(api(ok('accepted')), { name: 'a.xlsx', size: 10, head: 'PK', body })).ok, false);
  assert.equal((await uploadFlow(api(ok('accepted')), { name: 'a.csv', size: 0, head: '', body })).ok, false);
  assert.equal(sent, 2, 'refused files never reach the server');
  assert.deepEqual(await uploadFlow(api(() => Promise.reject(apiError(415, 'pdf_text_required'))), { name: 'a.csv', size: 10, head: 'D', body }), { ok: false, message: 'message for pdf_text_required' });
  assert.deepEqual(await uploadFlow(api(() => Promise.reject(new Error('x'))), { name: 'a.csv', size: 10, head: 'D', body }), { ok: false, message: 'The upload failed. Try again.' });
});

test('inboxPollingEnabled: only while step 2 is open and forwarding is unverified', () => {
  assert.equal(inboxPollingEnabled(2, null), true);
  assert.equal(inboxPollingEnabled(2, { forwarding_verified_at: null }), true);
  assert.equal(inboxPollingEnabled(2, { forwarding_verified_at: '2026-12-01T00:00:00Z' }), false);
  for (const step of [1, 3]) assert.equal(inboxPollingEnabled(step, { forwarding_verified_at: null }), false, `step ${step} does not poll`);
});

const card = { run_id: 'run_1', title: 'Use your credit', credit_cost: 3, payload_hash: 'hash' };

test('cardActionFlow: each button makes exactly its call; Top up and Open link make none; a 402, a changed card and other errors are told apart', async () => {
  const calls: Array<[string, string, unknown]> = [];
  const api = (fail?: unknown) => ({
    mission: async (run: string, action: string, body?: unknown) => {
      calls.push([run, action, body]);
      if (fail !== undefined) throw fail;
      return { status: 'accepted', run_id: run };
    },
  });
  for (const action of ['start', 'decline', 'confirm', 'retry'] as const) assert.deepEqual(await cardActionFlow(api() as never, card, action), { kind: 'done' }, action);
  assert.deepEqual(calls.splice(0), [['run_1', 'start', undefined], ['run_1', 'decline', undefined], ['run_1', 'confirm', undefined], ['run_1', 'retry', undefined]]);
  assert.deepEqual(await cardActionFlow(api() as never, card, 'approve'), { kind: 'done' });
  assert.deepEqual(calls.splice(0), [['run_1', 'approve', { payload_hash: 'hash' }]], 'approve sends the hash of the card the member saw');
  assert.deepEqual(await cardActionFlow(api() as never, { ...card, payload_hash: null }, 'approve'), { kind: 'noop' });
  assert.deepEqual(await cardActionFlow(api() as never, card, 'open_link'), { kind: 'noop' });
  assert.deepEqual(await cardActionFlow(api() as never, card, 'topup'), { kind: 'topup', reason: '"Use your credit" needs 3 credits.' });
  assert.deepEqual(calls, [], 'approve without a hash, Open link and Top up call nothing');

  const short = await cardActionFlow(api(apiError(402, 'insufficient_credits', { error: 'insufficient_credits', balance: 2, needed: 5, top_up: '/api/credits/checkout', message: 'm' })) as never, card, 'start');
  assert.deepEqual(short, { kind: 'short', reason: 'This needs 5 credits and you have 2 credits.' });
  assert.deepEqual(await cardActionFlow(api(apiError(409, 'payload_changed')) as never, card, 'approve'), { kind: 'changed' });
  assert.deepEqual(await cardActionFlow(api(apiError(409, 'not_awaiting')) as never, card, 'approve'), { kind: 'error', message: 'message for not_awaiting' });
  assert.deepEqual(await cardActionFlow(api(apiError(402, 'something_else')) as never, card, 'start'), { kind: 'error', message: 'message for something_else' });
  assert.deepEqual(await cardActionFlow(api(new Error('offline')) as never, card, 'start'), { kind: 'error', message: 'That did not go through. Try again.' });
});

test('startCheckout hands Stripe\'s address to the browser, and only once it has one', async () => {
  const went: string[] = [];
  await startCheckout({ checkout: async (sku: string) => ({ checkout_url: `https://checkout.example/${sku}`, session_id: 's' }) } as never, 'pack_25', (u) => went.push(u));
  assert.deepEqual(went, ['https://checkout.example/pack_25']);
  await assert.rejects(startCheckout({ checkout: async () => Promise.reject(apiError(503, 'billing_not_configured')) } as never, 'pack_10', (u) => went.push(u)), /billing_not_configured/);
  assert.equal(went.length, 1);
});

test('auto-recharge settings: limits start at the pack price, a stale limit falls back to the first allowed, the toggle flips the current state', () => {
  assert.deepEqual([...CAP_CHOICES_CENTS], [2000, 5000, 10000, 20000]);
  assert.deepEqual(capChoicesFor(999), [2000, 5000, 10000, 20000]);
  assert.deepEqual(capChoicesFor(2000), [2000, 5000, 10000, 20000], 'a cap equal to the price is allowed');
  assert.deepEqual(capChoicesFor(3999), [5000, 10000, 20000], 'the biggest pack drops the $20 limit');
  assert.deepEqual(capChoicesFor(undefined), [2000, 5000, 10000, 20000]);
  assert.equal(chooseCap([5000, 10000], 10000), 10000);
  assert.equal(chooseCap([5000, 10000], 2000), 5000);
  assert.equal(chooseCap([], 2000), 2000);
  const off = { enabled: false } as AutoRecharge;
  assert.deepEqual(nextAutoRecharge(off, 'pack_25', 5000), { enabled: true, pack_sku: 'pack_25', monthly_cap_cents: 5000 });
  assert.deepEqual(nextAutoRecharge({ ...off, enabled: true }, 'pack_10', 2000), { enabled: false, pack_sku: 'pack_10', monthly_cap_cents: 2000 });
  assert.equal(nextAutoRecharge(null, 'pack_10', 2000).enabled, true);
});

test('goals: the cost is asked for 400 ms after typing stops; a goal is polled while working or just decided', () => {
  assert.equal(PREVIEW_DEBOUNCE_MS, 400);
  for (const s of ['PLANNING', 'EXECUTING', 'VERIFYING', undefined]) assert.equal(goalPollingEnabled(s, false), true, String(s));
  for (const s of ['AWAITING_APPROVAL', 'COMPLETED', 'DECLINED', 'FAILED', 'INSUFFICIENT_CREDITS']) {
    assert.equal(goalPollingEnabled(s, false), false, s);
    assert.equal(goalPollingEnabled(s, true), true, `${s} right after a decision`);
  }
});

test('Home keeps polling after an accepted tap until the card\'s state moves (or a minute passes), then stops', () => {
  const staged = { run_id: 'run_1', state: 'R1_STAGED' as const, payload_hash: null };
  const moved = { ...staged, state: 'R2_AWAITING' as const, payload_hash: 'h' };
  const t0 = 1_000_000;
  const pending = { run_1: { state: 'R1_STAGED' as const, at: t0 } };
  assert.equal(PENDING_ACTION_TTL_MS, 60_000);
  assert.equal(homePollingEnabled([staged], {}, t0), false, 'a staged card nobody touched is not polled');
  assert.equal(homePollingEnabled([staged], pending, t0 + 1000), true, 'tapped, and the card still says R1_STAGED: the Workflow has not moved it yet');
  assert.equal(homePollingEnabled([moved], pending, t0 + 1000), false, 'the state moved on to something with a button: the poll can stop');
  assert.equal(homePollingEnabled([], pending, t0 + 1000), false, 'the card left Home');
  assert.equal(homePollingEnabled([staged], pending, t0 + PENDING_ACTION_TTL_MS - 1), true);
  assert.equal(homePollingEnabled([staged], pending, t0 + PENDING_ACTION_TTL_MS), false, 'a tap that never shows up stops being waited for after a minute');
  assert.equal(homePollingEnabled([{ ...staged, state: 'COMPILED' }], {}, t0), true, 'a card the Workflow is working on is polled with no pending tap');
  assert.deepEqual(prunePending(pending, [staged], t0), pending);
  assert.deepEqual(prunePending(pending, [moved], t0), {});
  assert.deepEqual(prunePending({ ...pending, run_2: { state: 'R1_STAGED', at: t0 } }, [staged, { run_id: 'run_2', state: 'R2_AWAITING' }], t0), pending, 'each run is judged on its own');
});
