// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ninetyNineLeague } from './ninetyNine';
import { ninetyNineKnown, notationNinetyNine, taxonomyNinetyNine } from './taxonomyNinetyNine';

describe('Ninety-Nine’s taxonomy', () => {
  it('classifies every agent on the roster', () => {
    for (const id of Object.keys(ninetyNineLeague.agents)) {
      expect(ninetyNineKnown(id), id).toBe(true);
      expect(taxonomyNinetyNine(id).search, id).not.toBe('unknown');
    }
  });

  it('gives an unknown future agent a fallback rather than an error', () => {
    expect(taxonomyNinetyNine('future@3')).toMatchObject({ kind: 'engine', search: 'unknown', evaluation: 'unknown' });
    expect(notationNinetyNine('future@3')).toBe('future@3');
    expect(notationNinetyNine('medium@1')).toBe('PIMC(Heuristic playouts)');
  });
});
