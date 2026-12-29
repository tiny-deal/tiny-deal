// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { LEAGUES } from './roster';
import { scoreOf } from './stats';
import { ANCHOR_ELO, fit, meetingOf, pickPlayers, placePeople, STRENGTH, t975, worth, type Meeting } from './strength';

const met = (a: string, b: string, elo: number, se = 20): Meeting => ({ a, b, elo, se, pairs: 100, on: '2026-12-28' });

describe('the strength scale', () => {
  it('names agents every game’s league has, the anchor among its first levels', () => {
    for (const [game, s] of Object.entries(STRENGTH)) {
      const has = Object.keys(LEAGUES[game]!.agents);
      for (const l of s.levels) expect(has, game).toEqual(expect.arrayContaining([l.easy, l.medium, l.hard]));
      for (const o of s.outside ?? []) expect(has, game).toContain(o.id);
      expect(s.levels[0]!.medium).toBe(s.anchor);
      expect(s.levels.map((l) => l.since === null)).toEqual(s.levels.map((_, i) => i === 0));
    }
  });

  it('puts the anchor at 1000 and weighs what disagrees by how sure it is', () => {
    const f = fit([met('hard', 'medium', 200), met('medium', 'easy', 100), met('hard', 'easy', 330, 40)], 'medium');
    expect(f.placed.medium).toEqual({ elo: ANCHOR_ELO, se: 0 });
    expect(f.placed.hard!.elo).toBeGreaterThan(1200);
    expect(f.placed.hard!.elo).toBeLessThan(1210);
    // The third matchup makes both surer than their own did.
    expect(f.placed.hard!.se).toBeLessThan(20);
  });

  it('leaves out whoever has no match that leads to the anchor', () => {
    expect(Object.keys(fit([met('hard', 'medium', 200), met('x', 'y', 5)], 'medium').placed).sort()).toEqual(['hard', 'medium']);
  });

  it('reads a matchup’s Elo from its pairs, and a sweep as strong but unsure', () => {
    const even = meetingOf('a', 'b', Array.from({ length: 100 }, (_, i) => i % 2), 'd');
    expect(even.elo).toBeCloseTo(0, 6);
    const sweep = meetingOf('a', 'b', Array.from({ length: 8 }, () => 1), 'd');
    expect(sweep.elo).toBeGreaterThan(400);
    expect(sweep.se).toBeGreaterThan(100);
  });

  it('covers the truth about 95 times in 100', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    let inside = 0;
    for (let k = 0; k < 400; k++) {
      const m = meetingOf('a', 'b', Array.from({ length: 60 }, () => ((rnd() < scoreOf(150) ? 1 : 0) + (rnd() < scoreOf(150) ? 1 : 0)) / 2), 'd');
      if (Math.abs(m.elo - 150) < 1.96 * m.se) inside++;
    }
    expect(inside / 400).toBeGreaterThan(0.92);
  });

  const placed = { easy: { elo: 900, se: 0 }, hard: { elo: 1200, se: 0 } };
  const point = worth([{ id: 'easy', points: -1, se: 0, hands: 1 }, { id: 'hard', points: 2, se: 0, hands: 1 }], placed);

  it('turns points a hand into Elo by the AIs', () => {
    expect(point.k).toBeCloseTo(100, 6);
    expect(point.se).toBeCloseTo(0, 6);
  });

  it('places people, less surely the fewer they are', () => {
    const hands = (n: number, of: number) => Array.from({ length: n }, (_, i) => ({ cluster: String(i % of), ahead: i % 2 ? 3 : -1 }));
    const many = placePeople(hands(200, 99), point, { elo: 1000, se: 0 })!;
    const few = placePeople(hands(10, 9), point, { elo: 1000, se: 0 })!;
    expect(many.elo).toBeCloseTo(1100, 0);
    expect(few.range[1] - few.range[0]).toBeGreaterThan(3 * (many.range[1] - many.range[0]));
  });

  it('does not take one regular for a population', () => {
    const one = Array.from({ length: 50 }, () => ({ cluster: 'regular', ahead: 1 }));
    expect(placePeople(one, point, { elo: 1000, se: 0 })).toBeNull();
    expect(placePeople([...one, { cluster: 'x', ahead: 1 }], point, { elo: 1000, se: 0 })).toBeNull();
  });

  it('knows Student’s t', () => {
    expect(t975(4)).toBeCloseTo(2.776, 1);
    expect(t975(10)).toBeCloseTo(2.228, 2);
    expect(t975(200)).toBeCloseTo(1.972, 2);
  });

  it('shows top, middle and bottom three once there are nine', () => {
    const p = (n: number) => Array.from({ length: n }, (_, i) => ({ elo: i }));
    expect(pickPlayers(p(4)).map((x) => [x.group, x.player.elo])).toEqual([['all', 3], ['all', 2], ['all', 1], ['all', 0]]);
    expect(pickPlayers(p(11)).map((x) => x.player.elo)).toEqual([10, 9, 8, 6, 5, 4, 2, 1, 0]);
  });
});
