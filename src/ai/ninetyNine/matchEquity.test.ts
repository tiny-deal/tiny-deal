// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { buildMatchTable, equityAt } from './matchEquity';
import { mulberry32 } from '../../engine/rng';

/** Deals like a real one's: nine tricks shared out, a bonus for a seat or two, now and then a premium. */
function sampleDeals(n: number, seed: number): number[] {
  const rng = mulberry32(seed);
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const t0 = Math.floor(rng() * 6), t1 = Math.floor(rng() * (10 - t0)), t2 = 9 - t0 - t1;
    const made = [rng() < 0.4, rng() < 0.4, rng() < 0.4];
    const count = made.filter(Boolean).length;
    const bonus = count === 1 ? 30 : count === 2 ? 20 : count === 3 ? 10 : 0;
    out.push(t0 + (made[0] ? bonus : 0), t1 + (made[1] ? bonus : 0), t2 + (made[2] ? bonus : 0));
  }
  return out;
}

describe('match equity', () => {
  const table = buildMatchTable(sampleDeals(300, 1), 10);

  it('is a third for each seat from nothing, and shares sum to one', () => {
    expect(equityAt(table, 0, 0, 0)).toBeCloseTo(1 / 3, 1);
    for (const [a, b, c] of [[0, 0, 0], [40, 10, 70], [90, 20, 50], [30, 30, 30]] as const) {
      const sum = equityAt(table, a, b, c) + equityAt(table, b, c, a) + equityAt(table, c, a, b);
      expect(sum).toBeCloseTo(1, 1);
    }
  });

  it('settles a finished match, a shared top shared', () => {
    expect(equityAt(table, 104, 90, 99)).toBe(1);
    expect(equityAt(table, 90, 104, 99)).toBe(0);
    expect(equityAt(table, 110, 110, 20)).toBe(0.5);
  });

  it('rises with the seat’s own total and falls with the others’', () => {
    expect(equityAt(table, 80, 40, 40)).toBeGreaterThan(equityAt(table, 40, 40, 40));
    expect(equityAt(table, 40, 80, 40)).toBeLessThan(equityAt(table, 40, 40, 40));
  });
});
