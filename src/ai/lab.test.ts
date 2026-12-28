// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { legalPlaysFromView, newGame, playCard, viewFor } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';
import { LAB_KEYS, WHIST_LAB_KEYS } from '../rooms/protocol';
import { heuristicChoice } from './heuristic';
import { searchTree } from './ismcts';
import { labAgent, labOpponent } from './lab';
import { distinctCards } from './sampling';
import { LAB_LABEL } from './types';

describe('the lab opponents', () => {
  it('draws each of the five by seed, about equally, and the same one for the same seed', () => {
    const counts = new Map<string, number>();
    for (let seed = 1; seed <= 5000; seed++) counts.set(labOpponent(seed), (counts.get(labOpponent(seed)) ?? 0) + 1);
    expect([...counts.keys()].sort()).toEqual([...WHIST_LAB_KEYS].sort());
    for (const n of counts.values()) expect(n).toBeGreaterThan(850);
    expect(labOpponent(123456)).toBe(labOpponent(123456));
  });

  it('names every one', () => {
    for (const k of LAB_KEYS) expect(LAB_LABEL[k]).toBeTruthy();
  });

  it('each plays a legal card while building and in the scoring phase', () => {
    // The network Hard (gsearch@2XL+d1) loads its network in the worker; the league holds it to its fingerprint.
    for (const k of WHIST_LAB_KEYS) {
      if (k === 'gsearch@2XL+d1') continue;
      const agent = labAgent(k);
      let s = newGame(17, 0);
      // Two building moves, then the rest by Medium to reach the scoring phase.
      for (let ply = 0; ply < 2; ply++) {
        const v = viewFor(s, s.turn);
        const c = agent.chooseCard(v, mulberry32(ply));
        expect(legalPlaysFromView(v)).toContain(c);
        s = playCard(s, c);
      }
      while (s.phase === 'build') s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
      const v = viewFor(s, s.turn);
      expect(legalPlaysFromView(v)).toContain(agent.chooseCard(v, mulberry32(9)));
    }
    // The searching engines think for real: up to a few seconds each.
  }, 60_000);
});

describe("Ninety-Nine's lab opponent", () => {
  it('is the newest Hard (hard@3) in every game; Hard v2, its fallback, plays a whole match legally', async () => {
    const { labOpponentFor } = await import('./labDraw');
    const { hardTwoNinetyNine } = await import('./ninetyNine/agent');
    const nn = await import('../engine/ninetyNine');
    for (const seed of [1, 2, 3]) expect(labOpponentFor('ninety-nine', seed)).toBe('hard@3');
    expect(labOpponentFor('hearts', 1)).toBeNull();
    let s = nn.newNinetyNineGame(5, 1);
    for (let n = 0; s.phase !== 'over' && n < 2000; n++) {
      s = s.phase === 'handOver' ? nn.applyAction(s, { type: 'next' }) : nn.applyAction(s, hardTwoNinetyNine.act(nn.ninetyNineView(s, s.turn), mulberry32(n)));
    }
    expect(s.phase).toBe('over');
  }, 120_000);
});

describe('ISMCTS on a clock', () => {
  it('stops soon after the fewest passes it chooses from, when its time is up', () => {
    const v = viewFor(newGame(3, 0), 0);
    const cands = distinctCards(v, legalPlaysFromView(v), heuristicChoice(v));
    const passes = (t: Map<string, { n: number }>) => [...t.values()].reduce((a, x) => a + x.n, 0);
    const timed = searchTree(v, mulberry32(1), { iterations: 2000, c: 0.7, timeLimitMs: 0 }, cands);
    expect(passes(timed)).toBeGreaterThanOrEqual(200);
    expect(passes(timed)).toBeLessThanOrEqual(216);
    // Without a clock it runs every pass it is given.
    expect(passes(searchTree(v, mulberry32(1), { iterations: 400, c: 0.7 }, cands))).toBe(400);
  });
});
