// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The shape every game's AI worker has, in one place (docs/plans/03-worker-
 * factory.md). Whatever happens, reply: a seat that never moves freezes the
 * table, and a worker has no other way to report. Try the real agent for
 * this difficulty, then the easy one, then something certainly legal.
 */
import { mulberry32 } from '../engine/rng';
import type { KnobValues } from '../ai/engine/knobs';

export interface WorkerRequest<View, Difficulty> {
  id: number;
  view: View;
  difficulty: Difficulty;
  seed: number;
  /** The beat this decision is asked in, the time it may think (src/ai/onBeat.ts). Set by useAiWorker. */
  budgetMs?: number;
  /** With difficulty `tuned`: the knob sheet's knobs (src/ui/tuned.ts). */
  knobs?: KnobValues;
}

export interface WorkerResponse<Action> {
  id: number;
  action: Action;
}

export interface GameWorkerConfig<View extends { phase: string }, Difficulty, Action> {
  /** Named in the console if every fallback below is also needed. */
  label: string;
  /** The real agent for this difficulty. Takes the method name as a
   *  function rather than assuming one, since German Whist's agent answers
   *  to `chooseCard` and the other three's to `act`. */
  act(view: View, difficulty: Difficulty, rng: () => number, budgetMs: number | null, knobs: KnobValues | null): Action | Promise<Action>;
  /** The easy agent, tried if the real one throws. */
  fallback(view: View, rng: () => number): Action;
  /** Certainly legal for the view's current phase, tried if that throws too. */
  safe(view: View): Action;
}

async function decide<View extends { phase: string }, Difficulty, Action>(config: GameWorkerConfig<View, Difficulty, Action>, view: View, difficulty: Difficulty, seed: number, budgetMs: number | null, knobs: KnobValues | null): Promise<Action> {
  try {
    return await config.act(view, difficulty, mulberry32(seed), budgetMs, knobs);
  } catch (err) {
    console.error(`${config.label} agent failed`, { difficulty, phase: view.phase, error: String(err) });
    try {
      return config.fallback(view, mulberry32(seed));
    } catch {
      return config.safe(view);
    }
  }
}

/** Wires a worker's `onmessage` to `config`'s three-deep fallback chain. Call
 *  this once, at the top level of the game's own `<game>Worker.ts` entry. */
export function runGameWorker<View extends { phase: string }, Difficulty, Action>(config: GameWorkerConfig<View, Difficulty, Action>): void {
  self.onmessage = async (e: MessageEvent<WorkerRequest<View, Difficulty>>) => {
    const { id, view, difficulty, seed, budgetMs, knobs } = e.data;
    self.postMessage({ id, action: await decide(config, view, difficulty, seed, budgetMs ?? null, knobs ?? null) } satisfies WorkerResponse<Action>);
  };
}
