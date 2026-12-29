// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The channel a controller uses to ask a worker what an AI seat should do.
 *
 * This looks like more machinery than "post a message and wait", and every
 * piece of it is a bug that was shipped once:
 *
 * - One long-lived listener, with replies matched through a map. A listener
 *   added and removed per request loses a reply that arrives in between, and
 *   a lost reply leaves a seat "thinking" for ever.
 * - A thinking beat held separately from the reply, so a fast answer still
 *   looks like thought, and a slow one does not add to the wait.
 * - A watchdog, because a worker cannot be interrupted: if one wedges, the
 *   table must still move. On firing it plays a cheap fallback and starts a
 *   fresh worker.
 * - Cleanup that cancels the pending beat rather than leaving it to be
 *   discarded later, so a re-render cannot replay an old decision.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

/** How long a worker may take before the table stops waiting on it, unless the asker says otherwise. */
const WORKER_GRACE = 4000;

export interface AskOptions<Req, Action> {
  /** Build the request. The id is supplied and must be sent back unchanged. */
  request(id: number): Req;
  /** Milliseconds the seat should appear to think for, at least. */
  delay: number;
  /** How long to wait for the worker before `fallback` answers. */
  grace?: number;
  /** What to play if the worker never answers. Should be cheap and always legal. */
  fallback(id: number): Action;
  /**
   * Called with the decision once the thinking beat has passed. `fellBack`
   * says it is the fallback's, not the worker's: the records say which
   * algorithm chose every AI move (plan 17).
   */
  onSettle(action: Action, fellBack: boolean): void;
  /** Called as the request goes out. */
  onStart?(): void;
}

/**
 * Returns `ask`, for use inside an effect: it posts a request and returns the
 * effect's cleanup, so the request's lifetime is the effect's lifetime.
 */
export function useAiWorker<
  Req extends { id: number },
  Res extends { id: number; action: Action },
  Action,
>(makeWorker: () => Worker): (opts: AskOptions<Req, Action>) => () => void {
  const [worker, setWorker] = useState(makeWorker);
  const makeRef = useRef(makeWorker);
  makeRef.current = makeWorker;
  useEffect(() => () => worker.terminate(), [worker]);

  const waiting = useRef(new Map<number, (action: Action) => void>());
  const nextId = useRef(0);
  const live = useRef(0);

  useEffect(() => {
    const pending = waiting.current;
    const onMessage = (e: MessageEvent<Res>) => {
      const settle = pending.get(e.data.id);
      if (!settle) return;
      pending.delete(e.data.id);
      settle(e.data.action);
    };
    worker.addEventListener('message', onMessage);
    return () => worker.removeEventListener('message', onMessage);
  }, [worker]);

  // Memoised on the worker, so an effect that depends on `ask` re-runs only
  // when the worker is actually replaced, not on every render.
  return useCallback(
    (opts: AskOptions<Req, Action>) => {
      const id = ++nextId.current;
      live.current = id;
      const started = performance.now();
      const pending = waiting.current;
      opts.onStart?.();

      let beat = 0;
      let settled = false;
      const settle = (action: Action, fellBack = false) => {
        if (settled) return;
        settled = true;
        const rest = Math.max(0, opts.delay - (performance.now() - started));
        beat = window.setTimeout(() => {
          // A newer request has superseded this one: its answer is stale.
          if (live.current !== id) return;
          opts.onSettle(action, fellBack);
        }, rest);
      };
      pending.set(id, settle);

      const watchdog = window.setTimeout(() => {
        if (settled) return;
        pending.delete(id);
        settle(opts.fallback(id), true);
        worker.terminate();
        setWorker(makeRef.current);
      }, opts.grace ?? WORKER_GRACE);

      // The beat is the time the AI may think (src/ai/onBeat.ts): it is shown thinking for that long anyway.
      worker.postMessage({ ...opts.request(id), budgetMs: opts.delay });

      return () => {
        pending.delete(id);
        window.clearTimeout(watchdog);
        if (beat) window.clearTimeout(beat);
      };
    },
    [worker],
  );
}
