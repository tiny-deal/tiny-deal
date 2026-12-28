// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Card, Suit } from '../../engine/cards';
import type { EuchreView, Seat } from '../../engine/euchre';
import { mulberry32 } from '../../engine/rng';
import { sampleWorld } from './sampling';

/** A mid-hand view: we hold three cards and three seats are still to fill. */
function view(voids: Partial<Record<Seat, Suit[]>>): EuchreView {
  return {
    seat: 0,
    phase: 'play',
    hand: ['AS', 'KS', 'QS'] as Card[],
    trump: 'H',
    dealer: 3,
    upcard: 'TH' as Card,
    dealerHoldsUpcard: false,
    sittingOut: null,
    handSizes: [3, 3, 3, 3],
    unseen: ['AD', 'KD', 'QD', 'JD', 'TD', '9D', 'AC', 'KC', 'QC'] as Card[],
    voids: voids as EuchreView['voids'],
  } as unknown as EuchreView;
}

describe('sampleWorld', () => {
  it('deals every active seat its full hand', () => {
    const hands = sampleWorld(view({}), mulberry32(1));
    expect(hands.map((h) => h.length)).toEqual([3, 3, 3, 3]);
  });

  it('still deals a complete world when the voids cannot all be met', () => {
    // Every remaining card is a diamond or a club, and every seat is void in
    // both: no consistent world exists. A partial world would hang the solver.
    const impossible = { 1: ['D', 'C'], 2: ['D', 'C'], 3: ['D', 'C'] } as Partial<Record<Seat, Suit[]>>;
    const hands = sampleWorld(view(impossible), mulberry32(2));
    expect(hands.map((h) => h.length)).toEqual([3, 3, 3, 3]);
    const all = hands.flat();
    expect(new Set(all).size).toBe(all.length); // no card dealt twice
  });
});
