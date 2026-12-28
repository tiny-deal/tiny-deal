// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { applyAction, heartsView, legalCards, newHeartsGame, type HeartsState, type Seat } from '../../engine/hearts';
import { mulberry32 } from '../../engine/rng';
import { heartsBrain } from './brain';
import { engineFromFile } from './engineFile';
import { HEARTS } from './knobs';

const engine = engineFromFile('hnet-4');
const at = (level: 'easy' | 'medium' | 'hard') => heartsBrain(level, engine, { ...HEARTS.presets[level]!, deals: 8 });

describe("Hearts' engine", () => {
  for (const level of ['easy', 'medium', 'hard'] as const)
    it(`${level} plays whole legal hands, by either J♦ rule and at any target`, () => {
      const player = at(level);
      for (const [seed, jack, to] of [[1, true, 50], [2, false, 200]] as const) {
        const rng = mulberry32(seed);
        let s = newHeartsGame(seed, 3, { jack, to });
        // Four hands: every pass direction and the hold.
        while (s.results.length < 4 && s.phase !== 'over') s = applyAction(s, player.act(heartsView(s, s.turn), rng)); // throws on an illegal one
        expect(s.results.length).toBeGreaterThan(0);
      }
    });

  it('answers the same to the same position and stream', () => {
    const s = playTo(5, 20);
    const v = heartsView(s, s.turn);
    expect(at('medium').act(v, mulberry32(3))).toEqual(at('medium').act(v, mulberry32(3)));
  });

  it('weighs only the legal cards', () => {
    const s = playTo(6, 17);
    const e = engine();
    expect([...e.begin(heartsView(s, s.turn), 1)].sort()).toEqual([...legalCards(s, s.turn)].sort());
    expect(e.imagine(8, 4)).toBe(8);
    expect(e.points().every((p) => p >= -10 && p <= 26)).toBe(true);
  });

  it('works a sure moon out: Lori led the J♣ into a Q♣ it had passed on, with the moon in its hand (2026-12-28)', () => {
    const s = lori();
    const v = heartsView(s, 0);
    expect(v.hand).toEqual(['6H', '5H', 'JC']);
    for (let seed = 0; seed < 5; seed++) expect(['6H', '5H']).toContain((at('hard').act(v, mulberry32(seed)) as { card: string }).card);
  });
});

/** A game played on by its first legal cards for `cards` cards. */
function playTo(seed: number, cards: number): HeartsState {
  let s = newHeartsGame(seed);
  while (s.phase === 'pass') s = applyAction(s, { type: 'pass', cards: s.hands[s.turn].slice(0, 3) });
  for (let i = 0; i < cards || legalCards(s, s.turn).length < 2; i++) s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
  return s;
}

/** The last three tricks of that hand: Lori at seat 0 holds every point so far. */
function lori(): HeartsState {
  const trick = (leader: Seat, cards: string[], winner: Seat) => ({ leader, plays: cards.map((card, i) => ({ seat: ((leader + i) % 4) as Seat, card })), winner, points: 0 });
  const tricks = [
    trick(2, ['2C', '9D', 'TC', 'AC'], 1), trick(1, ['JS', '9S', '8S', 'KS'], 0), trick(0, ['TS', '7S', '6S', '4S'], 0), trick(0, ['AS', '3S', '8H', 'QS'], 0),
    trick(0, ['KC', '9C', '4C', 'QH'], 0), trick(0, ['5S', 'TH', '5D', '7H'], 0), trick(0, ['AH', '9H', '2D', '8D'], 0), trick(0, ['KH', '4H', '5C', '7D'], 0),
    trick(0, ['2S', '8C', 'TD', '4D'], 0), trick(0, ['JH', '2H', '6D', '3D'], 0),
  ];
  const taken = [0, 1, 2, 3].map((s) => tricks.filter((t) => t.winner === s).flatMap((t) => t.plays.map((p) => p.card)));
  return {
    ...newHeartsGame(1),
    handIndex: 2, dealer: 0, phase: 'play', direction: 'across', score: [8, 2, 2, 20], heartsBroken: true, leader: 0, turn: 0, trick: [], tricks, taken,
    hands: [['6H', '5H', 'JC'], ['3H', '6C', '3C'], ['AD', 'QC', '7C'], ['KD', 'QD', 'JD']],
    sent: [['6D', '5D', 'QC'], ['KD', '4D', 'QH'], ['KH', 'AH', 'JH'], ['AC', '6C', 'TH']],
    received: [['KH', 'AH', 'JH'], ['AC', '6C', 'TH'], ['6D', '5D', 'QC'], ['KD', '4D', 'QH']],
  } as unknown as HeartsState;
}
