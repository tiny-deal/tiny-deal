// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every game has all five levels (src/ai/types.ts), and Random and Chart,
 * the two new ones, must play whole games to the end at every seat, legally
 * (each engine throws or refuses an illegal action), from many deals.
 */
import { describe, expect, it } from 'vitest';
import * as euchre from '../engine/euchre';
import * as whist from '../engine/germanWhist';
import * as hearts from '../engine/hearts';
import * as nn from '../engine/ninetyNine';
import { mulberry32 } from '../engine/rng';
import * as sn from '../engine/schnapsen';
import { agentFor } from './agents';
import { euchreAgentFor } from './euchre/agent';
import { heartsAgentFor } from './hearts/agent';
import { ninetyNineAgentFor } from './ninetyNine/agent';
import { schnapsenAgentFor } from './schnapsen/agent';
import { APP_LEVELS, appLevel, LEVELS, type Level } from './types';

const SEEDS = [1, 2, 3, 7, 11, 42];

/** Play one whole game: `act` answers for whoever's turn it is. */
function playOut<S extends { phase: string; turn: number }>(state: S, act: (s: S, i: number) => S, limit = 20_000): S {
  let s = state;
  for (let i = 0; s.phase !== 'over'; i++) {
    if (i > limit) throw new Error(`no end in sight at ${s.phase}`);
    const before = s;
    s = act(s, i);
    if (s === before) throw new Error(`the action changed nothing at ${s.phase}`);
  }
  return s;
}

describe.each(['random', 'chart'] as Level[])('%s', (level) => {
  it('plays German Whist to the end', () => {
    for (const seed of SEEDS) {
      const s = playOut(whist.newGame(seed), (st, i) => whist.applyAction(st, { type: 'play', card: agentFor(level).chooseCard(whist.viewFor(st, st.turn), mulberry32(seed + i)) }));
      expect(s.winner).not.toBeNull();
    }
  });
  it('plays Euchre to the end', () => {
    for (const seed of SEEDS) {
      const s = playOut(euchre.newEuchreGame(seed), (st, i) =>
        st.phase === 'handOver' ? euchre.applyAction(st, { type: 'next' }) : euchre.applyAction(st, euchreAgentFor(level).act(euchre.euchreView(st, st.turn), mulberry32(seed + i))),
      );
      expect(s.winner).not.toBeNull();
    }
  });
  it('plays Hearts to the end', () => {
    for (const seed of SEEDS) {
      const s = playOut(hearts.newHeartsGame(seed), (st, i) =>
        st.phase === 'handOver' ? hearts.applyAction(st, { type: 'next' }) : hearts.applyAction(st, heartsAgentFor(level).act(hearts.heartsView(st, st.turn), mulberry32(seed + i))),
      );
      expect(s.winner).not.toBeNull();
    }
  });
  it('plays Ninety-Nine to the end', () => {
    for (const seed of SEEDS) {
      const s = playOut(nn.newNinetyNineGame(seed), (st, i) =>
        st.phase === 'handOver' ? nn.applyAction(st, { type: 'next' }) : nn.applyAction(st, ninetyNineAgentFor(level).act(nn.ninetyNineView(st, st.turn), mulberry32(seed + i))),
      );
      expect(s.winner).not.toBeNull();
    }
  });
  it('plays Schnapsen to the end', () => {
    for (const seed of SEEDS) {
      const s = playOut(sn.newSchnapsenGame(seed), (st, i) =>
        st.phase === 'handOver' ? sn.applyAction(st, { type: 'next' }) : sn.applyAction(st, schnapsenAgentFor(level).act(sn.schnapsenView(st, st.turn), mulberry32(seed + i))),
      );
      expect(s.winner).not.toBeNull();
    }
  });
});

describe('Chart', () => {
  it('is a flow chart: the same spot always gets the same card, whatever the dice', () => {
    const s = hearts.newHeartsGame(5);
    const view = hearts.heartsView(s, s.turn);
    const a = heartsAgentFor('chart').act(view, mulberry32(1));
    const b = heartsAgentFor('chart').act(view, mulberry32(999));
    expect(a).toEqual(b);
  });
  it('passes the high spades first in Hearts', () => {
    let found = false;
    for (let seed = 1; seed < 60 && !found; seed++) {
      const s = hearts.newHeartsGame(seed);
      const hand = s.hands[s.turn];
      if (!hand.includes('QS')) continue;
      const act = heartsAgentFor('chart').act(hearts.heartsView(s, s.turn), mulberry32(1));
      expect(act.type === 'pass' && act.cards.includes('QS')).toBe(true);
      found = true;
    }
    expect(found).toBe(true);
  });
});

describe('levels', () => {
  it('has five agents for the lab and the league, in order', () => {
    expect(LEVELS).toEqual(['easy', 'medium', 'hard', 'random', 'chart']);
  });

  it('offers the app three, which the picker cycles through, in order', () => {
    expect(APP_LEVELS).toEqual(['easy', 'medium', 'hard']);
  });

  it('reads a retired Random or Chart as Medium, and refuses what was never a level', () => {
    expect(appLevel('random')).toBe('medium');
    expect(appLevel('chart')).toBe('medium');
    expect(appLevel('easy')).toBe('easy');
    expect(appLevel('hard')).toBe('hard');
    expect(appLevel('grandmaster')).toBeNull();
    expect(appLevel(3)).toBeNull();
    expect(appLevel(null)).toBeNull();
  });
});

describe('Hard v6, the app\'s Hard (notebook 131)', () => {
  it('without its clock plays exactly as the league\'s frozen solvenow@2/hard4', async () => {
    const { hardSixAgent } = await import('./agents');
    const { championCandidates } = await import('./champions');
    const league = championCandidates()['solvenow@2/hard4']!.agent;
    const six = hardSixAgent();
    for (const seed of [3, 8]) {
      let s = whist.newGame(seed);
      const [ra, rb] = [mulberry32(seed), mulberry32(seed)];
      while (s.phase !== 'over') {
        const v = whist.viewFor(s, s.turn);
        const card = six.chooseCard(v, ra);
        expect(card).toBe(league.chooseCard(v, rb));
        s = whist.playCard(s, card);
      }
    }
  }, 60_000);
});
