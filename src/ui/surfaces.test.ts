// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { contrast, SURFACES } from './surfaces';

// docs/design.md → Colour: the rules that keep a surface's accent meaning "yours".
describe.each(Object.values(SURFACES))('$label', (s) => {
  it('its accent stands off the surface (3:1)', () => {
    expect(contrast(s.accent, s.surface)).toBeGreaterThanOrEqual(3);
  });
  it('a label on the accent reads (4.5:1)', () => {
    expect(contrast(s.onAccent, s.accent)).toBeGreaterThanOrEqual(4.5);
  });
  it('text on the surface reads (4.5:1)', () => {
    expect(contrast(s.onSurface, s.surface)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('contrast', () => {
  it('matches the design table for green baize', () => {
    expect(contrast('#d8b35e', '#245a3c')).toBeCloseTo(4.05, 1);
  });
  it('is 21 for black on white', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });
});
