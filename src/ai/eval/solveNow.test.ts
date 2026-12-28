// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { newGame, playCard, viewFor, type GameState, type PlayerId } from '../../engine/germanWhist';
import { FastSolver } from '../fastSolver';
import { heuristicChoice } from '../heuristic';
import { winsScoring } from '../sampling';
import { SOLVE_NOW_BUDGET, solveNowTricks, solveNowWins } from './solveNow';

/** Every trick start of a game Medium plays against itself, and the end of building. */
function starts(seed: number): GameState[] {
  let s = newGame(seed, (seed & 1) as PlayerId);
  const out: GameState[] = [];
  while (s.phase === 'build') {
    if (s.trick.length === 0) out.push(s);
    s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
  }
  out.push(s);
  return out;
}

describe('SolveNow', () => {
  it('is Solve itself at the end of building', () => {
    for (let g = 0; g < 8; g++) {
      const end = starts(900 + g).at(-1)!;
      expect(end.phase).toBe('score');
      for (const me of [0, 1] as const) expect(solveNowWins(end, me)).toBe(winsScoring(end, me, SOLVE_NOW_BUDGET));
    }
  });

  it('judges both seats alike: one wins exactly when the other loses, and their tricks make thirteen', () => {
    for (let g = 0; g < 4; g++)
      for (const s of starts(910 + g)) {
        expect(s.hands[0]).toHaveLength(13);
        expect(s.hands[1]).toHaveLength(13);
        const a = solveNowWins(s, 0), b = solveNowWins(s, 1);
        expect(a).not.toBeNull();
        expect(a).toBe(!b);
        const ta = solveNowTricks(s, 0)!, tb = solveNowTricks(s, 1)!;
        expect(ta + tb).toBe(13);
        expect(a).toBe(ta >= 7);
      }
  });

  it('gives the same answer every time, and from a solver shared across questions', () => {
    const shared: Record<string, FastSolver> = {};
    for (const s of starts(920)) {
      const solver = (shared[s.trump] ??= new FastSolver(s.trump, SOLVE_NOW_BUDGET));
      expect(solveNowTricks(s, 0, solver)).toBe(solveNowTricks(s, 0));
      expect(solveNowWins(s, 1, solver)).toBe(solveNowWins(s, 1));
    }
  });

  it('refuses a trick in progress', () => {
    const s = newGame(930, 0);
    expect(() => solveNowWins(playCard(s, heuristicChoice(viewFor(s, s.turn))), 0)).toThrow();
  });
});
