// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { applyAction, legalActions, newOceansGame, oceansView, type OceansState } from '../../engine/oceans';
import { mulberry32 } from '../../engine/rng';
import { oceansAgentFor } from './agent';

describe('Ocean’s Eleven’s levels', () => {
  it('every level plays whole games within the rules', () => {
    for (const level of ['easy', 'medium', 'random', 'chart'] as const)
      for (let seed = 1; seed <= 2; seed++) {
        const rng = mulberry32(seed);
        let s: OceansState = newOceansGame(seed);
        while (s.phase !== 'over') {
          const a = s.phase === 'handOver' || s.phase === 'flip' ? ({ type: 'flip' } as const) : oceansAgentFor(level).act(oceansView(s, s.turn), rng);
          expect(legalActions(s, s.turn)).toContain(a.type);
          s = applyAction(s, a);
        }
      }
  }, 60_000);

  it('Hard concedes a hopeless hand early on, and deals when one card would very likely do', () => {
    const hard = oceansAgentFor('hard');
    const base = newOceansGame(4);
    // Behind a royal flush with one card, the game young: concede.
    const hopeless: OceansState = { ...base, phase: 'play', turn: 0, score: [0, 0], rows: [['3C'], ['AS', 'KS', 'QS', 'JS', 'TS']], decks: [base.decks[0].filter((c) => c !== '3C'), base.decks[1].filter((c) => !['AS', 'KS', 'QS', 'JS', 'TS'].includes(c))] };
    expect(hard.act(oceansView(hopeless, 0), mulberry32(1)).type).toBe('concede');
    // 9 against 10, one card each: almost anything wins it.
    const close: OceansState = { ...base, phase: 'play', turn: 0, score: [0, 0], rows: [['9C'], ['TD']], decks: [base.decks[0].filter((c) => c !== '9C'), base.decks[1].filter((c) => c !== 'TD')] };
    expect(hard.act(oceansView(close, 0), mulberry32(1)).type).toBe('deal');
  }, 60_000);
});
