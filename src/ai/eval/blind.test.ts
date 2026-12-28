// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { suitOf, type Card } from '../../engine/cards';
import { newGame, playCard, viewFor, type PlayerId } from '../../engine/germanWhist';
import { mulberry32, shuffle } from '../../engine/rng';
import { heuristicChoice } from '../heuristic';
import { blindLogOdds, blindOf } from './blind';
import { fastCountLogOdds } from './fast';
import { COUNT_WEIGHTS } from './model';

describe('BlindCount', () => {
  it("is the card count averaged over every way the unseen cards could lie (all but the longest suit)", () => {
    const w = { ...COUNT_WEIGHTS, longest: 0 };
    const rng = mulberry32(5);
    let checked = 0;
    for (let g = 0; g < 6; g++) {
      let s = newGame(600 + g, (g & 1) as PlayerId);
      while (s.phase === 'build') {
        if (s.trick.length === 0 && s.tricks.length % 3 === 1) {
          const v = viewFor(s, s.turn);
          const b = blindOf(v);
          const pool = b.unseen.filter((c) => !b.barred.includes(suitOf(c)));
          const barredUnseen = b.unseen.filter((c) => b.barred.includes(suitOf(c)));
          let sum = 0;
          let sq = 0;
          const n = 4000;
          for (let i = 0; i < n; i++) {
            const deal = shuffle(pool, rng) as Card[];
            const hidden = deal.slice(0, b.unknown);
            const theirs = [...b.theirs, ...hidden];
            const hands: [Card[], Card[]] = b.me === 0 ? [[...b.mine], theirs] : [theirs, [...b.mine]];
            const x = fastCountLogOdds({ hands, trump: b.trump, leader: b.leader, others: [...b.stock, ...deal.slice(b.unknown), ...barredUnseen] }, b.me, w);
            sum += x;
            sq += x * x;
          }
          // Within four standard errors of the sampled mean.
          const mean = sum / n;
          const se = Math.sqrt((sq / n - mean * mean) / n);
          expect(Math.abs(blindLogOdds(b, w) - mean)).toBeLessThan(4 * se + 1e-9);
          checked++;
        }
        s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
      }
    }
    expect(checked).toBeGreaterThan(12);
  });

  it('keeps the cards of a suit the opponent has shown void in out of their hand', () => {
    const w = { ...COUNT_WEIGHTS, longest: 0 };
    const rng = mulberry32(9);
    const hand = (x: string) => x.split(' ') as Card[];
    const b = {
      me: 0 as PlayerId, trump: 'S' as const, leader: 0 as PlayerId,
      mine: hand('AS 9S 4S KH 7H 3H QD 8D 2D AC 6C 5C 3C'),
      theirs: hand('JS'),
      unseen: hand('KS QS TS 8S 7S AH QH JH TH 9H AD KD JD TD 9D KC QC JC TC 9C'),
      unknown: 8,
      stock: hand('2S'),
      barred: ['H' as const],
    };
    const pool = b.unseen.filter((c) => suitOf(c) !== 'H');
    const hearts = b.unseen.filter((c) => suitOf(c) === 'H');
    let sum = 0;
    let sq = 0;
    const n = 6000;
    for (let i = 0; i < n; i++) {
      const deal = shuffle(pool, rng) as Card[];
      const x = fastCountLogOdds({ hands: [[...b.mine], [...b.theirs, ...deal.slice(0, b.unknown)]], trump: 'S', leader: 0, others: [...b.stock, ...deal.slice(b.unknown), ...hearts] }, 0, w);
      sum += x;
      sq += x * x;
    }
    const mean = sum / n;
    const se = Math.sqrt((sq / n - mean * mean) / n);
    expect(Math.abs(blindLogOdds(b, w) - mean)).toBeLessThan(4 * se + 1e-9);
  });
});
