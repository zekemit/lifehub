/** web/src/lib/poll.ts — when to poll and how fast. Pure, so the stop and back-off rules are tested without a timer. */

export const POLL_BASE_MS = 3_000;
export const POLL_MAX_MS = 30_000;

/** 3 s while things work; after errors the wait doubles, up to 30 s. A success resets `failures` to 0. */
export const pollDelay = (failures: number): number => Math.min(POLL_MAX_MS, POLL_BASE_MS * 2 ** Math.max(0, failures));

/** Forwarding stops being polled once Gmail's confirmation has been seen and the member verified it. */
export const shouldPollInbox = (setup: { forwarding_verified_at: string | null } | null): boolean => setup === null || setup.forwarding_verified_at === null;

export const ACTIVE_GOAL_STATUSES = ['PLANNING', 'EXECUTING', 'VERIFYING'] as const;
/** A goal keeps being polled only while the Workflow is working on it. Waiting for the member, or finished, stops it. */
export const shouldPollGoal = (status: string | undefined): boolean => status === undefined || (ACTIVE_GOAL_STATUSES as readonly string[]).includes(status);

export interface Timers {
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
}

const realTimers: Timers = { setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms), clearTimeout: (h) => globalThis.clearTimeout(h as never) };

/**
 * Calls `tick` every 3 s; a tick that throws backs the wait off (doubling, up to 30 s) and a tick that returns resets it. The returned function
 * stops it for good: the pending timer is cleared, and a tick that is already running does not schedule another.
 */
export function startPolling(tick: () => Promise<void>, timers: Timers = realTimers): () => void {
  let stopped = false;
  let failures = 0;
  let handle: unknown;
  const schedule = (): void => {
    handle = timers.setTimeout(async () => {
      try {
        await tick();
        failures = 0;
      } catch {
        failures += 1;
      }
      if (!stopped) schedule();
    }, pollDelay(failures));
  };
  schedule();
  return () => {
    stopped = true;
    timers.clearTimeout(handle);
  };
}
