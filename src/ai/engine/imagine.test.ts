// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, suitOf, type Suit } from '../../engine/cards';
import { mulberry32 } from '../../engine/rng';
import { dealUnseen } from './imagine';

const NONE = [new Set<Suit>(), new Set<Suit>(), new Set<Suit>(), new Set<Suit>()];

describe('an imagined deal', () => {
  it('deals each seat its count, no card twice, the rest left out', () => {
    const hands = dealUnseen(FULL_DECK, [0, 13, 12, 12], NONE, mulberry32(1));
    expect(hands.map((h) => h.length)).toEqual([0, 13, 12, 12]);
    expect(new Set(hands.flat()).size).toBe(37);
  });
  it('gives no seat a suit it is out of, down to the tightest deal', () => {
    const voids = [new Set<Suit>(), new Set<Suit>(['S', 'H']), new Set<Suit>(['S']), new Set<Suit>()];
    const unseen = FULL_DECK.filter((c) => 'AKQ'.includes(c[0]!));
    for (let seed = 0; seed < 200; seed++) {
      const hands = dealUnseen(unseen, [0, 4, 4, 4], voids, mulberry32(seed));
      hands.forEach((h, seat) => h.forEach((c) => expect(voids[seat]!.has(suitOf(c))).toBe(false)));
    }
  });
  it('lets go of what was shown rather than fail, when nothing fits', () => {
    const all = new Set<Suit>(['S', 'H', 'D', 'C']);
    expect(dealUnseen(FULL_DECK.slice(0, 4), [2, 2], [all, all], mulberry32(1)).map((h) => h.length)).toEqual([2, 2]);
  });
});
