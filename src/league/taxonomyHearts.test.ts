// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { heartsLeague, heartsStandardLeague } from './hearts';
import { heartsKnown, notationHearts, taxonomyHearts } from './taxonomyHearts';

describe('Hearts’ taxonomy', () => {
  it('classifies every agent on both rosters', () => {
    for (const league of [heartsLeague, heartsStandardLeague]) {
      for (const id of Object.keys(league.agents)) {
        expect(heartsKnown(id), id).toBe(true);
        expect(taxonomyHearts(id).search, id).not.toBe('unknown');
      }
    }
  });

  it('writes the algorithms in the owner’s notation', () => {
    expect(notationHearts('random@1')).toBe('Bare(Random)');
    expect(notationHearts('easy@1')).toBe('Bare(Heuristic)');
    expect(notationHearts('medium@1')).toBe('PIMC(Heuristic playouts)');
    expect(taxonomyHearts('easy@1').variant).toBe('noisy');
    expect(taxonomyHearts('medium@1').variant).toBe('8 worlds');
    expect(taxonomyHearts('hard@1').variant).toBe('24 worlds, exact endgame, simulated pass');
  });

  it('gives an unknown future agent a fallback rather than an error', () => {
    expect(taxonomyHearts('future@3')).toMatchObject({ kind: 'engine', search: 'unknown', evaluation: 'unknown' });
    expect(notationHearts('future@3')).toBe('future@3');
  });
});
