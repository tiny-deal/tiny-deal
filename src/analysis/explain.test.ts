// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { Solver } from '../ai/solver';
import type { Card } from '../engine/cards';
import { newGame, playCard, type GameState } from '../engine/germanWhist';
import { explainMove } from './explain';
import { bestCard, lineAfter, valueEachCard } from './lines';

/** Build a scoring-phase position by hand: hands as given, player 0 to lead. */
function position(h0: Card[], h1: Card[], trump: GameState['trump'], leader: 0 | 1 = 0, score: [number, number] = [0, 0]): GameState {
  const base = newGame(1, leader);
  return {
    ...base,
    trump,
    phase: 'score',
    hands: [h0, h1],
    stock: [],
    leader,
    turn: leader,
    trick: [],
    tricks: Array.from({ length: 13 }, (_, i) => ({ leader: 0 as const, cards: ['2C', '3C'] as [Card, Card], winner: 0 as const, faceUp: '4C' as Card, faceDown: '5C' as Card, i })),
    score,
    winner: null,
    moves: [],
  };
}

function explainLead(state: GameState, played: Card) {
  const solver = new Solver(state.trump);
  const best = bestCard(state, solver)!;
  const values = valueEachCard(state, solver)!;
  const top = Math.max(...values.values());
  const bests = [...values.entries()].filter(([, v]) => v === top).map(([c]) => c);
  return { best, e: explainMove(state, played, bests, lineAfter(state, played, solver), lineAfter(state, best, solver)) };
}

describe('lines', () => {
  it('plays a line to the end with best play and consistent bookkeeping', () => {
    const s = position(['AS', 'KS', '2H'], ['QS', '3H', '4H'], 'D');
    const solver = new Solver('D');
    const line = lineAfter(s, 'AS', solver);
    expect(line.cards.length).toBe(6);
    expect(line.tricks.length).toBe(3);
    expect(line.cardsAfterTrick).toEqual([2, 4, 6]);
    expect(line.finalScore[0] + line.finalScore[1]).toBe(3);
  });
});

describe('explainMove motifs', () => {
  it('spots a lead into a void that gets trumped', () => {
    // Trump hearts. Opp has no clubs and holds a trump. Leading A♣ gets ruffed; leading A♥ draws the trump first.
    const s = position(['AC', 'AH', '2D'], ['2H', 'KD', 'QD'], 'H');
    const { e } = explainLead(s, 'AC');
    expect(e.motif).toBe('ruffed');
    expect(e.headline).toContain('no clubs left');
    expect(e.headline).toContain('A♣');
  });

  it('tells you to win a trick you could have won', () => {
    const s0 = position(['AS', '2S', '2D'], ['KS', 'QS', '3D'], 'H', 1);
    const s = playCard(s0, 'KS'); // opp leads K♠; we hold A♠ and 2♠
    const solver = new Solver('H');
    const values = valueEachCard(s, solver)!;
    const top = Math.max(...values.values());
    const bests = [...values.entries()].filter(([, v]) => v === top).map(([c]) => c);
    const e = explainMove(s, '2S', bests, lineAfter(s, '2S', solver), lineAfter(s, bests[0]!, solver));
    expect(e.motif).toBe('win-available');
    expect(e.headline).toContain('A♠');
  });

  it('explains leading the high card of a suit first', () => {
    // Spades: we hold A♠ 3♠, opp K♠ 2♠ (no trumps around). Lead A♠ then 3♠? Opp keeps K♠ over 3♠, so 1 trick either way...
    // Use a case where high-first matters: we A♠ Q♠, opp K♠ 2♠, trump D, we also hold 2D and opp 3D.
    const s = position(['AS', 'QS', 'AD'], ['KS', '2S', '2D'], 'D');
    const { e, best } = explainLead(s, 'QS');
    expect(['lead-high', 'wrong-suit', 'cash-winner']).toContain(e.motif);
    expect(e.details.length).toBeGreaterThan(0);
    expect(best).not.toBe('QS');
  });

  it('always names the divergence and the final scores', () => {
    const s = position(['AC', 'AH', '2D'], ['2H', 'KD', 'QD'], 'H');
    const { e } = explainLead(s, 'AC');
    expect(e.divergeTrick).not.toBeNull();
    expect(e.details.at(-1)).toMatch(/deal ends you \d – the AI \d after/);
  });
});
