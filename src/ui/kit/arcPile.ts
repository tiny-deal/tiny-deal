// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Where each card of a trick lies (the owner, 2026-10-19: *"a pile forming at the middle of the table, with the
 * cards rotating a few degrees each and overlapping in pleasantly disordered ways"*, as if everyone slid their card
 * in from their seat round a round table).
 *
 * A card's index is its top-left corner, and a later card lies on an earlier one, so a pile is legible only if no
 * card covers the index of one played before it. Play goes round from the leader, so the order is known once a
 * trick is led: for each size of table and each leader there is one pile, searched for offline (scratch script in the session, not kept),
 * that is as compact as it can be with every card leaning toward its player and no index ever covered, with room to
 * spare for each trick's own jitter. The test holds both promises (pile.test.ts).
 *
 * Whoever sits a trick out (Knockout Whist) leaves their spot empty: the rest still play in the same order round.
 *
 * Units are card widths from the pile's middle; y grows down the screen, a turn is clockwise in degrees, as CSS.
 */
export interface Spot {
  x: number;
  y: number;
  r: number;
}

type Pile = readonly (readonly [number, number, number])[];

/**
 * By the table's seats, then by leader, each seat's spot. Seat 0 is you (below the middle), the rest the others, left
 * to right across the top.
 */
export const PILES: Readonly<Record<number, readonly Pile[]>> = {
  4: [
    [[0.25, 0.65, -3.1], [-0.88, 0.01, -8.9], [-0.01, -0.77, -2.3], [0.82, -0.08, 6.9]],
    [[0.2, 0.65, -2.5], [-0.72, 0, -10.2], [0, -0.62, -1.9], [0.72, -0.16, 7.9]],
    [[0.26, 0.65, -2.6], [-0.87, 0.01, -9.5], [0.07, -0.63, -1.9], [0.71, -0.16, 8.2]],
    [[0.32, 0.67, -2.1], [-0.81, 0.02, -9.2], [-0.16, -0.76, -1.5], [0.88, -0.14, 8.2]],
  ],
  5: [
    [[0.21, 0.63, -4.3], [-0.92, -0.06, -8.1], [-0.34, -0.78, -10.4], [0.21, -0.8, 2.9], [0.77, -0.12, 4.6]],
    [[-0.12, 0.6, -4.1], [-0.7, 0.07, -16.2], [-0.23, -0.29, -12.3], [0.31, -0.27, 2.2], [0.87, -0.1, 3.9]],
    [[0.23, 0.6, -5.1], [-0.86, 0.14, -4.1], [-0.36, -0.73, -5.3], [0.15, -0.27, 5.9], [0.67, -0.25, 10.8]],
    [[0.3, 0.64, -3.5], [-0.92, 0.09, -13.1], [-0.53, -0.74, -9.2], [0.54, -0.56, 6.6], [0.97, -0.15, 14.1]],
    [[0.36, 0.65, -2.1], [-0.86, 0.13, -11.9], [-0.5, -0.71, -12.9], [0.03, -0.81, 4.7], [1.02, -0.17, 8.5]],
  ],
  6: [
    [[0.22, 0.66, -2.4], [-0.92, 0.03, -10.7], [-0.53, -0.72, -9.7], [-0.01, -0.76, -2.1], [0.5, -0.73, 5.9], [0.91, -0.04, 9.1]],
    [[0.17, 0.66, -2.4], [-0.93, 0.06, -10.9], [-0.52, -0.58, -9.2], [-0.02, -0.68, -1.8], [0.49, -0.57, 4.9], [0.93, -0.12, 9.2]],
    [[0.2, 0.65, -2.8], [-0.93, 0.2, -9.7], [-0.53, -0.69, -9], [-0.01, -0.68, -1.9], [0.49, -0.58, 4.9], [0.95, -0.13, 9.4]],
    [[0.6, 0.66, -2.6], [-0.97, 0.05, -9.7], [-0.47, -0.03, -2.8], [-0.02, -0.86, -0.6], [0.54, -0.58, 5], [0.98, -0.15, 9.4]],
    [[0.69, 0.67, -0.8], [-0.95, 0.05, -11.1], [-0.55, -0.81, -6.7], [-0.35, 0.03, -0.8], [0.49, -0.75, 5.4], [0.9, -0.13, 9.5]],
    [[0.05, 0.67, -1.5], [-1.04, -0.27, -3.6], [-0.53, -0.75, -8.9], [0, -0.76, -1.2], [0.52, -0.86, 0.8], [1.08, 0.61, 4.6]],
  ],
};

/** Each trick's own disorder: a card lands up to this far from its spot, and turns up to this much more. */
export const JITTER = { move: 0.03, turn: 2 } as const;

/** The room every pile needs, jitter included, in card widths from the pile's middle (arc.css reserves it). */
export const ROOM = { left: -1.64, right: 1.69, top: -1.62, bottom: 1.44 } as const;

/**
 * Where the room's corners belong to something else, and no pile ever reaches (arc.css lays them out to match):
 * above `top`'s line, beside the narrow top, the outer columns' feet; at the bottom, your tricks on the left and the
 * Dealer's deck on the right when it is yours. Each is a box in the pile's own units.
 */
export const KEEP_OUT = {
  leftColumn: { x0: -9, x1: -1.2, y0: -9, y1: -1.26 },
  rightColumn: { x0: 1.2, x1: 9, y0: -9, y1: -1.26 },
  yourTricks: { x0: -9, x1: -1.45, y0: 0.52, y1: 9 },
  yourDeck: { x0: 1.64, x1: 9, y0: 0.54, y1: 9 },
} as const;

/** A repeatable number in [-1, 1] from a key. */
function wobble(key: number): number {
  const v = Math.sin(key * 12.9898 + 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

/** Where `seat`'s card lies in a trick `leader` led, at a table of `seats`; `key` is the trick's, so every screen draws the same pile. */
export function pileSpot(seats: number, leader: number, seat: number, key: number): Spot {
  const [x, y, r] = PILES[seats]![leader]![seat]!;
  const k = key * 31 + seat * 7;
  return { x: x + wobble(k + 1) * JITTER.move, y: y + wobble(k + 2) * JITTER.move, r: r + wobble(k + 3) * JITTER.turn };
}

/** A trick's key: its game, its hand and which trick it is. */
export const trickKey = (seed: number, hand: number, trick: number): number => ((seed % 100003) * 31 + hand) * 17 + trick;
