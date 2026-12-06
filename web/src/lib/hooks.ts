/** web/src/lib/hooks.ts — data loading and polling hooks. Every timer is cleared on unmount and when polling is switched off. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { failed, loading, ready, type Remote } from './remote';
import { startPolling } from './poll';

/** Loads once on mount (and again on reload()). A reload keeps the old data on screen until the new data arrives (no flash of a spinner). */
export function useRemote<T>(load: () => Promise<T>): { state: Remote<T>; reload: () => void; set: (data: T) => void } {
  const [state, setState] = useState<Remote<T>>(loading<T>());
  const loadRef = useRef(load);
  loadRef.current = load;
  const alive = useRef(true);
  const run = useCallback(() => {
    loadRef.current().then(
      (data) => alive.current && setState(ready(data)),
      (err: unknown) => alive.current && setState((prev) => (prev.status === 'ready' ? prev : failed<T>(err))),
    );
  }, []);
  useEffect(() => {
    alive.current = true;
    run();
    return () => {
      alive.current = false;
    };
  }, [run]);
  const reload = useCallback(() => {
    setState((prev) => (prev.status === 'error' ? loading<T>() : prev));
    run();
  }, [run]);
  return { state, reload, set: (data) => setState(ready(data)) };
}

/** Runs `tick` on the polling schedule (src/lib/poll.ts) while `enabled`; stops when `enabled` turns false or the component unmounts. */
export function usePoll(tick: () => Promise<void>, enabled: boolean): void {
  const tickRef = useRef(tick);
  tickRef.current = tick;
  useEffect(() => (enabled ? startPolling(() => tickRef.current()) : undefined), [enabled]);
}
