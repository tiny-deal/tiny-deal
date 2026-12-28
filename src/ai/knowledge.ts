// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Helpers that turn a PlayerView into the facts a card player actually
 * reasons about: which cards are masters, how strong a card is, what the
 * opponent might hold.
 */
import {
  RANKS,
  rankOf,
  suitOf,
  type Card,
  type Rank,
  type Suit,
} from "../engine/cards";
import type { PlayerView } from "../engine/germanWhist";

/** Cards the opponent might hold: what we know they hold plus everything unseen. */
export function opponentPossible(view: PlayerView): Card[] {
  return [...view.opponentKnown, ...view.unseen];
}

/**
 * A card is a master if no card of its suit that outranks it could be in the
 * opponent's hand: every higher card is played or in our own hand.
 */
export function isMaster(card: Card, view: PlayerView): boolean {
  const r = rankOf(card);
  const s = suitOf(card);
  return !opponentPossible(view).some((c) => suitOf(c) === s && rankOf(c) > r);
}

export function bySuit(cards: readonly Card[]): Map<Suit, Card[]> {
  const m = new Map<Suit, Card[]>();
  for (const c of cards) {
    const s = suitOf(c);
    const arr = m.get(s);
    if (arr) arr.push(c);
    else m.set(s, [c]);
  }
  return m;
}

export function lowest(cards: readonly Card[]): Card {
  return cards.reduce((a, b) => (rankOf(b) < rankOf(a) ? b : a));
}

export function highest(cards: readonly Card[]): Card {
  return cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a));
}

/** A price for every card, given trumps: what the building phase's rules weigh cards by. */
export type Prices = (card: Card, trump: Suit) => number;

/**
 * Rough worth of holding a card, used in the build phase to decide whether the
 * face-up card is worth fighting for. Trumps are worth a lot; high non-trumps
 * a fair amount; low non-trumps nearly nothing.
 */
export function cardValue(card: Card, trump: Suit): number {
  const r = rankOf(card);
  if (suitOf(card) === trump) return 2.0 + ((r - 2) / 12) * 2.0; // 2.0 .. 4.0
  switch (r) {
    case 14:
      return 2.2;
    case 13:
      return 1.6;
    case 12:
      return 1.0;
    case 11:
      return 0.6;
    default:
      return 0.1 + ((r - 2) / 12) * 0.4; // 0.1 .. 0.4
  }
}

/**
 * What a card is measured to be worth when the scoring phase begins, in
 * scoring tricks against a side-suit two (src/cli/whistValues.ts: 40,000
 * scoring phases after Medium's building, solved exactly, seed 1). Low trumps
 * are worth nearly the same as each other, and high trumps and side honours
 * more than cardValue says. The league's medium@1+solved.
 */
const SOLVED_TRUMP = [
  0.555, 0.564, 0.572, 0.569, 0.589, 0.615, 0.672, 0.762, 0.887, 1.019, 1.118,
  1.206, 1.328,
];
const SOLVED_SIDE = [
  0, 0.014, 0.004, 0.032, 0.04, 0.062, 0.078, 0.119, 0.185, 0.269, 0.377, 0.502,
  0.613,
];

export function solvedValue(card: Card, trump: Suit): number {
  return (suitOf(card) === trump ? SOLVED_TRUMP : SOLVED_SIDE)[
    rankOf(card) - 2
  ]!;
}

/**
 * Medium's prices tuned for winning (src/cli/spsa.ts): the mean of four
 * SPSA runs of 8,000 steps × 100 duplicate pairs each, seeds 1–4, from
 * cardValue (2026-10-07; docs/notebook.md, entry 27). Noisy, and not
 * monotone. The league's medium@1+spsa, live while tested.
 */
const SPSA_TRUMP = [
  1.776, 1.748, 2.535, 2.188, 2.792, 2.324, 3.419, 3.338, 3.744, 4.058, 3.825,
  3.94, 4.152,
];
const SPSA_SIDE = [
  0.602, 0.507, 0.514, 0.045, 0.209, -0.423, 0.108, 0.219, 0.412, 0.692, 0.782,
  0.986, 2.298,
];

export function spsaValue(card: Card, trump: Suit): number {
  return (suitOf(card) === trump ? SPSA_TRUMP : SPSA_SIDE)[rankOf(card) - 2]!;
}

/** Prices from a table: thirteen trump prices and thirteen side-suit prices, 2 … A. */
export function pricesFrom(table: {
  readonly trump: readonly number[];
  readonly side: readonly number[];
}): Prices {
  return (card, trump) =>
    (suitOf(card) === trump ? table.trump : table.side)[rankOf(card) - 2]!;
}

/**
 * SPSA at 16,000 steps (2026-10-07; docs/notebook.md, entry 38): the mean of
 * four runs each. One table for both jobs (the control), and the split:
 * a price for acquiring a card and a cost for spending one.
 */
export const SPSA16 = {
  trump: [
    1.95, 1.348, 2.277, 1.844, 1.99, 2.503, 2.869, 3.54, 3.497, 4.356, 3.869,
    4.024, 3.844,
  ],
  side: [
    0.817, 0.634, 0.623, 0.467, 0.263, 0.11, 0.179, 0.224, 0.618, 0.796, 0.937,
    1.277, 2.297,
  ],
};
export const SPLIT_ACQUIRE = {
  trump: [
    2.277, 2.631, 2.372, 1.607, 2.494, 2.814, 2.789, 3.632, 3.068, 3.801, 3.779,
    4.136, 4.813,
  ],
  side: [
    0.144, 0.31, 0.388, 0.258, 0.114, 0.244, 0.327, 0.132, 0.311, 0.522, 0.766,
    0.98, 2.521,
  ],
};
export const SPLIT_SPEND = {
  trump: [
    1.357, 2.131, 2.196, 2.242, 2.38, 3.338, 3.744, 2.973, 3.568, 3.461, 3.921,
    3.971, 4.085,
  ],
  side: [
    0.658, 0.356, 0.179, 0.41, -0.099, -0.339, -0.42, 0.071, 0.477, 0.994,
    0.956, 2.068, 2.22,
  ],
};

/**
 * What the face-down draw is worth: exactly, when the view knows it (only an
 * oracle's does), otherwise the average over every unseen card.
 */
export function drawValue(view: PlayerView, price: Prices = cardValue): number {
  const next = view.stockOrder?.[1];
  return next !== undefined
    ? price(next, view.trump)
    : expectedUnseenValue(view, price);
}

/** Expected value of a random unseen card (what a face-down draw is worth). */
export function expectedUnseenValue(
  view: PlayerView,
  price: Prices = cardValue,
): number {
  if (view.unseen.length === 0) return 0;
  const total = view.unseen.reduce((sum, c) => sum + price(c, view.trump), 0);
  return total / view.unseen.length;
}

/** Number of trumps the opponent could possibly hold. */
export function opponentTrumpUpperBound(view: PlayerView): number {
  return opponentPossible(view).filter((c) => suitOf(c) === view.trump).length;
}

export const ALL_RANKS: readonly Rank[] = RANKS;
