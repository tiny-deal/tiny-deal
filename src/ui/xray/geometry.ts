// SPDX-License-Identifier: AGPL-3.0-or-later
/** Where a turned, scaled element really is on the screen: its four corners, not the upright box round them. */

/** The part of a transform that turns and scales: x' = a·x + c·y, y' = b·x + d·y. */
export interface Linear {
  a: number;
  b: number;
  c: number;
  d: number;
}
export const PLAIN: Linear = { a: 1, b: 0, c: 0, d: 1 };

export const times = (m: Linear, n: Linear): Linear => ({
  a: m.a * n.a + m.c * n.b,
  b: m.b * n.a + m.d * n.b,
  c: m.a * n.c + m.c * n.d,
  d: m.b * n.c + m.d * n.d,
});

export interface Pose {
  /** The middle, in the window. */
  x: number;
  y: number;
  /** Its own size, before it is turned or scaled. */
  w: number;
  h: number;
  m: Linear;
}

export function corners({ x, y, w, h, m }: Pose): [number, number][] {
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([i, j]) => {
    const [u, v] = [(i * w) / 2, (j * h) / 2];
    return [x + m.a * u + m.c * v, y + m.b * u + m.d * v];
  });
}

/** Its angle in degrees and its height as drawn. Read down the card, since turning over only narrows it. */
export const angleOf = ({ m }: Pose): number => (Math.atan2(-m.c, m.d) * 180) / Math.PI;
export const heightOf = ({ h, m }: Pose): number => h * Math.hypot(m.c, m.d);

/** How far apart two poses are. */
export interface Off {
  px: number;
  deg: number;
  /** Height, as drawn. */
  size: number;
}

/** A card looks the same upside down, so half a turn is none. */
export function offBetween(p: Pose, q: Pose): Off {
  const turn = angleOf(p) - angleOf(q);
  return { px: Math.hypot(p.x - q.x, p.y - q.y), deg: Math.abs(((((turn + 90) % 180) + 180) % 180) - 90), size: Math.abs(heightOf(p) - heightOf(q)) };
}

/** Less than anyone can see: the landing probe's own limits (scripts/smoke/probes/landing.mjs). */
const NEAR = 0.6;

/** What does not meet, in a few characters; '' when everything does. `gap` is frames with no card anywhere. */
export function saysOff(off: Off, gap: number): string {
  return [
    off.px > NEAR && `${off.px.toFixed(1)}px`,
    off.deg > NEAR && `${off.deg.toFixed(1)}°`,
    off.size > NEAR && `size ${off.size.toFixed(1)}px`,
    gap > 0 && `gap ${gap}f`,
  ]
    .filter(Boolean)
    .join(' ');
}
