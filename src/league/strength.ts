// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How strong the app's AIs are, and its players, on one scale a game (docs/lab-dashboard.md, Strength).
 *
 * **The scale** is ordinary Elo (400 a factor of ten) on the league's duplicate matches, and in every game the Medium
 * it was released with is 1000 for good, so a retuned level moves and the scale does not.
 *
 * - **AIs** are placed by the matches they have played each other, every matchup weighted by how sure it is (`fit`).
 * - **People** are placed by the hands they have finished: each is dealt again with AIs of known strength in their
 *   seat, and how many points a hand better or worse they did is turned into Elo by what a point is worth between
 *   the AIs (`worth`). Whole matches would say it straight, but people seldom finish one.
 *
 * Pure: scripts/lab/strength.mts plays the games and reads the records.
 */
import type { AppLevel, GameKey } from '../rooms/protocol';
import { eloOf } from './stats';

export const ANCHOR_ELO = 1000;

/** The agents a game's three levels are from a commit on. */
export interface LevelSet {
  /** The commit that brought them, on main; null for those a game began with. */
  readonly since: string | null;
  readonly easy: string;
  readonly medium: string;
  readonly hard: string;
}

export interface GameStrength {
  /** The Medium the game was released with (or first built with): 1000. Never changes. */
  readonly anchor: string;
  /** Oldest first. **A level retuned is a new line here**, with its new agent in the league. */
  readonly levels: readonly LevelSet[];
  /** Other people's engines, in the league as agents of their own (external.ts, or a port): a line each. */
  readonly outside?: readonly { readonly id: string; readonly label: string }[];
}

const FIRST = (easy: string, medium: string, hard: string): GameStrength => ({ anchor: medium, levels: [{ since: null, easy, medium, hard }] });

export const STRENGTH: Record<GameKey, GameStrength> = {
  'german-whist': FIRST('easy@2', 'medium@2', 'engine@1'),
  hearts: {
    anchor: 'medium@2',
    levels: [
      { since: null, easy: 'easy@2', medium: 'medium@2', hard: 'hsearch@3' },
      { since: 'f6eef61', easy: 'easy@3', medium: 'medium@3', hard: 'hard@2' },
      { since: '2aaefa9', easy: 'easy@4', medium: 'medium@4', hard: 'hard@2' },
    ],
  },
  euchre: { ...FIRST('easy@2', 'medium@2', 'engine@1'), outside: [{ id: 'elnet+match@1', label: 'euchre-lab' }] },
  'ninety-nine': FIRST('easy@2', 'medium@2', 'engine@1'),
  'oh-sht': FIRST('easy@1', 'medium@1', 'hard@1'),
  schnapsen: FIRST('easy@2', 'medium@2', 'engine@1'),
  'oceans-eleven': {
    anchor: 'medium@1',
    levels: [
      { since: null, easy: 'easy@1', medium: 'medium@1', hard: 'hard@1' },
      { since: '6034ccf', easy: 'easy@2', medium: 'medium@2', hard: 'hard@2' },
    ],
  },
  'knockout-whist': FIRST('easy@1', 'medium@1', 'hard@1'),
  spades: FIRST('easy@1', 'medium@1', 'hard@1'),
};

export const LEVELS_SHOWN: readonly AppLevel[] = ['hard', 'medium', 'easy'];

/** One matchup's result: `a` over `b` in Elo, with its standard error. */
export interface Meeting {
  readonly a: string;
  readonly b: string;
  readonly elo: number;
  readonly se: number;
  /** Duplicate deals behind it. */
  readonly pairs: number;
  /** The day it was played. */
  readonly on: string;
}

const PER_LOGIT = 400 / Math.LN10;

/**
 * A matchup from its pairs' scores for `a` (each 0 to 1). Half a pair each way, and never surer than an even spread
 * would be at that size, keep a sweep or a short run honest.
 */
export function meetingOf(a: string, b: string, scores: readonly number[], on: string): Meeting {
  const n = scores.length;
  const p = (scores.reduce((x, y) => x + y, 0) + 0.5) / (n + 1);
  const spread = [...scores, 0, 1].reduce((v, x) => v + (x - p) ** 2, 0) / (n + 1);
  const se = Math.sqrt(spread / (n + 1));
  return { a, b, elo: eloOf(p), se: (PER_LOGIT * se) / (p * (1 - p)), pairs: n, on };
}

/** Solves `m x = v` for a small symmetric positive matrix, for several right-hand sides at once: here, its inverse. */
function inverse(m: readonly (readonly number[])[]): number[][] {
  const n = m.length;
  const w = m.map((row, i) => [...row, ...row.map((_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) {
    let top = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(w[r]![i]!) > Math.abs(w[top]![i]!)) top = r;
    [w[i], w[top]] = [w[top]!, w[i]!];
    const d = w[i]![i]!;
    if (Math.abs(d) < 1e-12) throw new Error('a player has met nobody who leads back to the anchor');
    w[i] = w[i]!.map((x) => x / d);
    for (let r = 0; r < n; r++) if (r !== i) w[r] = w[r]!.map((x, j) => x - w[r]![i]! * w[i]![j]!);
  }
  return w.map((row) => row.slice(n));
}

export interface Placed {
  readonly elo: number;
  readonly se: number;
}

/** Everyone's Elo from every matchup, by weighted least squares, the anchor at 1000. `cov` is their covariance, in `ids`' order. */
export function fit(meetings: readonly Meeting[], anchor: string): { ids: string[]; placed: Record<string, Placed>; cov: number[][] } {
  // Only those with a chain of matches to the anchor can be placed.
  const reached = new Set([anchor]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const { a, b } of meetings) {
      if (reached.has(a) === reached.has(b)) continue;
      reached.add(a).add(b);
      grew = true;
    }
  }
  const ids = [...reached].filter((id) => id !== anchor).sort();
  const info = ids.map(() => ids.map(() => 0));
  const v = ids.map(() => 0);
  for (const m of meetings) {
    if (!reached.has(m.a)) continue;
    const [i, j] = [ids.indexOf(m.a), ids.indexOf(m.b)];
    const w = 1 / m.se ** 2;
    // The anchor has no row of its own: it does not move.
    if (i >= 0) {
      info[i]![i]! += w;
      v[i]! += w * m.elo;
    }
    if (j >= 0) {
      info[j]![j]! += w;
      v[j]! -= w * m.elo;
    }
    if (i >= 0 && j >= 0) {
      info[i]![j]! -= w;
      info[j]![i]! -= w;
    }
  }
  const cov = inverse(info);
  const placed: Record<string, Placed> = { [anchor]: { elo: ANCHOR_ELO, se: 0 } };
  ids.forEach((id, i) => (placed[id] = { elo: ANCHOR_ELO + cov[i]!.reduce((s, c, j) => s + c * v[j]!, 0), se: Math.sqrt(cov[i]![i]!) }));
  return { ids, placed, cov };
}

/** What `id` does a hand, alone in one seat, beyond the play of `against` (the anchor, unless told) in the others. */
export interface Margin {
  readonly id: string;
  readonly against?: string;
  readonly points: number;
  readonly se: number;
  readonly hands: number;
}

/** Elo a point a hand is worth in one seat: the line that fits the AIs best, level play worth nothing, and its standard error. */
export function worth(margins: readonly Margin[], placed: Record<string, Placed>): { k: number; se: number } {
  const rows = margins.flatMap((m) => {
    const [a, b] = [placed[m.id], m.against ? placed[m.against] : { elo: ANCHOR_ELO, se: 0 }];
    return a && b ? [{ ...m, e: a.elo - b.elo, es: Math.hypot(a.se, b.se) }] : [];
  });
  const xx = rows.reduce((s, r) => s + r.points ** 2, 0);
  if (!rows.length || xx === 0) throw new Error('nobody to say what a point is worth');
  const k = rows.reduce((s, r) => s + r.points * r.e, 0) / xx;
  // Their own errors, and how far from one line they lie.
  const noise = rows.reduce((s, r) => s + r.points ** 2 * (r.es ** 2 + (k * r.se) ** 2), 0) / xx ** 2;
  const bend = rows.length > 1 ? rows.reduce((s, r) => s + (r.points * (r.e - k * r.points)) ** 2, 0) / xx ** 2 : 0;
  return { k, se: Math.sqrt(noise + bend) };
}

/** A finished hand: how many points better (or worse) the person did than each AI in their seat, on average. */
export interface Hand {
  /** Who and which game: hands of one person, or of one unlinked game, rise and fall together. */
  readonly cluster: string;
  /** The person's points above the rest of the table's, less the yardstick AIs' mean of the same. */
  readonly ahead: number;
}

/** Student's t at 97.5%, to within a few hundredths (Cornish and Fisher). */
export function t975(df: number): number {
  if (df <= 1) return 12.71;
  if (df <= 2) return 4.3;
  const z = 1.959964;
  return z + (z ** 3 + z) / (4 * df) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * df ** 2) + (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * df ** 3);
}

/**
 * People's Elo from their hands: the yardstick AIs' mean, and what they did beyond it at `k` Elo a point. The range is
 * 95%: from the spread between clusters (as if there were only as many as their sizes make them worth, so one regular
 * among a few strangers widens it), what a point is worth, and the AIs' own.
 */
export function placePeople(hands: readonly Hand[], point: { k: number; se: number }, yardsticks: Placed): { elo: number; range: [number, number] } | null {
  const by = new Map<string, number[]>();
  for (const h of hands) by.set(h.cluster, [...(by.get(h.cluster) ?? []), h.ahead]);
  const sizes = [...by.values()].map((x) => x.length);
  const n = hands.length;
  const effective = n ** 2 / sizes.reduce((s, x) => s + x ** 2, 0);
  if (by.size < 2 || effective < 2) return null;
  const mean = hands.reduce((s, h) => s + h.ahead, 0) / n;
  const between = [...by.values()].reduce((s, x) => s + x.reduce((t, d) => t + d - mean, 0) ** 2, 0) / n ** 2;
  const se = Math.sqrt((between * by.size) / (by.size - 1));
  const elo = yardsticks.elo + point.k * mean;
  const half = Math.hypot(t975(effective - 1) * point.k * se, 1.96 * mean * point.se, 1.96 * yardsticks.se);
  return { elo, range: [elo - half, elo + half] };
}

/** The strongest three, the middle three and the weakest three; everyone, best first, when there are not nine. */
export function pickPlayers<T extends { elo: number }>(players: readonly T[]): { group: 'top' | 'middle' | 'bottom' | 'all'; player: T }[] {
  const best = [...players].sort((a, b) => b.elo - a.elo);
  if (best.length < 9) return best.map((player) => ({ group: 'all', player }));
  const mid = Math.floor((best.length - 3) / 2);
  return [
    ...best.slice(0, 3).map((player) => ({ group: 'top' as const, player })),
    ...best.slice(mid, mid + 3).map((player) => ({ group: 'middle' as const, player })),
    ...best.slice(-3).map((player) => ({ group: 'bottom' as const, player })),
  ];
}
