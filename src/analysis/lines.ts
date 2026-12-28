// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Principal variations: play a position forward with best play by both sides.
 *
 * Used to show a beginner what actually happens after the card they played
 * versus after the best card. Values come from the solver; ties are broken
 * the way a human would play them (lead high from a sequence, win or discard
 * as cheaply as possible), so the lines read naturally.
 *
 * Walking a line is cheap because the value of every position along it is
 * known from the step before: we only need a null-window search per
 * candidate to confirm it keeps that value, and we take the first natural
 * card that does.
 */
import type { Solver } from '../ai/solver';
import { rankOf, suitOf, type Card } from '../engine/cards';
import { beats, legalPlays, playCard, type GameState, type Trick } from '../engine/germanWhist';

export interface Line {
  /** First card is the card under discussion; the rest is best play by both. */
  cards: Card[];
  /** Tricks completed along the line, in order. */
  tricks: Trick[];
  /** How many cards of `cards` have been played once trick k (0-based) of the line completes. */
  cardsAfterTrick: number[];
  finalScore: [number, number];
}

/** Forced tricks for the mover after `card`, searched in the given window. */
function valueOf(state: GameState, card: Card, solver: Solver, alpha: number, beta: number): number | null {
  const me = state.turn;
  const led = state.trick[0];
  return led === undefined
    ? solver.valueOfLead(state.hands, me, card, alpha, beta)
    : solver.valueOfReply(state.hands, state.leader, led, card, alpha, beta);
}

/** Forced tricks for the mover after each legal card, or null if over budget. */
export function valueEachCard(state: GameState, solver: Solver): Map<Card, number> | null {
  const remaining = state.hands[state.turn].length;
  const out = new Map<Card, number>();
  for (const c of legalPlays(state, state.turn)) {
    const v = valueOf(state, c, solver, -1, remaining + 1);
    if (v === null) return null;
    out.set(c, v);
  }
  return out;
}

/** Order candidates the way a player would naturally choose among equals. */
export function naturalOrder(state: GameState, candidates: readonly Card[]): Card[] {
  const led = state.trick[0];
  const trump = state.trump;
  const sorted = [...candidates];
  if (led === undefined) {
    // Leading: trumps first, then high cards (top of a sequence).
    sorted.sort((a, b) => {
      const ta = suitOf(a) === trump ? 1 : 0;
      const tb = suitOf(b) === trump ? 1 : 0;
      if (ta !== tb) return tb - ta;
      return rankOf(b) - rankOf(a);
    });
  } else {
    // Following: cheapest winner, else cheapest card.
    sorted.sort((a, b) => {
      const wa = beats(a, led, trump) ? 1 : 0;
      const wb = beats(b, led, trump) ? 1 : 0;
      if (wa !== wb) return wb - wa;
      return rankOf(a) - rankOf(b);
    });
  }
  return sorted;
}

export function naturalPick(state: GameState, candidates: readonly Card[]): Card {
  return naturalOrder(state, candidates)[0]!;
}

/** Best card in a position by full search (natural tie-break). Null if over budget. */
export function bestCard(state: GameState, solver: Solver): Card | null {
  const values = valueEachCard(state, solver);
  if (values === null) return null;
  const top = Math.max(...values.values());
  return naturalPick(state, [...values.entries()].filter(([, v]) => v === top).map(([c]) => c));
}

/** First natural card that provably keeps `target` forced tricks for the mover. */
function cardKeeping(state: GameState, target: number, solver: Solver): Card | null {
  const legal = legalPlays(state, state.turn);
  for (const c of naturalOrder(state, legal)) {
    const v = valueOf(state, c, solver, target - 1, target);
    if (v === null) return null;
    if (v >= target) return c;
  }
  // Should not happen if `target` is exact; fall back to a full search.
  return bestCard(state, solver);
}

/**
 * Play `first`, then best play by both until the deal is decided or cards run
 * out. `firstValue` is the mover's forced-trick count after `first` (from the
 * caller's own search); it is computed if omitted.
 */
export function lineAfter(state: GameState, first: Card, solver: Solver, firstValue?: number): Line {
  const cards: Card[] = [];
  const cardsAfterTrick: number[] = [];
  let s = state;
  // `value` is what the player who just moved can still force, counting the trick in progress.
  let mover = s.turn;
  let value = firstValue ?? valueOf(s, first, solver, -1, s.hands[s.turn].length + 1) ?? 0;
  let next: Card | null = first;

  while (next !== null && s.phase === 'score') {
    const before = s.tricks.length;
    const remaining = s.hands[mover].length; // tricks left including the one in progress
    s = playCard(s, next);
    cards.push(next);
    const completed = s.tricks.length > before;
    if (completed) cardsAfterTrick.push(cards.length);
    if (s.phase !== 'score' || s.hands[s.turn].length === 0) break;

    // Work out what the next player to move can force, from what the last mover could.
    let target: number;
    if (!completed) {
      target = remaining - value; // follower's share of the same tricks
    } else if (s.turn === mover) {
      target = value - 1; // mover won this trick and leads again
    } else {
      target = remaining - 1 - value; // opponent won it and leads
    }
    mover = s.turn;
    value = target;
    next = cardKeeping(s, target, solver);
  }
  return {
    cards,
    tricks: s.tricks.slice(state.tricks.length),
    cardsAfterTrick,
    finalScore: [s.score[0], s.score[1]],
  };
}
