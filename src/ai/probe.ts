// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a search thought of its options, for the Vault's sampled games
 * (docs/lab-dashboard.md, the Vault): when the league switches the probe on
 * for one decision, the search that makes it reports each card's value,
 * and the league stores that beside the move. Off, a report costs one
 * comparison, and nothing a search does depends on it: play is unchanged,
 * fingerprints and all.
 */
import type { Card } from '../engine/cards';

export interface Evaluation {
  /** Which search reported: `count` (expected chance by the count), `pimc` (share of imagined deals won), `ismcts` (root visits, and mean reward). */
  by: 'count' | 'pimc' | 'ismcts';
  values: { card: Card; value: number; n?: number }[];
}

let on = false;
let last: Evaluation | null = null;

/** Called by a search with its root values; kept only while the probe is on (the last report wins). */
export function report(by: Evaluation['by'], values: () => Evaluation['values']): void {
  if (on) last = { by, values: values() };
}

/** Runs `f` with the probe on, and returns its result with what the searches reported. */
export function probed<T>(f: () => T): { result: T; evaluation: Evaluation | null } {
  on = true;
  last = null;
  try {
    return { result: f(), evaluation: last };
  } finally {
    on = false;
    last = null;
  }
}

/**
 * The guts of a decision, for the Lab's game books (scripts/lab/gamebook.mts): while tracing is on, a search hands
 * over everything it weighed (its imagined deals and each card's value in each, its trees, its replies), each
 * under a kind of its own. Off, a trace costs one comparison and builds nothing; nothing a search does depends
 * on it, and the fingerprints hold play to that.
 */
let traces: { kind: string; data: unknown }[] | null = null;

/** Whether a trace is being taken (a search keeps its per-deal detail only then). */
export const tracing = () => traces !== null;

/** Called by a search with what it weighed; kept only while tracing. */
export function trace(kind: string, data: () => unknown): void {
  if (traces) traces.push({ kind, data: data() });
}

/** Runs `f` with tracing on, and returns its result with every trace taken, in order. */
export function traced<T>(f: () => T): { result: T; traces: { kind: string; data: unknown }[] } {
  const outer = traces;
  traces = [];
  try {
    const result = f();
    return { result, traces };
  } finally {
    traces = outer;
  }
}
