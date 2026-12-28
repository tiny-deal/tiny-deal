// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Chart: a deliberately mechanical player that follows a flow chart. Every game's Chart is this one flow chart,
 * with the game saying what "worth winning", "strong" and "wins" mean:
 *
 *   Leading?
 *     worth winning → lead your strongest card that isn't trump
 *     otherwise     → lead your weakest card that isn't trump
 *     (only trumps  → the same, among the trumps)
 *   Following?
 *     worth winning, and something wins → the cheapest card that wins
 *     something loses                   → the cheapest card that loses,
 *                                         a plain card before a trump
 *     nothing loses                     → the cheapest card that wins
 *
 * No memory, no counting, no look-ahead: the same hand in the same spot
 * always gets the same card, and that is the point.
 */
import type { Card } from '../engine/cards';

export interface ChartSpot {
  /** The cards the rules allow, in any order. */
  legal: readonly Card[];
  leading: boolean;
  /** Is this trick worth taking? */
  want: boolean;
  /** Higher is stronger, for choosing the strongest and the cheapest. */
  strength(card: Card): number;
  /** Would this card take the trick as it stands? */
  wins(card: Card): boolean;
  isTrump(card: Card): boolean;
}

export function chartPlay(spot: ChartSpot): Card {
  const sorted = [...spot.legal].sort((a, b) => spot.strength(a) - spot.strength(b));
  if (sorted.length === 1) return sorted[0]!;
  const plain = sorted.filter((c) => !spot.isTrump(c));
  if (spot.leading) {
    const pool = plain.length > 0 ? plain : sorted;
    return spot.want ? pool[pool.length - 1]! : pool[0]!;
  }
  const winners = sorted.filter((c) => spot.wins(c));
  const losers = sorted.filter((c) => !spot.wins(c));
  if (spot.want && winners.length > 0) return winners[0]!;
  if (losers.length > 0) {
    const plainLosers = losers.filter((c) => !spot.isTrump(c));
    return (plainLosers.length > 0 ? plainLosers : losers)[0]!;
  }
  return winners[0]!;
}

/** Uniformly one of `options`. */
export function pick<T>(options: readonly T[], rng: () => number): T {
  return options[Math.floor(rng() * options.length)]!;
}

/** `n` distinct cards of `cards`, at random. */
export function pickSome(cards: readonly Card[], n: number, rng: () => number): Card[] {
  const pool = [...cards];
  const out: Card[] = [];
  while (out.length < n && pool.length > 0) out.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]!);
  return out;
}
