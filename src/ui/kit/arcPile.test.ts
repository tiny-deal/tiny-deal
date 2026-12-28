// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The trick's pile (arcPile.ts) keeps its two promises, for every leader and any trick's jitter: no card covers the
 * index of a card played before it, and every card lies inside the room the table reserves for the pile (rule 1).
 */
import { describe, expect, it } from 'vitest';
import { seatsAt, type Seat } from '../../engine/ohSht';
import { JITTER, KEEP_OUT, PILES, pileSpot, ROOM, trickKey, type Spot } from './arcPile';

const turn = (px: number, py: number, deg: number): [number, number] => {
  const t = (deg * Math.PI) / 180;
  return [px * Math.cos(t) - py * Math.sin(t), px * Math.sin(t) + py * Math.cos(t)];
};
const at = (c: Spot, [px, py]: readonly [number, number]): [number, number] => {
  const [a, b] = turn(px, py, c.r);
  return [c.x + a, c.y + b];
};
/** A point is under a card (1 × 1.4, centred on its spot) if it is inside it. */
const under = (c: Spot, [wx, wy]: [number, number]) => {
  const [lx, ly] = turn(wx - c.x, wy - c.y, -c.r);
  return Math.abs(lx) < 0.5 && Math.abs(ly) < 0.7;
};
/** The index: rank and suit, the card's top-left (measured on the app's cards: 0.05 to 0.42 across, 0.05 to 0.72 down). */
const INDEX: [number, number][] = [];
for (let i = 0; i <= 6; i++) for (let j = 0; j <= 8; j++) INDEX.push([-0.5 + 0.05 + (0.37 * i) / 6, -0.7 + 0.05 + (0.67 * j) / 8]);
const CORNERS: [number, number][] = [[-0.5, -0.7], [0.5, -0.7], [0.5, 0.7], [-0.5, 0.7], [0, -0.7], [0, 0.7], [-0.5, 0], [0.5, 0]];
describe.each([4, 5, 6])('the trick’s pile, %i at the table', (n) => {
  const SEATS = seatsAt(n);

  it('never hides the index of a card under a later one, whoever leads, whatever the trick’s jitter', () => {
    const wrong: string[] = [];
    for (const leader of SEATS) {
      const order = SEATS.map((k) => ((leader + k) % n) as Seat);
      for (let trick = 0; trick < 400; trick++) {
        const key = trickKey(12345 + trick * 7919, trick % 19, trick % 10);
        const spots = order.map((s) => pileSpot(n, leader, s, key));
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          if (INDEX.some((p) => under(spots[j]!, at(spots[i]!, p)))) wrong.push(`leader ${leader}: seat ${order[j]} on seat ${order[i]}'s index`);
        }
      }
    }
    expect([...new Set(wrong)]).toEqual([]);
  });

  it('lies inside the room the table reserves for it, clear of the columns’ feet, your tricks and your deck', () => {
    // The card's edge, densely: a corner alone can miss a keep-out the edge runs through.
    const edge: [number, number][] = [];
    for (let i = 0; i <= 10; i++) edge.push([-0.5 + i / 10, -0.7], [-0.5 + i / 10, 0.7]);
    for (let j = 0; j <= 14; j++) edge.push([-0.5, -0.7 + j / 10], [0.5, -0.7 + j / 10]);
    const wrong: string[] = [];
    for (const leader of SEATS) for (let trick = 0; trick < 200; trick++) for (const s of SEATS) {
      const c = pileSpot(n, leader, s, trickKey(trick * 104729, trick % 19, trick % 10));
      for (const q of [...CORNERS, ...edge]) {
        const [x, y] = at(c, q);
        if (y < ROOM.top || y > ROOM.bottom || x < ROOM.left || x > ROOM.right) wrong.push(`leader ${leader}, seat ${s} leaves the room at (${x.toFixed(2)}, ${y.toFixed(2)})`);
        for (const [name, k] of Object.entries(KEEP_OUT)) {
          if (x > k.x0 && x < k.x1 && y > k.y0 && y < k.y1) wrong.push(`leader ${leader}, seat ${s} reaches ${name} at (${x.toFixed(2)}, ${y.toFixed(2)})`);
        }
      }
    }
    expect([...new Set(wrong)].slice(0, 5)).toEqual([]);
  });

  it('lays each card toward its player: yours below the middle, the others above it, left to right as they sit', () => {
    for (const leader of SEATS) {
      const p = PILES[n]![leader]!;
      expect(p).toHaveLength(n);
      expect(p[0]![1]).toBeGreaterThan(0.4);
      for (const s of SEATS.slice(2, -1)) expect(p[s]![1]).toBeLessThan(n === 6 ? 0.1 : -0.2);
      for (const s of SEATS.slice(2)) expect(p[s - 1]![0]).toBeLessThan(p[s]![0]);
    }
  });

  it('is the same pile on every screen, and a different jitter from trick to trick', () => {
    expect(pileSpot(n, 2, 3, 99)).toEqual(pileSpot(n, 2, 3, 99));
    expect(pileSpot(n, 2, 3, 99)).not.toEqual(pileSpot(n, 2, 3, 100));
    const s = pileSpot(n, 2, 3, 99);
    const [x, y, r] = PILES[n]![2]![3]!;
    expect(Math.abs(s.x - x)).toBeLessThanOrEqual(JITTER.move);
    expect(Math.abs(s.y - y)).toBeLessThanOrEqual(JITTER.move);
    expect(Math.abs(s.r - r)).toBeLessThanOrEqual(JITTER.turn);
  });
});
