// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { legalPlaysFromView, newGame, playCard, viewFor } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';
import { heuristicChoice } from './heuristic';
import { ismctsChoice, searchTree } from './ismcts';
import { distinctCards } from './sampling';

describe('ISMCTS on the card count', () => {
  it('plays a legal building card, the same one from the same seed', () => {
    let s = newGame(7, 0);
    for (let ply = 0; ply < 6; ply++) {
      const v = viewFor(s, s.turn);
      const a = ismctsChoice(v, mulberry32(ply), { iterations: 300, c: 0.7 });
      expect(legalPlaysFromView(v)).toContain(a);
      expect(ismctsChoice(v, mulberry32(ply), { iterations: 300, c: 0.7 })).toBe(a);
      s = playCard(s, a);
    }
  });

  it('spends every iteration on the root cards, and scores them as chances', () => {
    const v = viewFor(newGame(3, 0), 0);
    const cands = distinctCards(v, legalPlaysFromView(v), heuristicChoice(v));
    const tree = searchTree(v, mulberry32(1), { iterations: 400, c: 0.7 }, cands);
    expect([...tree.values()].reduce((a, t) => a + t.n, 0)).toBe(400);
    for (const t of tree.values()) {
      expect(t.n).toBeGreaterThan(0);
      expect(t.mean).toBeGreaterThanOrEqual(0);
      expect(t.mean).toBeLessThanOrEqual(1);
    }
  });

  it('runs with multiple observers and with blind playouts at the leaves, legally and reproducibly', () => {
    const s = newGame(11, 1);
    const v = viewFor(s, s.turn);
    const legal = legalPlaysFromView(v);
    for (const opt of [
      { iterations: 150, c: 0.7, observer: 'multi' as const },
      { iterations: 60, c: 0.7, leaf: (w: typeof v) => heuristicChoice(w) },
      { iterations: 60, c: 0.7, observer: 'multi' as const, leaf: (w: typeof v) => heuristicChoice(w) },
    ]) {
      const a = ismctsChoice(v, mulberry32(4), opt);
      expect(legal).toContain(a);
      expect(ismctsChoice(v, mulberry32(4), opt)).toBe(a);
    }
  });

  it('scores leaves by BlindCount, one tree or one per player, legally and reproducibly (notebook 105)', () => {
    let s = newGame(11, 0);
    for (let ply = 0; ply < 4; ply++) {
      const v = viewFor(s, s.turn);
      for (const observer of ['single', 'multi'] as const) {
        const a = ismctsChoice(v, mulberry32(ply), { iterations: 200, c: 0.7, observer, blind: true });
        expect(legalPlaysFromView(v)).toContain(a);
        expect(ismctsChoice(v, mulberry32(ply), { iterations: 200, c: 0.7, observer, blind: true })).toBe(a);
      }
      s = playCard(s, heuristicChoice(v));
    }
  });

  it('seeds a Mecha\'s first layer: the prior counts as visits, and a strong enough one decides (notebook 123)', () => {
    const v = viewFor(newGame(5, 0), 0);
    const cands = distinctCards(v, legalPlaysFromView(v), heuristicChoice(v));
    const favourite = cands.at(-1)!;
    const prior = (visits: number) => ({ visits, values: () => new Map(cands.map((c) => [c, c === favourite ? 0.9 : 0.1])) });
    const seeded = searchTree(v, mulberry32(2), { iterations: 200, c: 0.7, observer: 'multi', prior: prior(25) }, cands);
    // Every root card starts with its virtual visits, so the root's visits are the passes and the seeds.
    expect([...seeded.values()].reduce((a, t) => a + t.n, 0)).toBe(200 + 25 * cands.length);
    for (const t of seeded.values()) expect(t.n).toBeGreaterThanOrEqual(25);
    expect(ismctsChoice(v, mulberry32(2), { iterations: 200, c: 0.7, observer: 'multi', prior: prior(100_000) })).toBe(favourite);
  });
});
