// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { sortCards, type Card, type Suit } from '../../engine/cards';
import { effectiveSuit, next, teamOf, trickWinner, type Seat, type TrickPlay } from '../../engine/euchre';
import { EUCHRE_DECK } from '../../engine/euchre';
import { mulberry32, shuffle } from '../../engine/rng';
import { EuchreSolver, solveForTeam, tricksLeft, type Hands, type Position } from './solver';

/** Plain minimax, no pruning or memo: the reference. Team 0 tricks. */
function brute(hands: Card[][], trump: Suit, trick: TrickPlay[], turn: Seat, sittingOut: Seat | null): number {
  const players = sittingOut === null ? 4 : 3;
  if (hands.every((h) => h.length === 0) && trick.length === 0) return 0;
  const hand = hands[turn]!;
  const led = trick[0];
  let legal = hand;
  if (led) {
    const ls = effectiveSuit(led.card, trump);
    const f = hand.filter((c) => effectiveSuit(c, trump) === ls);
    if (f.length) legal = f;
  }
  const maximizing = teamOf(turn) === 0;
  let best = maximizing ? -1 : 99;
  for (const c of legal) {
    const nh = hands.map((h, i) => (i === turn ? h.filter((x) => x !== c) : h));
    const nt = [...trick, { seat: turn, card: c }];
    let v: number;
    if (nt.length < players) {
      let s = next(turn);
      if (s === sittingOut) s = next(s);
      v = brute(nh, trump, nt, s, sittingOut);
    } else {
      const w = trickWinner(nt, trump);
      v = (teamOf(w) === 0 ? 1 : 0) + brute(nh, trump, [], w, sittingOut);
    }
    best = maximizing ? Math.max(best, v) : Math.min(best, v);
  }
  return best;
}

function randomDeal(rng: () => number, size: number): Hands {
  const deck = shuffle(EUCHRE_DECK, rng);
  return [0, 1, 2, 3].map((i) => sortCards(deck.slice(i * size, (i + 1) * size))) as unknown as Hands;
}

describe('euchre double-dummy solver', () => {
  it('matches brute force on random 3-card deals', () => {
    const rng = mulberry32(77);
    for (let i = 0; i < 40; i++) {
      const hands = randomDeal(rng, 3);
      const trump = (['S', 'H', 'D', 'C'] as Suit[])[Math.floor(rng() * 4)]!;
      const turn = Math.floor(rng() * 4) as Seat;
      const pos: Position = { hands, trump, trick: [], turn, sittingOut: null };
      expect(new EuchreSolver().solve(pos)).toBe(brute(hands.map((h) => [...h]), trump, [], turn, null));
    }
  });

  it('matches brute force three-handed (someone sitting out)', () => {
    const rng = mulberry32(78);
    for (let i = 0; i < 20; i++) {
      const full = randomDeal(rng, 3);
      const sittingOut = Math.floor(rng() * 4) as Seat;
      const hands = full.map((h, i) => (i === sittingOut ? [] : h)) as unknown as Hands;
      const trump: Suit = 'H';
      let turn = Math.floor(rng() * 4) as Seat;
      if (turn === sittingOut) turn = next(turn);
      const pos: Position = { hands, trump, trick: [], turn, sittingOut };
      expect(new EuchreSolver().solve(pos)).toBe(brute(hands.map((h) => [...h]), trump, [], turn, sittingOut));
    }
  });

  it('solves full 5-card deals quickly', () => {
    const rng = mulberry32(79);
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      const hands = randomDeal(rng, 5);
      const pos: Position = { hands, trump: 'S', trick: [], turn: 0, sittingOut: null };
      const v = solveForTeam(pos, 0);
      expect(v).not.toBeNull();
      expect(v!).toBeGreaterThanOrEqual(0);
      expect(v!).toBeLessThanOrEqual(5);
      expect(tricksLeft(pos)).toBe(5);
    }
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
