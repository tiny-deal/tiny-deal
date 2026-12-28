// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Static evaluations of a German Whist position with everything known
 * (docs/notebook.md, entries 67–69): a number, higher is better for `me`,
 * from the cards each side holds and who leads. No search, no playout.
 *
 * The one context-aware quantity is a card's *higher cards against*: the
 * cards of its suit still live (in the other hand, or the stock) that
 * outrank it. Cards with none of the opponent's between them share a count,
 * so a run like 7-8-9-J clumps by construction; and as the court cards are
 * played, the ten's count falls to what the ace's was.
 */
import { rankOf, SUITS, suitOf, type Card, type Suit } from '../../engine/cards';
import type { PlayerId } from '../../engine/germanWhist';
import type { Prices } from '../knowledge';

/** A position for evaluation: both hands, trump, who leads next, and any other live cards (the stock, while building). */
export interface Table {
  hands: readonly [readonly Card[], readonly Card[]];
  trump: Suit;
  leader: PlayerId;
  /** Live cards in neither hand: the stock while building; empty once it is gone. */
  others?: readonly Card[];
}

/** The live cards of `card`'s suit, outside `mine`, that outrank it. */
export function higherAgainst(card: Card, mine: ReadonlySet<Card>, t: Table): number {
  const s = suitOf(card);
  const r = rankOf(card);
  let n = 0;
  for (const c of [...t.hands[0], ...t.hands[1], ...(t.others ?? [])]) if (!mine.has(c) && suitOf(c) === s && rankOf(c) > r) n++;
  return n;
}

/** How many higher-cards-against buckets the context features use (the last is "this many or more"). */
export const BUCKETS = 5;

/** Named features for `me`, each mine minus theirs (or a flag): the inputs to the fitted evaluators. */
export function features(t: Table, me: PlayerId): Record<string, number> {
  const f: Record<string, number> = { lead: t.leader === me ? 1 : -1 };
  const side = (p: PlayerId) => {
    const hand = t.hands[p];
    const mine = new Set(hand);
    const out: Record<string, number> = {};
    for (const c of hand) {
      const k = Math.min(higherAgainst(c, mine, t), BUCKETS - 1);
      const key = `${suitOf(c) === t.trump ? 'trump' : 'side'}${k}`;
      out[key] = (out[key] ?? 0) + 1;
    }
    out.trumps = hand.filter((c) => suitOf(c) === t.trump).length;
    out.voids = SUITS.filter((s) => s !== t.trump && !hand.some((c) => suitOf(c) === s)).length;
    out.longest = Math.max(...SUITS.filter((s) => s !== t.trump).map((s) => hand.filter((c) => suitOf(c) === s).length));
    return out;
  };
  const a = side(me);
  const b = side((1 - me) as PlayerId);
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) f[k] = (a[k] ?? 0) - (b[k] ?? 0);
  for (let k = 0; k < BUCKETS; k++) for (const s of ['trump', 'side']) f[`${s}${k}`] ??= 0;
  return f;
}

/** The features `richFeatures` adds to `features` (docs/notebook.md, entry 78). */
export const RICH_KEYS = ['trumps4', 'trumps6', 'ruffVoids', 'topTrumps', 'draws'] as const;

/**
 * `features`, plus what a straight line over them cannot say (Entry 75):
 * trump length with diminishing returns (the trumps beyond four, and beyond
 * six, priced apart), voids that count only with a trump to ruff into them,
 * and control of the top trumps: how many of my trumps outrank every trump
 * the opponent holds, and whether those alone can draw all of theirs.
 */
export function richFeatures(t: Table, me: PlayerId): Record<string, number> {
  const f = features(t, me);
  const trumpsOf = (p: PlayerId) => t.hands[p].filter((c) => suitOf(c) === t.trump).map(rankOf);
  const side = (p: PlayerId) => {
    const mine = trumpsOf(p);
    const theirs = trumpsOf((1 - p) as PlayerId);
    const n = mine.length;
    const voids = SUITS.filter((s) => s !== t.trump && !t.hands[p].some((c) => suitOf(c) === s)).length;
    const top = mine.filter((r) => theirs.every((o) => r > o)).length;
    return { trumps4: Math.max(0, n - 4), trumps6: Math.max(0, n - 6), ruffVoids: n > 0 ? voids : 0, topTrumps: top, draws: theirs.length > 0 && top >= theirs.length ? 1 : 0 };
  };
  const a = side(me);
  const b = side((1 - me) as PlayerId);
  for (const k of RICH_KEYS) f[k] = a[k] - b[k];
  return f;
}

/** Face-rank features: for each (trump or not, rank), how many I hold minus how many they hold. */
export function faceFeatures(t: Table, me: PlayerId): Record<string, number> {
  const f: Record<string, number> = { lead: t.leader === me ? 1 : -1 };
  for (const p of [0, 1] as PlayerId[])
    for (const c of t.hands[p]) {
      const key = `${suitOf(c) === t.trump ? 'T' : 'S'}${rankOf(c)}`;
      f[key] = (f[key] ?? 0) + (p === me ? 1 : -1);
    }
  return f;
}

export type Evaluator = (t: Table, me: PlayerId) => number;

/** Who leads, and nothing else. */
export const leadOnly: Evaluator = (t, me) => (t.leader === me ? 1 : -1);

/** Trumps held, mine minus theirs (the lead breaks ties). */
export const trumpCount: Evaluator = (t, me) => features(t, me).trumps! + 0.01 * (t.leader === me ? 1 : -1);

/** "Higher cards are better": the sum of a price table over my hand minus over theirs. */
export function priceSum(price: Prices): Evaluator {
  return (t, me) => {
    const sum = (p: number) => t.hands[p]!.reduce((x, c) => x + price(c, t.trump), 0);
    return sum(me) - sum(1 - me);
  };
}

/**
 * A hand-set context price: a card is worth more the fewer live cards stand
 * above it, trumps doubly so. The fitted version learns these weights.
 */
export const contextPrice: Evaluator = (t, me) => {
  const worth = (p: PlayerId) => {
    const mine = new Set(t.hands[p]);
    return t.hands[p].reduce((x, c) => x + (suitOf(c) === t.trump ? 2 : 1) * Math.max(0, BUCKETS - higherAgainst(c, mine, t)), 0);
  };
  return worth(me) - worth((1 - me) as PlayerId);
};

/** Winners in the bridge manner: cards nothing live outranks, plus trumps beyond the opponent's count. */
export const winnerCount: Evaluator = (t, me) => {
  const f = features(t, me);
  return f.trump0! + f.side0! + Math.max(0, f.trumps!) - Math.max(0, -f.trumps!) + 0.01 * f.lead!;
};
