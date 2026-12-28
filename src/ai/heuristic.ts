// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rule-based play for both phases of German Whist.
 *
 * Build phase: decide whether the face-up card is worth winning, then win
 * cheaply or lose cheaply. Scoring phase: cash masters, ruff when void, draw
 * trumps when ahead, otherwise lead long suits and dump junk.
 *
 * The scoring phase can be solved exactly (see solver.ts); these rules are
 * what the easier levels use, and what the solver falls back to.
 */
import { makeCard, rankOf, suitOf, type Card } from '../engine/cards';
import { beats, legalPlaysFromView, type PlayerView } from '../engine/germanWhist';
import {
  bySuit,
  cardValue,
  drawValue,
  highest,
  isMaster,
  lowest,
  opponentPossible,
  opponentTrumpUpperBound,
  type Prices,
} from './knowledge';

// ---------------------------------------------------------------------------
// Build phase
// ---------------------------------------------------------------------------

/** Cheapest card that would beat the led card, or null. */
function cheapestWinner(legal: readonly Card[], led: Card, view: PlayerView, price: Prices): Card | null {
  const winners = legal.filter((c) => beats(c, led, view.trump));
  if (winners.length === 0) return null;
  // Prefer winning without trumping; among candidates pick the lowest value.
  return cheapest(winners, view, price);
}

/** Least valuable card among the given ones. */
function cheapest(cards: readonly Card[], view: PlayerView, price: Prices): Card {
  return cards.reduce((a, b) => (price(b, view.trump) < price(a, view.trump) ? b : a));
}

/** Cheapest card that would *not* win the trick, or null if every legal card wins. */
function cheapestLoser(legal: readonly Card[], led: Card, view: PlayerView, price: Prices): Card | null {
  const losers = legal.filter((c) => !beats(c, led, view.trump));
  return losers.length === 0 ? null : cheapest(losers, view, price);
}

/**
 * The building rules weigh cards in two roles, and may price each its own way:
 * `price` for a card to be acquired (the face-up card, the draw beneath it),
 * `spend` for a card to be played (to win or to lose the trick). Medium v1
 * prices both alike.
 */
function buildFollow(view: PlayerView, legal: readonly Card[], price: Prices, spend: Prices): Card {
  const led = view.trick[0]!;
  const faceUp = view.faceUp!;
  const v = (c: Card) => price(c, view.trump);
  const cost = (c: Card) => spend(c, view.trump);
  const expected = drawValue(view, price);

  const winner = cheapestWinner(legal, led, view, spend);
  const loser = cheapestLoser(legal, led, view, spend);
  if (winner === null) return loser!; // cannot win: dump the cheapest loser
  if (loser === null) return winner; // cannot lose: win as cheaply as possible

  // Two-player zero-sum-ish accounting: whichever card I do not take, the
  // opponent gets. Win iff my net gain from winning beats my net gain from losing.
  const gainIfWin = v(faceUp) - cost(winner) - expected; // I take faceUp, opp gets a random card
  const gainIfLose = expected - cost(loser) - v(faceUp); // I take random, opp gets faceUp
  return gainIfWin >= gainIfLose ? winner : loser;
}

function buildLead(view: PlayerView, legal: readonly Card[], price: Prices, spend: Prices): Card {
  const faceUp = view.faceUp!;
  const v = (c: Card) => price(c, view.trump);
  const cost = (c: Card) => spend(c, view.trump);
  const expected = drawValue(view, price);
  const trump = view.trump;

  const masters = legal.filter((c) => isMaster(c, view));
  const nonTrump = legal.filter((c) => suitOf(c) !== trump);
  const trumps = legal.filter((c) => suitOf(c) === trump);
  const junk = nonTrump.length > 0 ? cheapest(nonTrump, view, spend) : cheapest(legal, view, spend);

  // How badly do we want the face-up card? Positive means "worth fighting for".
  const desire = 2 * v(faceUp) - 2 * expected;

  if (desire > 0) {
    // Fight for it, using the cheapest sure winner if we have one.
    if (masters.length > 0) {
      const m = cheapest(masters, view, spend);
      if (desire > cost(m) - cost(junk)) return m;
    }
    // No sure winner: lead a high trump if we hold the majority of the
    // remaining trumps, else our highest non-trump and hope.
    const oppTrumps = opponentTrumpUpperBound(view);
    // Worth a high trump only for a trump above the five (2.5, in cardValue's units).
    if (trumps.length > 0 && trumps.length >= oppTrumps && v(faceUp) > v(makeCard(5, trump))) return highest(trumps);
    if (nonTrump.length > 0) {
      const h = highest(nonTrump);
      if (rankOf(h) >= 13) return h;
    }
  }

  // Not worth it (or too expensive): lose cheaply. Prefer creating a void in a
  // short non-trump suit, since voids are how we get to ruff later.
  const suits = bySuit(nonTrump);
  let best: Card | null = null;
  let bestScore = Infinity;
  for (const [, cards] of suits) {
    const low = lowest(cards);
    // shorter suit and lower card both good; masters are never junk
    const score = cards.length * 3 + rankOf(low) + (isMaster(low, view) ? 20 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = low;
    }
  }
  return best ?? junk;
}

// ---------------------------------------------------------------------------
// Scoring phase
// ---------------------------------------------------------------------------

function scoreFollow(view: PlayerView, legal: readonly Card[]): Card {
  const led = view.trick[0]!;
  const trump = view.trump;
  const winners = legal.filter((c) => beats(c, led, trump));
  if (winners.length > 0) {
    // Win with the lowest card that does the job. Prefer following suit over ruffing.
    const following = winners.filter((c) => suitOf(c) === suitOf(led));
    return lowest(following.length > 0 ? following : winners);
  }
  // Can't win: shed the least useful card.
  return discard(view, legal);
}

/** Choose a card to throw away when we cannot (or do not want to) win. */
function discard(view: PlayerView, legal: readonly Card[]): Card {
  const trump = view.trump;
  const nonTrump = legal.filter((c) => suitOf(c) !== trump);
  const pool = nonTrump.length > 0 ? nonTrump : legal;
  const suits = bySuit(pool);
  let best: Card | null = null;
  let bestScore = Infinity;
  for (const [, cards] of suits) {
    const low = lowest(cards);
    const hasMaster = cards.some((c) => isMaster(c, view));
    // Keep suits where we have winners; shed from short, weak suits first.
    const score = rankOf(low) + cards.length * 2 + (hasMaster ? 10 : 0) + (isMaster(low, view) ? 30 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = low;
    }
  }
  return best ?? lowest(legal);
}

function scoreLead(view: PlayerView, legal: readonly Card[]): Card {
  const trump = view.trump;
  const trumps = legal.filter((c) => suitOf(c) === trump);
  const oppPossible = opponentPossible(view);
  const oppTrumps = oppPossible.filter((c) => suitOf(c) === trump).length;
  const masters = legal.filter((c) => isMaster(c, view));

  // 1. If we out-trump the opponent, draw their trumps so our masters are safe.
  if (trumps.length > 0 && oppTrumps > 0 && trumps.length > oppTrumps) {
    const trumpMasters = masters.filter((c) => suitOf(c) === trump);
    if (trumpMasters.length > 0) return highest(trumpMasters);
  }

  // 2. Cash non-trump masters in suits the opponent still follows.
  const suits = bySuit(legal);
  for (const m of masters.filter((c) => suitOf(c) !== trump).sort((a, b) => rankOf(b) - rankOf(a))) {
    const s = suitOf(m);
    const oppHasSuit = oppPossible.some((c) => suitOf(c) === s);
    const oppCanRuff = oppTrumps > 0 && !oppHasSuit;
    if (!oppCanRuff) return m;
  }

  // 3. Trump masters are safe to cash whenever.
  const trumpMasters = masters.filter((c) => suitOf(c) === trump);
  if (trumpMasters.length > 0 && trumps.length >= oppTrumps) return highest(trumpMasters);

  // 4. Otherwise lead low from our longest non-trump suit.
  let best: Card[] | null = null;
  for (const [s, cards] of suits) {
    if (s === trump) continue;
    if (best === null || cards.length > best.length) best = cards;
  }
  if (best) return lowest(best);
  return lowest(legal);
}

// ---------------------------------------------------------------------------

/**
 * Medium's choice. While building, `price` weighs a card to be acquired and
 * `spend` a card to be played (both Medium v1's hand-set table unless told
 * otherwise; `spend` follows `price` when only that is given).
 */
export function heuristicChoice(view: PlayerView, price: Prices = cardValue, spend: Prices = price): Card {
  const legal = legalPlaysFromView(view);
  if (legal.length === 0) throw new Error('heuristicChoice called when no legal plays');
  if (legal.length === 1) return legal[0]!;
  const leading = view.trick.length === 0;
  if (view.phase === 'build') return leading ? buildLead(view, legal, price, spend) : buildFollow(view, legal, price, spend);
  return leading ? scoreLead(view, legal) : scoreFollow(view, legal);
}

/**
 * Order legal cards from most to least attractive according to the heuristics.
 * The solver uses this so that, among equally winning moves, it plays the
 * natural-looking one.
 */
export function heuristicOrder(view: PlayerView, legal: readonly Card[]): Card[] {
  const first = heuristicChoice(view);
  const rest = legal.filter((c) => c !== first);
  // Secondary ordering: masters first, then by rank descending when leading,
  // by rank ascending when following (cheap wins / cheap losses).
  const leading = view.trick.length === 0;
  rest.sort((a, b) => {
    const ma = isMaster(a, view) ? 1 : 0;
    const mb = isMaster(b, view) ? 1 : 0;
    if (ma !== mb) return mb - ma;
    return leading ? rankOf(b) - rankOf(a) : rankOf(a) - rankOf(b);
  });
  return [first, ...rest];
}
