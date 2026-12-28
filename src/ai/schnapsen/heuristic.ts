// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen heuristics: no search, no sampling of the hidden hand — just the
 * rules of thumb a decent casual player follows. `agent.ts` layers difficulty
 * on top of these (how often to blunder, how eagerly to close the talon).
 */
import { rankOf, suitOf, type Card, type Suit } from '../../engine/cards';
import {
  canDeclareMarriageFromView,
  cardPoints,
  legalCardsFromView,
  type SchnapsenView,
} from '../../engine/schnapsen';

const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

function byRankAsc(a: Card, b: Card): number {
  return rankOf(a) - rankOf(b);
}

function isEndgame(view: SchnapsenView): boolean {
  return view.closed || (view.talonSize === 0 && view.trumpDrawn);
}

/** The suit (if any) worth declaring a marriage in right now: trump first, since it pays double. */
export function marriageToDeclare(view: SchnapsenView): Suit | null {
  const trumpFirst = [view.trumpSuit, ...SUITS.filter((s) => s !== view.trumpSuit)];
  return trumpFirst.find((s) => canDeclareMarriageFromView(view, s)) ?? null;
}

function beatsLed(card: Card, led: Card, trump: Suit): boolean {
  const cs = suitOf(card);
  const ls = suitOf(led);
  if (cs === ls) return rankOf(card) > rankOf(led);
  return cs === trump && ls !== trump;
}

/** The card to lead with, once any marriage for this turn has already been handled. */
export function chooseLead(view: SchnapsenView): Card {
  const legal = legalCardsFromView(view);
  if (isEndgame(view)) {
    // Forcing: lead your best trump if you have one, so the opponent either
    // wastes a bigger trump on it or lets it through.
    const trumps = legal.filter((c) => suitOf(c) === view.trumpSuit).sort((a, b) => rankOf(b) - rankOf(a));
    if (trumps.length > 0) return trumps[0]!;
    const nonTrump = legal.filter((c) => suitOf(c) !== view.trumpSuit);
    return [...(nonTrump.length > 0 ? nonTrump : legal)].sort(byRankAsc)[0]!;
  }
  // Open phase: keep trumps in hand and lead the cheapest side card, so a
  // trick lost early costs little.
  const nonTrump = legal.filter((c) => suitOf(c) !== view.trumpSuit);
  const pool = nonTrump.length > 0 ? nonTrump : legal;
  return [...pool].sort(byRankAsc)[0]!;
}

/** The card to follow with, given what was led. */
export function chooseFollow(view: SchnapsenView): Card {
  const legal = legalCardsFromView(view);
  const led = view.trick[0]!;
  const winners = legal.filter((c) => beatsLed(c, led, view.trumpSuit)).sort((a, b) => cardPoints(a) - cardPoints(b) || byRankAsc(a, b));
  if (winners.length > 0) return winners[0]!;
  return [...legal].sort(byRankAsc)[0]!;
}

/** Whether closing the talon right now looks like a good bet, at the given confidence. */
export function shouldClose(view: SchnapsenView, pointsThreshold: number, minTrumps: number): boolean {
  const trumpsHeld = view.hand.filter((c) => suitOf(c) === view.trumpSuit).length;
  return view.points[view.seat] >= pointsThreshold && trumpsHeld >= minTrumps;
}
