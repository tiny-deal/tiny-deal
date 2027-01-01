// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Card } from '../../engine/cards';
import { applyAction, bothOwe, HANDS_TO_WIN, legalActions, mayConcede, newOceansGame, oceansView, other, type OceansState, type Seat } from '../../engine/oceans';
import { mulberry32 } from '../../engine/rng';
import { oceansAgentFor } from './agent';
import { winChance } from './brain';
import { oceansBrain, type OceansAgent } from './player';

const hard = oceansAgentFor('hard');

/** A hand under way: seat 0, behind, has `mine`; `cards` are how many each deck has left (all of them, unless told). */
function spot(mine: Card[], theirs: Card[], score: [number, number] = [0, 0], cards: [number, number] = [52, 52], wild: 'twos' | 'none' = 'twos'): OceansState {
  const base = newOceansGame(4, 0, { wild });
  const left = (seat: Seat, row: Card[]) => base.decks[seat].filter((c) => !row.includes(c)).slice(0, cards[seat]);
  return { ...base, phase: 'play', turn: 0, score, rows: [mine, theirs], decks: [left(0, mine), left(1, theirs)] };
}
const choice = (s: OceansState) => hard.act(oceansView(s, 0), mulberry32(1)).type;

function play(seed: number, agents: readonly [OceansAgent, OceansAgent]): OceansState {
  const rng = mulberry32(seed);
  let s = newOceansGame(seed);
  while (s.phase !== 'over') s = applyAction(s, bothOwe(s.phase) ? { type: 'flip' } : agents[s.turn].act(oceansView(s, s.turn), rng));
  return s;
}

describe('Ocean’s Eleven’s levels', () => {
  it('every level plays whole games within the rules, with twos wild or nothing', () => {
    for (const level of ['easy', 'medium', 'hard', 'random', 'chart'] as const)
      for (const wild of ['twos', 'none'] as const) {
        const rng = mulberry32(7);
        let s = newOceansGame(7, 0, { wild });
        while (s.phase !== 'over') {
          const a = oceansAgentFor(level).act(oceansView(s, s.turn), rng);
          expect(legalActions(s, s.turn)).toContain(a.type);
          s = applyAction(s, a);
        }
      }
  }, 60_000);

  it('Hard concedes a hopeless hand, and draws when one card would very likely do', () => {
    expect(choice(spot(['3C'], ['AS', 'KS', 'QS', 'JS', 'TS']))).toBe('concede');
    expect(choice(spot(['9C'], ['TD']))).toBe('deal');
  });

  it('Hard does not back down from a pair, or from two pair when it has one', () => {
    for (const wild of ['twos', 'none'] as const) {
      expect(choice(spot(['8C', '8D'], ['9S', '9H'], [0, 0], [52, 52], wild))).toBe('deal');
      expect(choice(spot(['KC', 'KD', '7S'], ['5S', '5H', '4S', '4D'], [0, 0], [52, 52], wild))).toBe('deal');
      expect(choice(spot(['KC', '7D', '9S'], ['5S', '5H'], [0, 2], [49, 44], wild))).toBe('deal');
    }
  });

  it('beats a player who only ever draws, and hands hands back once five up', () => {
    // What beat the levels the game was released with: Medium won 50% against it (docs/notebook.md, 208).
    const flipper: OceansAgent = { name: 'flipper', act: (v) => ({ type: mayConcede(v) && v.score[v.seat] === HANDS_TO_WIN - 1 ? 'concede' : 'deal' }) };
    let won = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const me = (seed % 2) as Seat;
      if (play(seed, me === 0 ? [hard, flipper] : [flipper, hard]).winner === me) won++;
    }
    expect(won).toBeGreaterThanOrEqual(10);
  }, 60_000);

  it('knows that a lead bought with too many cards is a losing one', () => {
    const brain = oceansBrain('twos');
    const lead = (mine: number, theirs: number): OceansState => ({ ...spot([], [], [5, 0], [mine, theirs]), phase: 'handOver' });
    expect(winChance(brain, lead(15, 40), 0)).toBeLessThan(0.15);
    expect(winChance(brain, lead(35, 40), 0)).toBeGreaterThan(0.85);
  });

  it('gives the two seats chances that add to one', () => {
    for (const s of [spot(['8C', '8D'], ['9S', '9H']), { ...spot(['8C'], ['8H']), phase: 'flip' as const }, { ...spot([], [], [3, 1], [30, 40]), phase: 'handOver' as const }])
      expect(winChance(oceansBrain('twos'), s, 0) + winChance(oceansBrain('twos'), s, other(0))).toBeCloseTo(1, 6);
  });
});
