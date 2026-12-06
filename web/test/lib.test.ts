/** The PWA's pure logic: formatting, which buttons a card shows, polling rules, goal wording, routes, push key and upload checks. */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creditsLabel, formatCents, formatUsd, relativeDays, safeHttpUrl, splitAddress, weekLabel } from '../src/lib/format';
import { ACTIVE_GOAL_STATUSES, POLL_BASE_MS, POLL_MAX_MS, pollDelay, shouldPollGoal, shouldPollInbox, startPolling, type Timers } from '../src/lib/poll';
import { BUTTON_LABELS, WORKING_STATES, cardActions, categoryOf, isWorking, missionCall, workingLabel, type CardAction } from '../src/lib/missionUi';
import { QUICK_STARTS, STATUS_LABELS, TASK_LABELS, currentTask, failureText, isTerminalGoal, selfCorrections } from '../src/lib/goalUi';
import { statementFileProblem, urlBase64ToUint8Array } from '../src/lib/pushKey';
import { PUBLIC_ROUTES, ROUTES, parseRoute } from '../src/lib/router';
import { failed, loading, ready } from '../src/lib/remote';
import type { GoalStatus, GoalTask, HomeCard, MissionState } from '../src/lib/api';

test('formatCents: whole dollars drop the cents; negatives and thousands read naturally', () => {
  assert.equal(formatCents(29_900), '$299');
  assert.equal(formatCents(1_250), '$12.50');
  assert.equal(formatCents(5), '$0.05');
  assert.equal(formatCents(0), '$0');
  assert.equal(formatCents(123_456_700), '$1,234,567');
  assert.equal(formatCents(-1_999), '-$19.99');
  assert.equal(formatCents(99.6), '$1', 'fractions of a cent round');
  assert.equal(formatUsd(0.25), '$0.25');
  assert.equal(formatUsd(1.25), '$1.25');
  assert.equal(formatUsd(3), '$3.00');
  assert.equal(creditsLabel(1), '1 credit');
  assert.equal(creditsLabel(5), '5 credits');
  assert.equal(creditsLabel(0), '0 credits');
});

test('relativeDays, splitAddress, safeHttpUrl, weekLabel', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  assert.equal(relativeDays(null, now), null);
  assert.equal(relativeDays('nonsense', now), null);
  assert.equal(relativeDays('2026-11-30T12:00:00Z', now), 'expired');
  assert.equal(relativeDays('2026-12-01T20:00:00Z', now), 'today');
  assert.equal(relativeDays('2026-12-02T12:00:00Z', now), 'tomorrow');
  assert.equal(relativeDays('2026-12-11T12:00:00Z', now), 'in 10 days');
  assert.equal(relativeDays('2026-12-01T12:00:00Z', now), 'today', 'right now is not expired');
  assert.equal(relativeDays('2026-12-02T01:00:00Z', now), 'tomorrow', 'an early-morning deadline tomorrow is tomorrow');
  assert.deepEqual(splitAddress('h_ab12@in.example.com'), { local: 'h_ab12', domain: 'in.example.com' });
  assert.deepEqual(splitAddress('nodomain'), { local: 'nodomain', domain: '' });
  assert.equal(safeHttpUrl('https://x.example/a?b=1'), 'https://x.example/a?b=1');
  assert.equal(safeHttpUrl('http://x.example'), 'http://x.example');
  assert.equal(safeHttpUrl('/apps/hh/slug/preview'), '/apps/hh/slug/preview');
  for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'JAVASCRIPT:alert(1)', 'vbscript:x', '', null, undefined]) assert.equal(safeHttpUrl(bad as string | null | undefined), null, String(bad));
  assert.equal(weekLabel('2026-11-23'), 'Week of Nov 23');
  assert.equal(weekLabel('not-a-date'), 'not-a-date');
});

const card = (over: Partial<HomeCard>): Pick<HomeCard, 'state' | 'payload_hash' | 'link'> => ({ state: 'R1_STAGED', payload_hash: null, link: null, ...over });

test('cardActions: each state shows exactly its buttons', () => {
  const link = { url: 'https://x.example', merchant_domain: 'x.example', affiliate_program: null, issued_at: '' };
  assert.deepEqual(cardActions(card({ state: 'R1_STAGED' })), ['start', 'decline']);
  assert.deepEqual(cardActions(card({ state: 'R2_AWAITING', payload_hash: 'h' })), ['approve', 'decline']);
  assert.deepEqual(cardActions(card({ state: 'R2_AWAITING', payload_hash: null })), [], 'no approval without the hash of the card');
  assert.deepEqual(cardActions(card({ state: 'R3_LINK_ISSUED', link })), ['open_link', 'confirm']);
  assert.deepEqual(cardActions(card({ state: 'R3_LINK_ISSUED', link: null })), ['confirm']);
  assert.deepEqual(cardActions(card({ state: 'INSUFFICIENT_CREDITS' })), ['topup', 'retry']);
  for (const state of ['COMPILED', 'R0_READ', 'GATED', 'R2_APPROVED', 'CONFIRMED', 'EXPIRED', 'DECLINED', 'FAILED_GATE', 'CANCELED'] as MissionState[]) assert.deepEqual(cardActions(card({ state })), [], state);
});

test('isWorking, missionCall, categoryOf, labels', () => {
  assert.deepEqual([...WORKING_STATES], ['COMPILED', 'R0_READ', 'GATED', 'R2_APPROVED']);
  for (const state of WORKING_STATES) assert.equal(isWorking({ state, payload_hash: null }), true, state);
  assert.equal(isWorking({ state: 'R2_AWAITING', payload_hash: null }), true, 'awaiting without a hash is still being staged');
  assert.equal(isWorking({ state: 'R2_AWAITING', payload_hash: 'h' }), false);
  for (const state of ['R1_STAGED', 'R3_LINK_ISSUED', 'INSUFFICIENT_CREDITS', 'CONFIRMED'] as MissionState[]) assert.equal(isWorking({ state, payload_hash: null }), false, state);
  const calls: Record<CardAction, string | null> = { start: 'start', approve: 'approve', decline: 'decline', confirm: 'confirm', retry: 'retry', open_link: null, topup: null };
  for (const [action, call] of Object.entries(calls)) assert.equal(missionCall(action as CardAction), call, action);
  assert.equal(categoryOf('expiring_credit'), 'Card perk');
  assert.equal(categoryOf('annual_fee_roi'), 'Card fee');
  assert.equal(categoryOf('return_deadline'), 'Return window');
  assert.equal(categoryOf('warranty_claim'), 'Warranty');
  assert.equal(categoryOf('price_drop_claim'), 'Price drop');
  assert.equal(categoryOf('something_new'), 'Savings');
  assert.equal(BUTTON_LABELS.decline, 'Not for me');
  assert.equal(BUTTON_LABELS.approve, 'Approve');
  assert.equal(workingLabel({ state: 'R2_APPROVED' }), 'Preparing your link…');
  assert.equal(workingLabel({ state: 'COMPILED' }), 'Getting this ready…');
});

test('polling: 3 s, doubling after errors up to 30 s; inbox and goal polling stop on their terminal states', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5, 9].map(pollDelay), [3000, 6000, 12_000, 24_000, 30_000, 30_000, 30_000]);
  assert.equal(pollDelay(-3), POLL_BASE_MS);
  assert.equal(POLL_BASE_MS, 3000);
  assert.equal(POLL_MAX_MS, 30_000);
  assert.equal(shouldPollInbox(null), true);
  assert.equal(shouldPollInbox({ forwarding_verified_at: null }), true);
  assert.equal(shouldPollInbox({ forwarding_verified_at: '2026-12-01T00:00:00Z' }), false);
  assert.deepEqual([...ACTIVE_GOAL_STATUSES], ['PLANNING', 'EXECUTING', 'VERIFYING']);
  assert.equal(shouldPollGoal(undefined), true);
  for (const s of ACTIVE_GOAL_STATUSES) assert.equal(shouldPollGoal(s), true, s);
  for (const s of ['AWAITING_APPROVAL', 'COMPLETED', 'DECLINED', 'FAILED', 'INSUFFICIENT_CREDITS']) assert.equal(shouldPollGoal(s), false, s);
});

const task = (seq_no: number, kind: GoalTask['kind'], status: GoalTask['status'], retries = 0): GoalTask => ({ seq_no, kind, status, retries, error_text: null });

test('goal wording: the current step, self-corrections, terminal states, failure reasons and labels', () => {
  const tasks = [task(0, 'decompose', 'PASSED'), task(1, 'context_gather', 'PASSED'), task(2, 'schema_gen', 'RUNNING'), task(3, 'code_gen', 'PENDING', 1)];
  assert.equal(currentTask(tasks)?.kind, 'schema_gen');
  assert.equal(currentTask([task(0, 'decompose', 'PASSED'), task(1, 'code_gen', 'PENDING')])?.kind, 'code_gen');
  assert.equal(currentTask([task(0, 'decompose', 'PASSED')]), null);
  assert.equal(selfCorrections(tasks), 1);
  assert.equal(selfCorrections([task(0, 'decompose', 'PASSED')]), 0);
  for (const s of ['COMPLETED', 'DECLINED', 'FAILED'] as GoalStatus[]) assert.equal(isTerminalGoal(s), true, s);
  for (const s of ['PLANNING', 'EXECUTING', 'VERIFYING', 'AWAITING_APPROVAL', 'INSUFFICIENT_CREDITS'] as GoalStatus[]) assert.equal(isTerminalGoal(s), false, s);
  assert.equal(Object.keys(TASK_LABELS).length, 7);
  assert.equal(Object.keys(STATUS_LABELS).length, 8);
  const codes = ['REPAIR_EXHAUSTED', 'G8_COST', 'TOKEN_CLIFF', 'PROMPT_QUARANTINED', 'G7_TAX_LANGUAGE', 'REGATE_FAILED', null, 'SYSTEM_ERROR'];
  assert.equal(new Set(codes.map(failureText)).size, codes.length - 1, 'each known reason has its own words; unknown ones share one');
  assert.equal(failureText(null), failureText('SYSTEM_ERROR'));
  assert.equal(QUICK_STARTS.length, 2);
});

test('statementFileProblem: CSV or text only, never a PDF, never empty, at most 25 MB', () => {
  assert.equal(statementFileProblem('export.csv', 100), null);
  assert.equal(statementFileProblem('Statement.TXT', 100), null);
  assert.match(statementFileProblem('a.csv', 0)!, /empty/);
  assert.match(statementFileProblem('a.csv', 25 * 1024 * 1024 + 1)!, /25 MB/);
  assert.equal(statementFileProblem('a.csv', 25 * 1024 * 1024), null);
  assert.match(statementFileProblem('a.txt', 10, '%PDF-1.7')!, /PDF/);
  assert.match(statementFileProblem('a.pdf', 10)!, /\.csv/);
  assert.match(statementFileProblem('a.xlsx', 10)!, /\.csv/);
});

test('urlBase64ToUint8Array decodes a base64url VAPID key (no padding, - and _)', () => {
  assert.deepEqual([...urlBase64ToUint8Array('AQID')], [1, 2, 3]);
  assert.deepEqual([...urlBase64ToUint8Array('-_8')], [251, 255]);
  assert.deepEqual([...urlBase64ToUint8Array('AQI')], [1, 2]);
  assert.equal(urlBase64ToUint8Array('').length, 0);
  const key = 'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';
  const bytes = urlBase64ToUint8Array(key);
  assert.equal(bytes.length, 65);
  assert.equal(bytes[0], 4, 'an uncompressed P-256 point');
});

test('routes: five client pages plus welcome; only /welcome is public; a trailing slash is tolerated', () => {
  assert.deepEqual([...ROUTES], ['/welcome', '/onboarding', '/', '/goals', '/receipt', '/settings']);
  assert.deepEqual([...PUBLIC_ROUTES], ['/welcome']);
  for (const r of ROUTES) assert.equal(parseRoute(r), r);
  assert.equal(parseRoute('/goals/'), '/goals');
  assert.equal(parseRoute('/'), '/');
  for (const bad of ['/api/home', '/apps/x/y', '/nope', '/goals/abc', '/Goals']) assert.equal(parseRoute(bad), null, bad);
});

test('remote helpers', () => {
  assert.deepEqual(loading(), { status: 'loading' });
  assert.deepEqual(ready(5), { status: 'ready', data: 5 });
  assert.deepEqual(failed(new Error('boom')), { status: 'error', message: 'boom' });
  assert.equal(failed(new Error('')).status, 'error');
  assert.match((failed('x') as { message: string }).message, /Something went wrong/);
  assert.match((failed(new Error('')) as { message: string }).message, /Something went wrong/);
});

/** A clock the test owns: timers fire only when it says so. */
function fakeTimers() {
  const pending = new Map<number, { fn: () => void; ms: number }>();
  let next = 1;
  const delays: number[] = [];
  const timers: Timers = {
    setTimeout: (fn, ms) => {
      const id = next++;
      pending.set(id, { fn, ms });
      delays.push(ms);
      return id;
    },
    clearTimeout: (h) => void pending.delete(h as number),
  };
  const fire = async (): Promise<void> => {
    const [id, t] = [...pending.entries()][0]!;
    pending.delete(id);
    t.fn();
    await new Promise((r) => setImmediate(r));
  };
  return { timers, pending, delays, fire };
}

test('startPolling: 3 s between ticks, doubling after a failure up to 30 s, back to 3 s after a success, and a stop clears the timer for good', async () => {
  const clock = fakeTimers();
  let outcome: 'ok' | 'fail' = 'fail';
  let ticks = 0;
  const stop = startPolling(async () => {
    ticks += 1;
    if (outcome === 'fail') throw new Error('down');
  }, clock.timers);
  assert.deepEqual(clock.delays, [3000], 'the first tick is scheduled, not run at once');
  assert.equal(ticks, 0);
  for (let i = 0; i < 5; i++) await clock.fire();
  assert.deepEqual(clock.delays, [3000, 6000, 12_000, 24_000, 30_000, 30_000], 'failures back off to a 30 s ceiling');
  outcome = 'ok';
  await clock.fire();
  assert.equal(clock.delays.at(-1), 3000, 'a success resets the wait');
  await clock.fire();
  assert.equal(clock.delays.at(-1), 3000);
  assert.equal(ticks, 7);
  stop();
  assert.equal(clock.pending.size, 0, 'stopping clears the pending timer');
  assert.equal(ticks, 7);
});

test('startPolling: stopping while a tick is in flight schedules nothing afterwards', async () => {
  const clock = fakeTimers();
  let release = (): void => undefined;
  const stop = startPolling(() => new Promise<void>((resolve) => (release = resolve)), clock.timers);
  const firing = clock.fire();
  stop();
  release();
  await firing;
  await new Promise((r) => setImmediate(r));
  assert.equal(clock.pending.size, 0);
  assert.equal(clock.delays.length, 1);
});
