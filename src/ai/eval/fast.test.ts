// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, SUITS, type Card } from '../../engine/cards';
import type { PlayerId } from '../../engine/germanWhist';
import { mulberry32, shuffle } from '../../engine/rng';
import { fastCountLogOdds } from './fast';
import { COUNT_WEIGHTS } from './model';
import { features, type Table } from './static';

/** The readable definition: a weighted sum over `features`. */
const slow = (t: Table, me: PlayerId, w: Record<string, number>) => {
  const f = features(t, me);
  let x = 0;
  for (const k in w) x += w[k]! * (f[k] ?? 0);
  return x;
};

describe('the fast card count', () => {
  it('equals the readable count on thousands of random positions, both seats, with and without a stock', () => {
    const rng = mulberry32(42);
    // Arbitrary weights too, so no feature can hide behind a zero.
    const odd = Object.fromEntries(Object.keys(COUNT_WEIGHTS).map((k, i) => [k, Math.sin(i + 1) * 3]));
    for (let i = 0; i < 3000; i++) {
      const deck = shuffle(FULL_DECK, rng) as Card[];
      const n = 1 + Math.floor(rng() * 13);
      const stock = Math.floor(rng() * 14) * 2;
      const t: Table = { hands: [deck.slice(0, n), deck.slice(13, 13 + n)], trump: SUITS[i % 4]!, leader: (i & 1) as PlayerId, others: deck.slice(26, 26 + stock) };
      for (const me of [0, 1] as PlayerId[])
        for (const w of [COUNT_WEIGHTS, odd]) expect(fastCountLogOdds(t, me, w)).toBeCloseTo(slow(t, me, w), 9);
    }
  });
});
