/**
 * web/src/lib/flows.ts — what the screens do when a member taps, as plain async functions over the API client. The React components only call these and
 * show the result, so each rule (when the calendar sync is skipped, what a 402 means, which settings a toggle sends) is tested without a browser.
 */

import { ApiError, type Api, type AutoRecharge, type HomeCard, type MissionState, type Pack } from './api';
import { creditsLabel } from './format';
import { isWorking, missionCall, type CardAction } from './missionUi';
import { shouldPollGoal, shouldPollInbox } from './poll';
import { statementFileProblem } from './pushKey';

// ─── onboarding ─────────────────────────────────────────────────────────────

/** Saves the cards (which also starts the first sweep). A connected calendar is synced too; without one the 409 is expected and is not an error. */
export async function saveCardsFlow(api: Pick<Api, 'saveCards' | 'calendarSync'>, products: string[], calendarConnected: boolean): Promise<void> {
  await api.saveCards(products);
  if (!calendarConnected) return;
  await api.calendarSync().catch((err: unknown) => {
    if (!(err instanceof ApiError && err.status === 409)) throw err;
  });
}

export type UploadOutcome = { ok: true; status: 'accepted' | 'duplicate' } | { ok: false; message: string };

/** `head` is the file's first bytes as text (to catch a PDF renamed to .txt before it is sent). */
export async function uploadFlow(api: Pick<Api, 'uploadStatement'>, file: { name: string; size: number; head: string; body: Blob }): Promise<UploadOutcome> {
  const problem = statementFileProblem(file.name, file.size, file.head);
  if (problem !== null) return { ok: false, message: problem };
  try {
    const res = await api.uploadStatement(file.body, file.name);
    return { ok: true, status: res.status };
  } catch (err) {
    return { ok: false, message: err instanceof ApiError ? err.message : 'The upload failed. Try again.' };
  }
}

/** The inbox step polls only while it is the open step and forwarding is not yet verified. */
export const inboxPollingEnabled = (openStep: number, setup: { forwarding_verified_at: string | null } | null): boolean => openStep === 2 && shouldPollInbox(setup);

// ─── Home ───────────────────────────────────────────────────────────────────

export type ActionOutcome =
  | { kind: 'noop' }
  | { kind: 'done' }
  | { kind: 'topup'; reason: string }
  | { kind: 'short'; reason: string }
  | { kind: 'changed' }
  | { kind: 'error'; message: string };

/** What a tap on a card button does. Top up opens the modal; a 402 from the Worker opens it too; a changed card is refreshed, never approved blind. */
export async function cardActionFlow(api: Pick<Api, 'mission'>, card: Pick<HomeCard, 'run_id' | 'title' | 'credit_cost' | 'payload_hash'>, action: CardAction): Promise<ActionOutcome> {
  if (action === 'topup') return { kind: 'topup', reason: `"${card.title}" needs ${creditsLabel(card.credit_cost)}.` };
  const call = missionCall(action);
  if (call === null) return { kind: 'noop' };
  if (call === 'approve' && card.payload_hash === null) return { kind: 'noop' };
  try {
    await api.mission(card.run_id, call, call === 'approve' && card.payload_hash !== null ? { payload_hash: card.payload_hash } : undefined);
    return { kind: 'done' };
  } catch (err) {
    const short = err instanceof ApiError ? err.insufficientCredits : null;
    if (short !== null) return { kind: 'short', reason: `This needs ${creditsLabel(short.needed)} and you have ${creditsLabel(short.balance)}.` };
    if (err instanceof ApiError && err.status === 409 && err.code === 'payload_changed') return { kind: 'changed' };
    return { kind: 'error', message: err instanceof ApiError ? err.message : 'That did not go through. Try again.' };
  }
}

/**
 * A tap is answered with 202 before the Workflow has moved the run on, so the very next read of Home can still show the state the member acted on.
 * Each accepted tap is remembered as {state it was in, when}; Home keeps polling while the card is still in that state, for at most a minute.
 */
export type Pending = Record<string, { state: MissionState; at: number }>;
export const PENDING_ACTION_TTL_MS = 60_000;

/** Drops a pending tap once its card has changed state or left Home, or after the time limit. */
export function prunePending(pending: Pending, cards: ReadonlyArray<Pick<HomeCard, 'run_id' | 'state'>>, now: number): Pending {
  const out: Pending = {};
  for (const [run_id, p] of Object.entries(pending)) {
    const card = cards.find((c) => c.run_id === run_id);
    if (card !== undefined && card.state === p.state && now - p.at < PENDING_ACTION_TTL_MS) out[run_id] = p;
  }
  return out;
}

/** Home polls while a card is being worked on, or while a tap the member made has not shown up in the card's state yet. */
export const homePollingEnabled = (cards: ReadonlyArray<Pick<HomeCard, 'run_id' | 'state' | 'payload_hash'>>, pending: Pending, now: number): boolean =>
  cards.some(isWorking) || Object.keys(prunePending(pending, cards, now)).length > 0;

// ─── credits ────────────────────────────────────────────────────────────────

/** Sends the member to Stripe's page for a pack. `go` is `window.location.assign` in the browser. */
export async function startCheckout(api: Pick<Api, 'checkout'>, sku: Pack['sku'], go: (url: string) => void): Promise<void> {
  const session = await api.checkout(sku);
  go(session.checkout_url);
}

/** The monthly limits offered for a pack: never below the pack's own price (the Worker refuses a cap smaller than one top-up). */
export const CAP_CHOICES_CENTS = [2000, 5000, 10000, 20000] as const;
export const capChoicesFor = (packPriceCents: number | undefined): number[] => CAP_CHOICES_CENTS.filter((c) => packPriceCents === undefined || c >= packPriceCents);
export const chooseCap = (choices: readonly number[], cap: number): number => (choices.includes(cap) ? cap : (choices[0] ?? cap));

/** The toggle flips the current state; the pack and the limit are whatever is chosen on screen. */
export const nextAutoRecharge = (auto: Pick<AutoRecharge, 'enabled'> | null, pack_sku: Pack['sku'], monthly_cap_cents: number): { enabled: boolean; pack_sku: Pack['sku']; monthly_cap_cents: number } => ({
  enabled: auto?.enabled !== true,
  pack_sku,
  monthly_cap_cents,
});

// ─── goals ──────────────────────────────────────────────────────────────────

/** How long the composer waits after typing stops before asking the Worker for the cost. */
export const PREVIEW_DEBOUNCE_MS = 400;

/** A goal is polled while the Workflow works on it, and for a moment after the member's decision so the new state shows. */
export const goalPollingEnabled = (status: string | undefined, deciding: boolean): boolean => shouldPollGoal(status) || deciding;
