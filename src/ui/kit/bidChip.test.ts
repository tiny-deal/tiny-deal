// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { bidChip } from './bidChip';

const says = (...a: Parameters<typeof bidChip>) => bidChip(...a).text;

describe('a bid’s chip', () => {
  it('is the bid while bidding goes on', () => {
    expect([says(3, 0, false), says(0, 0, false), says('Nil', 0, false), says('?', 0, false)]).toEqual(['Bid 3', 'Bid 0', 'Nil', 'Bid ?']);
  });

  it('counts up from nothing once play starts, before any trick is won', () => {
    expect([says(3, 0, true), says(3, 1, true), says(0, 0, true), says('Nil', 0, true), says('?', 2, true)]).toEqual(['0 / 3', '1 / 3', '0 / 0', '0 / Nil', '2 / ?']);
  });
});
