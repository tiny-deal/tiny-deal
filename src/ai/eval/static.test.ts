// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Card } from '../../engine/cards';
import { contextPrice, features, higherAgainst, priceSum, richFeatures, type Table } from './static';
import { cardValue } from '../knowledge';

const hand = (s: string) => s.split(' ') as Card[];

describe('the evaluation lab: higher cards against', () => {
  // Spades trump. Mine: 7-8-9-J of hearts; theirs hold the K♥, nothing between my cards.
  const t: Table = { hands: [hand('7H 8H 9H JH AS 2S 3C 4C 5C 6C 7C 8C 9C'), hand('KH 3H TS QS KS 2D 3D 4D 5D 6D 7D 8D 9D')], trump: 'S', leader: 0 };
  const mine = new Set(t.hands[0]);

  it('clumps a run with none of the opponent\'s cards between: 7-8-9-J all have one card against', () => {
    expect(['7H', '8H', '9H', 'JH'].map((c) => higherAgainst(c as Card, mine, t))).toEqual([1, 1, 1, 1]);
  });

  it('counts only live cards: with A K Q J of trumps gone, the 10 has nothing against it, as the ace had', () => {
    const late: Table = { hands: [hand('TS 2H'), hand('9S 3H')], trump: 'S', leader: 0 };
    expect(higherAgainst('TS', new Set(late.hands[0]), late)).toBe(0);
    // A stock card still to come counts against it.
    expect(higherAgainst('TS', new Set(late.hands[0]), { ...late, others: ['KS'] })).toBe(1);
  });

  it('features are mine minus theirs, and the context price favours the side with fewer cards against', () => {
    const f = features(t, 0);
    expect(f.trumps).toBe(2 - 3);
    expect(features(t, 1).trumps).toBe(1);
    const swapped: Table = { ...t, hands: [t.hands[1], t.hands[0]] };
    expect(contextPrice(t, 0)).toBe(-contextPrice(swapped, 0));
    expect(priceSum(cardValue)(t, 0)).toBeCloseTo(-priceSum(cardValue)(t, 1), 9);
  });
});

describe('the evaluation lab: rich features', () => {
  // Spades trump. Mine: six low trumps and a void in diamonds; theirs: the A K Q J of trumps.
  const t: Table = { hands: [hand('2S 3S 4S 5S 6S 7S 2H 3H 4H 2C 3C 4C 5C'), hand('AS KS QS JS AH KH AD KD QD AC KC QC JC')], trump: 'S', leader: 0 };

  it('prices trumps beyond four and six apart, and ruffing voids only with a trump', () => {
    const f = richFeatures(t, 0);
    expect(f.trumps).toBe(2);
    expect(f.trumps4).toBe(2);
    expect(f.trumps6).toBe(0);
    expect(f.ruffVoids).toBe(1);
    const noTrumps: Table = { ...t, hands: [hand('2H 3H 4H 2C 3C 4C 5C 6C 7C 8C 9C TC JC'), t.hands[1]] };
    expect(richFeatures(noTrumps, 0).ruffVoids).toBe(0 - 0);
  });

  it('counts the top trumps, and whether they alone draw every opposing trump', () => {
    const f = richFeatures(t, 1);
    // Their four trumps outrank all six of mine, but four cannot draw six.
    expect(f.topTrumps).toBe(4);
    expect(f.draws).toBe(0);
    const short: Table = { ...t, hands: [hand('2S 3S 2H 3H 4H 2C 3C 4C 5C 6C 7C 8C 9C'), t.hands[1]] };
    expect(richFeatures(short, 1).draws).toBe(1);
    expect(richFeatures(short, 0).draws).toBe(-1);
  });
});
