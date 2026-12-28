// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { displaySorted, type Card } from './cards';

describe('displaySorted', () => {
  const hand = ['2S', 'AD', 'KH', '9C', 'QD', 'TS'] as Card[];
  it('puts trump first, then alternates colours', () => {
    expect(displaySorted(hand, 'D')).toEqual(['AD', 'QD', 'TS', '2S', 'KH', '9C']);
  });
  it('keeps spades first whatever trump is, when the player sorts that way', () => {
    expect(displaySorted(hand, 'D', false)).toEqual(['TS', '2S', 'KH', '9C', 'AD', 'QD']);
  });
  it('with no trump, is spades first either way', () => {
    expect(displaySorted(hand, null)).toEqual(displaySorted(hand, null, false));
  });
});
