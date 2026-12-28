// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { agentFor } from '../ai/agents';
import { legalPlays, newGame, playCard, viewFor } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';
import { analyzeGame, margin } from './analyze';

describe('analyzeGame', () => {
  it('grades only scoring-phase moves, and the solver agent never throws away a won deal', () => {
    const hard = agentFor('hard');
    const easy = agentFor('easy');
    const rng = mulberry32(3);
    let s = newGame(2024, 0);
    while (s.phase !== 'over') {
      const agent = s.turn === 0 ? easy : hard;
      s = playCard(s, agent.chooseCard(viewFor(s, s.turn), rng));
    }
    const a = analyzeGame(s.seed, s.firstLeader, s.moves);
    expect(a.moves.length).toBe(s.moves.length - 26);
    expect(a.moves.every((m) => m.trickIndex >= 13)).toBe(true);
    // The scoring phase is played to win the deal, not to maximise tricks (solverChoice takes the first card that
    // forces seven), so a move may give up a trick of margin, never the deal: where the best card wins, so does its.
    const aiMoves = a.moves.filter((m) => m.player === 1);
    expect(aiMoves.length).toBeGreaterThan(0);
    const wins = (f: readonly number[]) => f[1]! >= 7;
    expect(aiMoves.every((m) => !wins(m.bestFinal) || wins(m.playedFinal))).toBe(true);
    // Every graded move's played final is tabulated and no better than the best.
    for (const m of a.moves) {
      expect(m.finals[m.played]).toEqual(m.playedFinal);
      expect(margin(m.playedFinal, m.player)).toBeLessThanOrEqual(margin(m.bestFinal, m.player));
      expect(m.best.length).toBeGreaterThan(0);
      // Every final is a full 13-trick result.
      for (const f of Object.values(m.finals)) expect(f![0] + f![1]).toBe(13);
    }
  });

  it('final forced total matches the actual result when both play out', () => {
    // Random play: the last graded move's "after" total must equal the real final score
    // whenever that move was the last one (there is nothing left to force).
    const rng = mulberry32(8);
    let s = newGame(55, 1);
    while (s.phase !== 'over') {
      const legal = legalPlays(s, s.turn);
      s = playCard(s, legal[Math.floor(rng() * legal.length)]!);
    }
    const a = analyzeGame(s.seed, s.firstLeader, s.moves);
    const last = a.moves[a.moves.length - 1]!;
    // After the final card nothing is left to play, so the line's final is the real result.
    expect(last.playedFinal).toEqual([s.score[0], s.score[1]]);
    expect(a.summary[0].best + a.summary[0].inaccuracy + a.summary[0].mistake + a.summary[0].blunder).toBe(
      a.moves.filter((m) => m.player === 0).length,
    );
  });
});
