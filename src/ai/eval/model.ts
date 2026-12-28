// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The card count (docs/notebook.md, entries 70–72): log-odds that `me` wins,
 * a weighted sum of `features` (mine minus theirs). Fitted by logistic
 * regression on 20,000 endgames reached by fast, varied players, from both
 * seats, against the solver's verdict; frozen here so the agents that use
 * it are reproducible. It predicts the solver's winner ~91% of the time at
 * the end of building, and ~87% one to six tricks before it.
 */
import type { PlayerId } from '../../engine/germanWhist';
import { richFeatures, RICH_KEYS, type Table } from './static';
import { fastCountLogOdds } from './fast';
import { BLIND2_SETS, COUNT2_SETS } from './weights107';

export type Weights = Readonly<Record<string, number>>;

/** Version 1: fitted on fast players' endgames (Entry 72's model, refitted on 20,000 more). */
export const COUNT_WEIGHTS: Weights = {
  lead: 0.1753,
  longest: -0.0111,
  side0: 0.1381,
  side1: -0.2625,
  side2: -0.5306,
  side3: -0.7843,
  side4: -0.9481,
  trump0: 0.7535,
  trump1: 0.3971,
  trump2: 0.1455,
  trump3: 0.0666,
  trump4: -0.0901,
  trumps: 0.6792,
  voids: 0.736,
};

const RICH = new WeakMap<Weights, boolean>();
/** Whether `weights` price any of the rich features (then the count computes them). */
function rich(weights: Weights): boolean {
  let r = RICH.get(weights);
  if (r === undefined) RICH.set(weights, (r = RICH_KEYS.some((k) => k in weights)));
  return r;
}

/**
 * The rich count (Entry 78): `richFeatures`, fitted like Entry 75's refit on
 * count's own positions plus fast players' endgames. Barely better
 * calibrated than version 1 (the gap against Hard v2 stays ~12 points).
 */
export const COUNT_RICH_WEIGHTS: Weights = {
  draws: 0.5178,
  lead: 0.3303,
  longest: -0.0099,
  ruffVoids: 0.3059,
  side0: 0.2359,
  side1: -0.1249,
  side2: -0.3682,
  side3: -0.5407,
  side4: -0.6995,
  topTrumps: 0.2768,
  trump0: 0.4093,
  trump1: 0.3326,
  trump2: 0.1397,
  trump3: -0.0148,
  trump4: -0.0936,
  trumps: 0.3855,
  trumps4: 0.4711,
  trumps6: -0.0276,
  voids: 0.3719,
};

/** Weights that change with the trick (notebook 107): one set per number of building tricks left, 0 to 13. */
const BY_TRICK = new WeakMap<object, readonly Weights[]>();

/** One weights value standing for a set per trick; every evaluation picks the set for its position's tricks left. */
export function byTrick(sets: readonly Weights[]): Weights {
  const w = Object.freeze({ byTrick: sets.length });
  BY_TRICK.set(w, sets);
  return w;
}

/** The weights to use with `left` building tricks still to play: the set for it, or `w` itself if it is one set. */
export function weightsAt(w: Weights, left: number): Weights {
  const sets = BY_TRICK.get(w);
  return sets ? sets[Math.max(0, Math.min(sets.length - 1, Math.round(left)))]! : w;
}

/** Log-odds that `me` wins from `t`, by the card count. */
export function countLogOdds(t: Table, me: PlayerId, weights: Weights = COUNT_WEIGHTS): number {
  weights = weightsAt(weights, (t.others?.length ?? 0) / 2);
  // The plain count runs on bitmasks (fast.ts); the rich features keep the readable path.
  if (!rich(weights)) return fastCountLogOdds(t, me, weights);
  const f = richFeatures(t, me);
  let x = 0;
  for (const k in weights) x += weights[k]! * (f[k] ?? 0);
  return x;
}

/** The chance that `me` wins from `t`, by the card count. */
export const countChance = (t: Table, me: PlayerId, weights: Weights = COUNT_WEIGHTS): number => 1 / (1 + Math.exp(-countLogOdds(t, me, weights)));

/** count@2 and blindcount@2: the count and BlindCount refitted by trick (notebook 107; weights107.ts). */
export const COUNT2_WEIGHTS: Weights = byTrick(COUNT2_SETS);
export const BLIND2_WEIGHTS: Weights = byTrick(BLIND2_SETS);
