// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, SUITS, type Card } from '../engine/cards';
import { mulberry32, shuffle } from '../engine/rng';
import { FastSolver } from './fastSolver';
import { Solver } from './solver';

/** Random scoring-phase positions: two hands of n cards, a trump, a leader. */
function positions(count: number, seed: number) {
  const rng = mulberry32(seed);
  return Array.from({ length: count }, (_, i) => {
    const n = 1 + (i % 9);
    const deck = shuffle(FULL_DECK, rng);
    return { hands: [deck.slice(0, n), deck.slice(n, 2 * n)] as [Card[], Card[]], trump: SUITS[i % 4]!, leader: (i % 2) as 0 | 1, n };
  });
}

describe('the fast solver', () => {
  it('agrees with the solver on every position, exactly', () => {
    for (const p of positions(600, 1)) {
      expect(new FastSolver(p.trump).solve(p.hands, p.leader)).toBe(new Solver(p.trump).solve(p.hands, p.leader));
    }
  });

  it('answers "can the leader force n tricks" as the exact count does', () => {
    for (const p of positions(300, 2)) {
      const exact = new Solver(p.trump).solve(p.hands, p.leader)!;
      for (const need of [1, Math.ceil(p.n / 2), p.n]) expect(new FastSolver(p.trump).canForce(p.hands, p.leader, need)).toBe(exact >= need);
    }
  });

  it('answers every "can the leader force k" exactly, up to eleven cards (the quick-trick bounds prune, never mislead)', () => {
    const rng = mulberry32(4);
    for (let i = 0; i < 400; i++) {
      const n = 1 + (i % 11);
      const deck = shuffle(FULL_DECK, rng);
      const hands: [Card[], Card[]] = [deck.slice(0, n), deck.slice(n, 2 * n)];
      const trump = SUITS[i % 4]!;
      const leader = ((i >> 2) % 2) as 0 | 1;
      const exact = new Solver(trump).solve(hands, leader)!;
      expect(new FastSolver(trump).solve(hands, leader)).toBe(exact);
      const shared = new FastSolver(trump);
      for (let need = 0; need <= n; need++) expect(shared.canForce(hands, leader, need)).toBe(exact >= need);
    }
  });

  it('solves full thirteen-card scoring phases the same way', () => {
    const rng = mulberry32(3);
    for (let i = 0; i < 12; i++) {
      const deck = shuffle(FULL_DECK, rng);
      const hands: [Card[], Card[]] = [deck.slice(0, 13), deck.slice(13, 26)];
      expect(new FastSolver(SUITS[i % 4]!).canForce(hands, 0, 7)).toBe(new Solver(SUITS[i % 4]!).canForce(hands, 0, 7));
    }
  });
});
