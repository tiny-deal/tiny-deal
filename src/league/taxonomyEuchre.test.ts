// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { euchreLeague } from './euchre';
import { euchreKnown, notationEuchre, taxonomyEuchre } from './taxonomyEuchre';

describe('Euchre’s taxonomy', () => {
  it('classifies every agent on the roster', () => {
    for (const id of Object.keys(euchreLeague.agents)) {
      expect(euchreKnown(id), id).toBe(true);
      expect(taxonomyEuchre(id).search, id).not.toBe('unknown');
    }
  });

  it('writes the algorithms in the owner’s notation', () => {
    expect(notationEuchre('random@1')).toBe('Bare(Random)');
    expect(notationEuchre('medium@1')).toBe('PIMC(Solve)');
    expect(taxonomyEuchre('hard@1').variant).toBe('24 worlds a bid, 32 a card');
    expect(notationEuchre('elnet+match@1')).toBe('Network(euchre-lab DMC)');
  });

  it('gives an unknown future agent a fallback rather than an error', () => {
    expect(taxonomyEuchre('future@3')).toMatchObject({ kind: 'engine', search: 'unknown', evaluation: 'unknown' });
    expect(notationEuchre('future@3')).toBe('future@3');
  });
});
