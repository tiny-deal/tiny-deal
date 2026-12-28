// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, sortCards, type Card, type Suit } from '../engine/cards';
import { other, trickWinner, type PlayerId } from '../engine/germanWhist';
import { mulberry32, shuffle } from '../engine/rng';
import { solvePosition, Solver } from './solver';
import { suitOf } from '../engine/cards';

/** Plain minimax with no pruning, no memo, no equivalence classes: the reference. */
function bruteForce(hands: [Card[], Card[]], trump: Suit, leader: PlayerId): number {
  const n = hands[leader].length;
  if (n === 0) return 0;
  const follower = other(leader);
  let best = -1;
  for (const c of hands[leader]) {
    const following = hands[follower].filter((x) => suitOf(x) === suitOf(c));
    const replies = following.length > 0 ? following : hands[follower];
    let worst = Infinity;
    for (const r of replies) {
      const next: [Card[], Card[]] = [
        hands[0].filter((x) => x !== c && x !== r),
        hands[1].filter((x) => x !== c && x !== r),
      ];
      const w = trickWinner(c, r, trump, leader);
      const v = w === leader ? 1 + bruteForce(next, trump, leader) : n - 1 - bruteForce(next, trump, follower);
      worst = Math.min(worst, v);
    }
    best = Math.max(best, worst);
  }
  return best;
}

describe('solver', () => {
  it('cashes masters', () => {
    expect(solvePosition([['AS', 'KS', 'QS'], ['2S', '3S', '4S']], 'H', 0)).toBe(3);
    expect(solvePosition([['AS', 'KS', 'QS'], ['2S', '3S', '4S']], 'H', 1)).toBe(0);
  });
  it('knows a lone trump beats an off-suit ace', () => {
    expect(solvePosition([['AS'], ['2H']], 'H', 0)).toBe(0);
    expect(solvePosition([['AS'], ['2H']], 'S', 0)).toBe(1);
  });
  it('handles a classic squeeze-free ending', () => {
    // Leader: A♠ 2♠. Opp: K♠ Q♥. No trumps involved (trump D).
    // Lead A♠: opp must follow K♠. Then 2♠ vs Q♥ (opp void, no trump) -> leader wins both.
    expect(solvePosition([['AS', '2S'], ['KS', 'QH']], 'D', 0)).toBe(2);
  });

  it('matches brute force on random 5-card endings', () => {
    const rng = mulberry32(2024);
    for (let i = 0; i < 60; i++) {
      const deck = shuffle(FULL_DECK, rng);
      const size = 4 + Math.floor(rng() * 2);
      const hands: [Card[], Card[]] = [sortCards(deck.slice(0, size)), sortCards(deck.slice(size, size * 2))];
      const trump = suitOf(deck[size * 2]!);
      const leader: PlayerId = rng() < 0.5 ? 0 : 1;
      expect(solvePosition(hands, trump, leader)).toBe(bruteForce(hands, trump, leader));
    }
  });

  it('valueOfLead / valueOfReply agree with solve', () => {
    const rng = mulberry32(99);
    for (let i = 0; i < 20; i++) {
      const deck = shuffle(FULL_DECK, rng);
      const hands: [Card[], Card[]] = [sortCards(deck.slice(0, 5)), sortCards(deck.slice(5, 10))];
      const trump = suitOf(deck[10]!);
      const solver = new Solver(trump);
      const total = solver.solve(hands, 0)!;
      const bestLead = Math.max(...hands[0].map((c) => solver.valueOfLead(hands, 0, c, -1, 6)!));
      expect(bestLead).toBe(total);
      // For each lead, the follower's best reply value + leader's value == 5 tricks.
      for (const c of hands[0]) {
        const leadV = solver.valueOfLead(hands, 0, c, -1, 6)!;
        const following = hands[1].filter((x) => suitOf(x) === suitOf(c));
        const replies = following.length > 0 ? following : hands[1];
        const bestReply = Math.max(...replies.map((r) => solver.valueOfReply(hands, 0, c, r, -1, 6)!));
        expect(bestReply + leadV).toBe(5);
      }
    }
  });

  it('solves a full 13-card position within budget', () => {
    const rng = mulberry32(5);
    for (let i = 0; i < 5; i++) {
      const deck = shuffle(FULL_DECK, rng);
      const hands: [Card[], Card[]] = [sortCards(deck.slice(0, 13)), sortCards(deck.slice(13, 26))];
      const solver = new Solver(suitOf(deck[26]!));
      const v = solver.solve(hands, 0);
      expect(v).not.toBeNull();
      expect(v!).toBeGreaterThanOrEqual(0);
      expect(v!).toBeLessThanOrEqual(13);
    }
  });
});
