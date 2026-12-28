// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rule-of-thumb Euchre: the kind of bidding table a beginner learns, and
 * simple card play. Used by the easy level and as the discard rule.
 */
import { rankOf, suitOf, type Card, type Suit } from '../../engine/cards';
import {
  callableSuits,
  effectiveSuit,
  EUCHRE_DECK,
  isLeftBower,
  isRightBower,
  legalCardsFromView,
  next,
  partnerOf,
  power,
  provenSweep,
  teamOf,
  trickWinner,
  type Action,
  type EuchreView,
  type Seat,
} from '../../engine/euchre';
import { orderKey } from './solver';

/** Classic point count for a hand if `trump` were named. */
export function handPoints(hand: readonly Card[], trump: Suit): number {
  let pts = 0;
  const offSuits = new Set<Suit>();
  for (const c of hand) {
    if (isRightBower(c, trump)) pts += 3;
    else if (isLeftBower(c, trump)) pts += 2.5;
    else if (suitOf(c) === trump) pts += ({ 14: 2, 13: 1.6, 12: 1.3, 10: 1, 9: 0.9 } as Record<number, number>)[rankOf(c)] ?? 1;
    else {
      offSuits.add(suitOf(c));
      if (rankOf(c) === 14) pts += 1;
      else if (rankOf(c) === 13) pts += 0.3;
    }
  }
  // Voids in off-suits are worth a little (chances to ruff).
  pts += (3 - offSuits.size) * 0.4;
  return pts;
}

/** Which card the dealer should shed after picking up. */
/**
 * A loner the seat can prove sweeps (docs/rules-euchre.md, the lay-down
 * loner) is four points for certain, better than any bid's expectation, so
 * every level but Random and Chart calls it whenever it holds one. The proof
 * is the engine's, from the same view the seat bids from.
 */
function layDownPosition(me: Seat, dealer: Seat): 0 | 1 | 2 {
  const out = partnerOf(me);
  let position = 0;
  for (let s = next(dealer); s !== me; s = next(s)) if (s !== out) position++;
  return position as 0 | 1 | 2;
}

/** The six cards a Dealer holds after picking up, and the discard of them that proves a sweep, if one does. */
function layDownDiscardOf(six: readonly Card[], trump: Suit, me: Seat, dealer: Seat): Card | null {
  const unseen = EUCHRE_DECK.filter((c) => !six.includes(c));
  return six.find((d) => provenSweep(six.filter((c) => c !== d), unseen, trump, layDownPosition(me, dealer))) ?? null;
}

/** The bid that lays a loner down, if this seat holds one: ordered up in round one, called in round two. */
export function layDownBid(view: EuchreView): Action | null {
  const me = view.seat;
  const position = layDownPosition(me, view.dealer);
  if (view.phase === 'bid1') {
    const trump = suitOf(view.upcard);
    if (me === view.dealer) return layDownDiscardOf([...view.hand, view.upcard], trump, me, me) ? { type: 'orderUp', alone: true } : null;
    // With the Dealer sitting out, the upcard stays in the kitty, out of play.
    const known = partnerOf(me) === view.dealer ? [...view.hand, view.upcard] : view.hand;
    const unseen = EUCHRE_DECK.filter((c) => !known.includes(c));
    return provenSweep(view.hand, unseen, trump, position) ? { type: 'orderUp', alone: true } : null;
  }
  if (view.phase === 'bid2') {
    const unseen = EUCHRE_DECK.filter((c) => !view.hand.includes(c) && c !== view.upcard);
    const suit = callableSuits({ upcard: view.upcard } as never).find((s) => provenSweep(view.hand, unseen, s, position));
    return suit ? { type: 'call', suit, alone: true } : null;
  }
  return null;
}

/** The Dealer's discard: the one that lays their own loner down when there is one, else `chooseDiscard`'s. */
export function discardFor(view: EuchreView): Card {
  const trump = view.trump!;
  const laying = view.alone && view.maker === view.seat ? layDownDiscardOf(view.hand, trump, view.seat, view.dealer) : null;
  return laying ?? chooseDiscard(view.hand, trump);
}

export function chooseDiscard(hand: readonly Card[], trump: Suit): Card {
  const nonTrump = hand.filter((c) => effectiveSuit(c, trump) !== trump);
  const pool = nonTrump.length > 0 ? nonTrump : hand;
  // Prefer to create a void: shed from the shortest off-suit, lowest card, never an ace.
  const counts = new Map<Suit, number>();
  for (const c of pool) counts.set(suitOf(c), (counts.get(suitOf(c)) ?? 0) + 1);
  return [...pool].sort((a, b) => {
    const va = (rankOf(a) === 14 ? 10 : 0) + (counts.get(suitOf(a)) ?? 0) * 3 + rankOf(a) / 20;
    const vb = (rankOf(b) === 14 ? 10 : 0) + (counts.get(suitOf(b)) ?? 0) * 3 + rankOf(b) / 20;
    return va - vb;
  })[0]!;
}

export interface BidThresholds {
  orderUp: number;
  call: number;
  alone: number;
}

export const DEFAULT_THRESHOLDS: BidThresholds = { orderUp: 6.5, call: 6.5, alone: 10 };

export function heuristicBid(view: EuchreView, t: BidThresholds = DEFAULT_THRESHOLDS): Action {
  const laying = layDownBid(view);
  if (laying) return laying;
  const me = view.seat;
  if (view.phase === 'bid1') {
    const trump = suitOf(view.upcard);
    let hand = [...view.hand];
    let pts: number;
    if (me === view.dealer) {
      hand = [...hand, view.upcard];
      hand = hand.filter((c) => c !== chooseDiscard(hand, trump));
      pts = handPoints(hand, trump);
    } else {
      pts = handPoints(hand, trump);
      // The upcard goes to the dealer: a gift to their side, a cost to ours.
      const gift = isRightBower(view.upcard, trump) ? 2 : rankOf(view.upcard) >= 13 ? 1 : 0.5;
      pts += teamOf(view.dealer) === teamOf(me) ? gift * 0.6 : -gift * 0.6;
    }
    if (pts >= t.alone) return { type: 'orderUp', alone: true };
    if (pts >= t.orderUp) return { type: 'orderUp', alone: false };
    return { type: 'pass' };
  }
  // Round two.
  let bestSuit: Suit | null = null;
  let bestPts = -1;
  for (const s of callableSuits({ upcard: view.upcard } as never)) {
    const p = handPoints(view.hand, s);
    if (p > bestPts) {
      bestPts = p;
      bestSuit = s;
    }
  }
  if (bestPts >= t.alone) return { type: 'call', suit: bestSuit!, alone: true };
  if (bestPts >= t.call || me === view.dealer) return { type: 'call', suit: bestSuit!, alone: false };
  return { type: 'pass' };
}

/** Who is currently winning the trick in progress. */
export function currentWinner(view: EuchreView): Seat | null {
  if (view.trick.length === 0 || view.trump === null) return null;
  return trickWinner(view.trick, view.trump);
}

export function heuristicPlay(view: EuchreView): Card {
  const legal = legalCardsFromView(view);
  if (legal.length === 1) return legal[0]!;
  const trump = view.trump!;
  const me = view.seat;
  const key = (c: Card) => orderKey(c, trump) + (effectiveSuit(c, trump) === trump ? 50 : 0);
  const lowest = [...legal].sort((a, b) => key(a) - key(b))[0]!;

  if (view.trick.length === 0) {
    // Leading: makers pull trump with a top trump; otherwise lead an off-suit ace, else lowest.
    const trumps = legal.filter((c) => effectiveSuit(c, trump) === trump);
    const iAmMakerSide = view.maker !== null && teamOf(view.maker) === teamOf(me);
    if (iAmMakerSide && trumps.length >= 2) return trumps.sort((a, b) => key(b) - key(a))[0]!;
    const aces = legal.filter((c) => rankOf(c) === 14 && effectiveSuit(c, trump) !== trump);
    if (aces.length > 0) return aces[0]!;
    if (trumps.length > 0 && trumps.length === legal.length) return trumps.sort((a, b) => key(b) - key(a))[0]!;
    return lowest;
  }

  const ledSuit = effectiveSuit(view.trick[0]!.card, trump);
  const winner = currentWinner(view)!;
  const winningPower = Math.max(...view.trick.map((p) => power(p.card, ledSuit, trump)));
  const partnerWinning = winner === partnerOf(me);
  const lastToPlay = view.trick.length === (view.sittingOut === null ? 3 : 2);
  const winners = legal.filter((c) => power(c, ledSuit, trump) > winningPower);

  if (partnerWinning && (lastToPlay || winningPower >= 99)) return lowest;
  if (winners.length > 0) return winners.sort((a, b) => key(a) - key(b))[0]!; // cheapest winner
  return lowest;
}
