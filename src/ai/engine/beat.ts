// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A game's engine player on the beat: given the beat it is asked in as its time to think. A seat is shown thinking for
 * the beat anyway (useAiWorker.ts holds a fast answer until it has passed), so the beat is time the search can spend,
 * and the table never waits longer than it would have. A null budget is no clock: the preset as the league plays it.
 */
import type { KnobFile, KnobValues } from './knobs';

/** What a decision may spend of its beat: the rest is the reply's trip back to the table, and a phone's hiccups. */
export const BEAT_SHARE = 0.8;

/** Players by budget: a beat is one of a handful of values, and a player is built once for each. */
function byBudget<A>(make: (thinkMs: number | null) => A): (budgetMs: number | null) => A {
  const made = new Map<number | null, A>();
  return (budgetMs) => {
    const thinkMs = budgetMs === null ? null : Math.max(1, Math.floor(budgetMs * BEAT_SHARE));
    let a = made.get(thinkMs);
    if (!a) made.set(thinkMs, (a = make(thinkMs)));
    return a;
  };
}

type Level = 'easy' | 'medium' | 'hard';

/** One game's three levels, each built once for each beat. */
function levels<A>(make: (level: Level, thinkMs: number | null) => A): (level: Level, budgetMs: number | null) => A {
  const by: Record<Level, (budgetMs: number | null) => A> = {
    easy: byBudget((thinkMs) => make('easy', thinkMs)),
    medium: byBudget((thinkMs) => make('medium', thinkMs)),
    hard: byBudget((thinkMs) => make('hard', thinkMs)),
  };
  return (level, budgetMs) => by[level](budgetMs);
}

/** A clock for turned knobs: the beat's share, or the knobs' own thinking time if that is shorter. */
const tunedClock = (k: KnobValues, budgetMs: number | null): number | null => {
  const beat = budgetMs === null ? null : Math.max(1, Math.floor(budgetMs * BEAT_SHARE));
  const own = typeof k.thinkMs === 'number' ? k.thinkMs : null;
  return beat === null ? own : own === null ? beat : Math.min(beat, own);
};

/** One game's players, on the beat: the app's three levels, and Hard on the knob sheet's knobs. */
export interface OnBeat<A> {
  /** The app's Easy, Medium or Hard: the engine player at the level's preset (the game's knobs.ts). */
  level(level: Level, budgetMs: number | null): A;
  /**
   * The engine player on the knob sheet's knobs (src/ui/tuned.ts). The knobs were checked against the game's knob
   * file before they were sent; built afresh each decision, which costs nothing next to the search.
   */
  tuned(knobs: KnobValues, budgetMs: number | null): A;
}

/** A game's knob file and its player, put on the beat: what its worker asks (src/ui/workerFactory.ts). */
export function onBeat<K extends KnobValues, A>(file: KnobFile<K>, player: (name: string, knobs: K & { thinkMs: number | null }) => A): OnBeat<A> {
  return {
    level: levels((level, thinkMs) => player(level, { ...file.presets[level]!, thinkMs })),
    tuned: (k, budgetMs) => player('tuned', { ...(k as unknown as K), thinkMs: tunedClock(k, budgetMs) }),
  };
}
