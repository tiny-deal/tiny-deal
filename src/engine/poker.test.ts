// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Card } from './cards';
import { bestFive, categoryOf, compareRows, FLUSH, FULL_HOUSE, handName, PAIR, QUADS, rowCaption, rowHands, decidingCards, STRAIGHT, STRAIGHT_FLUSH, TRIPS, TWO_PAIR, HIGH_CARD } from './poker';

const row = (s: string) => s.split(' ') as Card[];
const name = (s: string) => handName(bestFive(row(s))!.value);
const cmp = (a: string, b: string) => Math.sign(compareRows(row(a), row(b)));

describe('poker hands with wild twos', () => {
  it('names every category', () => {
    expect(name('AS KS QS JS TS')).toBe('Royal flush');
    expect(name('9H 8H 7H 6H 5H')).toBe('Straight flush, 9 high');
    expect(name('QS QH QD QC 7S')).toBe('Four queens');
    expect(name('KS KH KD 7C 7S')).toBe('Kings full of 7s');
    expect(name('AD 9D 7D 5D 3D')).toBe('Flush, ace high');
    expect(name('9S 8H 7D 6C 5S')).toBe('Straight, 9 high');
    expect(name('AS 3H 4D 5C 2S')).toBe('Straight, 5 high');
    expect(name('9S 9H 9D KC 4S')).toBe('Three 9s');
    expect(name('KS KH 7D 7C 4S')).toBe('Kings and 7s');
    expect(name('9S 9H')).toBe('Pair of 9s');
    expect(name('AS KH QD JC')).toBe('Ace high');
  });

  it('counts missing cards as blanks: 5-5 loses to 5-5-3, A-K-Q-J loses to 5-5', () => {
    expect(cmp('5S 5H 3D', '5C 5D')).toBe(1);
    expect(cmp('5S 5H', 'AS KH QD JC')).toBe(1);
    expect(cmp('5S 5H', '5C 5D')).toBe(0);
  });

  it('needs five real cards for a straight or a flush', () => {
    expect(categoryOf(bestFive(row('AS KS QS JS'))!.value)).toBe(HIGH_CARD);
    expect(categoryOf(bestFive(row('9S 8H 7D 6C'))!.value)).toBe(HIGH_CARD);
  });

  it('makes a wild two the best card it can be, never one the hand already holds', () => {
    expect(name('2S')).toBe('Ace high');
    expect(name('2S 2H')).toBe('Pair of aces');
    expect(name('KS 2H')).toBe('Pair of kings');
    expect(name('QS QH 2D')).toBe('Three queens');
    expect(name('2S 2H 2D 2C 2S'.split(' ').slice(0, 4).join(' '))).toBe('Four aces');
    expect(name('9H 8H 6H 5H 2C')).toBe('Straight flush, 9 high');
    // A flush holds one ace: the wild card is the king.
    expect(bestFive(row('AH 9H 7H 5H 2C'))!.value).toBeGreaterThan(bestFive(row('KH 9H 7H 5H 4H'))!.value);
    expect(name('AH 9H 7H 5H 2C')).toBe('Flush, ace high');
    expect(categoryOf(bestFive(row('AH 9H 7H 5H 2C'))!.value)).toBe(FLUSH);
    // Four aces and a wild kicker: the kicker is a king, not a fifth ace.
    expect(bestFive(row('AS AH AD AC 2C'))!.value).toBe(bestFive(row('AS AH AD AC KC'))!.value);
  });

  it('keeps wild cards back where a natural card does as well', () => {
    const f = bestFive(row('KS KH KD 7C 7S 2D'))!;
    expect(categoryOf(f.value)).toBe(QUADS);
    const g = bestFive(row('AS KS QS JS TS 2D'))!;
    expect(categoryOf(g.value)).toBe(STRAIGHT_FLUSH);
    expect(g.used).not.toContain('2D');
  });

  it('breaks a tie with the cards left over (the rules’ first example)', () => {
    // A: K K K Q 8 5; B: K Q 8 2 2. Both three kings, Q 8; A's extra 5 beats B's nothing.
    expect(cmp('KS KH KD QC 8S 5H', 'KC QD 8H 2S 2H')).toBe(1);
    expect(name('KC QD 8H 2S 2H')).toBe('Three kings');
  });

  // The write-up's own B (K Q Q J 2 2 2) is four kings: K and three wild twos. With a 9 for the K, it is the tie meant.
  it('the rules’ second example: four queens and an ace each; A’s pair of 7s beats B’s J 9', () => {
    const a = 'AS QS QH QD 7C 7H 2D';
    expect(name('KS QC QH JD 2S 2H 2C')).toBe('Four kings');
    const b = '9S QC QH JD 2S 2H 2C';
    expect(name(a)).toBe('Four queens');
    expect(name(b)).toBe('Four queens');
    expect(bestFive(row(a))!.value).toBe(bestFive(row(b))!.value);
    expect(cmp(a, b)).toBe(1);
    expect(rowHands(row(a)).map((h) => handName(h.value))).toEqual(['Four queens', 'Pair of 7s']);
  });

  it('orders the categories', () => {
    const order = ['AS', '9S 9H', '9S 9H 4D 4C', '9S 9H 9D', '9S 8H 7D 6C 5S', 'AD 9D 7D 5D 3D', '9S 9H 9D 4C 4S', '9S 9H 9D 9C', '9H 8H 7H 6H 5H'];
    const cats = order.map((r) => categoryOf(bestFive(row(r))!.value));
    expect(cats).toEqual([HIGH_CARD, PAIR, TWO_PAIR, TRIPS, STRAIGHT, FLUSH, FULL_HOUSE, QUADS, STRAIGHT_FLUSH]);
    for (let i = 1; i < order.length; i++) expect(cmp(order[i]!, order[i - 1]!)).toBe(1);
  });

  it('says what decides between rows of the same name', () => {
    expect(rowCaption(row('5S 5H 3D'), row('5C 5D'))).toBe('Pair of 5s, 3 kicker');
    expect(rowCaption(row('5C 5D'), row('5S 5H 3D'))).toBe('Pair of 5s');
    expect(rowCaption(row('KS KH KD QC 8S 5H'), row('KC QD 8H 2S 2H'))).toBe('Three kings + 5 high');
    expect(rowCaption(row('9S'), row('5S 5H'))).toBe('9 high');
  });
});

describe('the cards that show a row’s hand against the other', () => {
  const same = (a: readonly string[], b: readonly string[]) => expect([...a].sort()).toEqual([...b].sort());
  it('a pair against a lesser hand is the pair alone', () => {
    same(decidingCards(['9H', '9S', 'AD', 'KC', '4D', '3C'], ['AS', 'KH', 'QD', 'JC', '7S', '6H']), ['9H', '9S']);
  });
  it('a pair against the same pair adds kickers down to the one that decides', () => {
    same(decidingCards(['9H', '9S', 'AD', 'KC', '4D', '3C'], ['9D', '9C', 'AH', 'QC', '5D', '3H']), ['9H', '9S', 'AD', 'KC']);
  });
  it('ace high against a pair is the ace', () => {
    same(decidingCards(['AH', 'JS', '8D', '6C', '5D', '3C'], ['9D', '9C']), ['AH']);
  });
  it('a straight, a flush or a full house is all five', () => {
    same(decidingCards(['9H', 'TS', 'JD', 'QC', 'KD', '3C'], ['9D', '9C']), ['9H', 'TS', 'JD', 'QC', 'KD']);
  });
  it('a wild two counts as the card it stands for', () => {
    // The two makes a pair of aces, the best pair it can.
    same(decidingCards(['9H', '2S', 'AD', 'KC', '4D', '3C'], ['8D', '8C', 'AH']), ['AD', '2S']);
  });
  it('the last kicker deciding shows all five', () => {
    same(decidingCards(['9H', '9S', 'AD', 'KC', '4D', '3C'], ['9D', '9C', 'AH', 'KS', '4H', '5H']), ['9H', '9S', 'AD', 'KC', '4D']);
  });
});
