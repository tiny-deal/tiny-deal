// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ohShtLeague } from './ohSht';
import { notationOhSht, ohShtKnown, taxonomyOhSht } from './taxonomyOhSht';

describe('Oh Sh*t’s taxonomy', () => {
  it('classifies every agent on the roster', () => {
    for (const id of Object.keys(ohShtLeague.agents)) {
      expect(ohShtKnown(id), id).toBe(true);
      expect(taxonomyOhSht(id).search, id).not.toBe('unknown');
    }
  });
  it('writes the algorithms in the owner’s notation, with a fallback for a future agent', () => {
    expect(notationOhSht('hard@1')).toBe('PIMC(Policy playouts)');
    expect(taxonomyOhSht('future@3')).toMatchObject({ search: 'unknown' });
  });
});
