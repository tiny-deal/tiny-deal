// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { heartsAgentFor } from '../ai/hearts/agent';
import { applyAction, heartsView, newHeartsGame, STANDARD_RULES, type Action } from '../engine/hearts';
import { mulberry32 } from '../engine/rng';
import { externalAgent, externalRequest, externalStats } from './external';
import { heartsLeague, heartsStandardLeague } from './hearts';

/** One hand of Hearts played by the easy AI; calls `at` before each decision. */
function playHand(seed: number, at: (s: ReturnType<typeof newHeartsGame>) => void) {
  const rng = mulberry32(seed);
  const ai = heartsAgentFor('easy');
  let s = newHeartsGame(seed, 0, STANDARD_RULES);
  while (s.phase === 'pass' || s.phase === 'play') {
    at(s);
    s = applyAction(s, ai.act(heartsView(s, s.turn), rng));
  }
}

describe('the external agent', () => {
  it('rebuilds every seat’s dealt hand from its view, at every decision of a hand', () => {
    for (const seed of [1, 2, 3, 4]) {
      const dealt = newHeartsGame(seed, 0, STANDARD_RULES).hands;
      playHand(seed, (s) => {
        const text = externalRequest(heartsView(s, s.turn), 1);
        const line = text.split('\n').find((l) => l.startsWith('hand '))!;
        expect(line.slice(5).split(' ').sort()).toEqual([...dealt[s.turn]!].sort());
      });
    }
  });

  it('plays the first legal card, and counts it, when the program fails or lies', () => {
    const rng = mulberry32(9);
    const before = externalStats('nope').fallbacks;
    for (const bin of ['/bin/false', '/bin/echo']) {
      const agent = externalAgent('nope', 'always wrong', bin);
      let n = 0;
      playHand(5, (s) => {
        const view = heartsView(s, s.turn);
        const a: Action = agent.act({ view, state: null, seat: s.turn, rng });
        if (a.type === 'pass') expect(a.cards).toEqual(view.hand.slice(0, 3));
        n++;
      });
      expect(n).toBeGreaterThan(40);
    }
    expect(externalStats('nope').fallbacks - before).toBeGreaterThan(80);
  });

  it.skipIf(!!process.env.XINXIN_BIN)('is on the standard roster only when XINXIN_BIN names a program', () => {
    expect(Object.keys(heartsStandardLeague.agents)).not.toContain('xinxin');
    expect(Object.keys(heartsStandardLeague.agents)).toEqual(Object.keys(heartsLeague.agents));
  });
});
