// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { schnapsenLeague } from './schnapsen';
import { notationSchnapsen, schnapsenKnown, taxonomySchnapsen } from './taxonomySchnapsen';

describe('Schnapsen’s taxonomy', () => {
  it('classifies every agent on the roster', () => {
    for (const id of Object.keys(schnapsenLeague.agents)) {
      expect(schnapsenKnown(id), id).toBe(true);
      expect(taxonomySchnapsen(id).search, id).not.toBe('unknown');
    }
  });
  it('writes the algorithms in the owner’s notation, with a fallback for a future agent', () => {
    expect(notationSchnapsen('engine@1')).toBe('PIMC(Heuristic playouts)');
    expect(taxonomySchnapsen('future@3')).toMatchObject({ search: 'unknown' });
  });
});
