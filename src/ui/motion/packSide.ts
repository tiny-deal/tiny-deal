// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A squared pack's side: its cards' edges, banded, stepping down the screen and a little left. One shape for a pack
 * lying on the table (Kit.tsx's Pack) and for one on the move (Motion.tsx), so it keeps its thickness as it travels.
 */

/** One band's step, in the pack's own widths (kit.css, `--edge-step`): a full 52 is about a quarter of a width thick. */
const STEP = 0.021;
/** How far left the side leans for each step down (kit.css, `--side-x`). */
const LEAN = -0.45;

/**
 * How many bands a pack of `count` shows. Eight at four cards, so even Euchre's kitty reads as a pack beside a won
 * trick lying face down; past that, diminishing returns: each doubling adds about one more, so a full 52 is twelve,
 * not a brick.
 */
export function packBands(count: number): number {
  return count < 2 ? 0 : Math.round(8 + 1.6 * Math.log(Math.max(4, count) / 4));
}

/**
 * Where band `i` lies under a pack `width` wide that is turned by `angle` degrees, in the pack's own axes: the same
 * way on the screen however it is turned. `drop` is pixels further down, for its shadow.
 */
export function bandAt(i: number, width: number, angle: number, drop = 0): { x: number; y: number } {
  const x = LEAN * STEP * width * i;
  const y = STEP * width * i + drop;
  const a = (angle * Math.PI) / 180;
  return { x: x * Math.cos(a) + y * Math.sin(a), y: y * Math.cos(a) - x * Math.sin(a) };
}
