// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { applyAction, euchreView, newEuchreGame } from '../../engine/euchre';
import { easyAgent, euchreAgentFor } from './agent';
import { layDownBid } from './heuristic';
import { mulberry32 } from '../../engine/rng';

describe('AIs and the lay-down loner', () => {
  // Seed 3195: the Dealer (3) turns K♥; their left (0) holds A♠ A♥ J♥ 10♥ J♦, a proven sweep.
  it('sees a lay-down from its own view, and calls it as a loner', () => {
    const s = newEuchreGame(3195);
    expect(layDownBid(euchreView(s, 0))).toEqual({ type: 'orderUp', alone: true });
  });

  it('every level that plays to win calls it', () => {
    const s = newEuchreGame(3195);
    for (const agent of [easyAgent, euchreAgentFor('medium'), euchreAgentFor('hard')]) {
      expect(agent.act(euchreView(s, 0), mulberry32(1))).toEqual({ type: 'orderUp', alone: true });
    }
  });

  it('a Dealer who calls one discards the card that proves it', () => {
    // Search a few deals for a Dealer whose lay-down depends on the discard.
    let checked = 0;
    for (let seed = 1; seed < 4000 && checked < 3; seed++) {
      let s = newEuchreGame(seed);
      for (let i = 0; i < 3; i++) s = applyAction(s, { type: 'pass' });
      const bid = layDownBid(euchreView(s, s.dealer));
      if (!bid) continue;
      s = applyAction(s, bid);
      s = applyAction(s, easyAgent.act(euchreView(s, s.dealer), mulberry32(1)));
      expect(s.results[s.results.length - 1]?.laidDown).toBe(true);
      checked++;
    }
    expect(checked).toBe(3);
  });

  it('never calls one it cannot prove', () => {
    for (let seed = 1; seed < 300; seed++) {
      const s = newEuchreGame(seed);
      const bid = layDownBid(euchreView(s, 0));
      if (!bid) continue;
      let t = applyAction(s, bid);
      if (t.phase === 'discard') t = applyAction(t, easyAgent.act(euchreView(t, t.dealer), mulberry32(1)));
      expect(t.results[t.results.length - 1]?.laidDown).toBe(true);
    }
  });
});
