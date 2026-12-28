// SPDX-License-Identifier: AGPL-3.0-or-later
/** Draws a frame's outlines and names on X-ray's canvas. */
import { corners, type Pose } from './geometry';
import type { Layer } from './mode';
import type { Frame, Watcher } from './scan';

export const INK: Record<Layer, string> = { moves: '#ff7ad9', cards: '#7dff8a', places: '#6cc8ff', boxes: '#b9a7ff' };
const SLIDE = '#ffd84d';
const BAD = '#ff4d4d';
const SIZE = 9;

export function draw(ctx: CanvasRenderingContext2D, width: number, height: number, frame: Frame, watch: Watcher, on: Record<Layer, boolean>, now: number): void {
  ctx.clearRect(0, 0, width, height);
  ctx.font = `600 ${SIZE}px ui-monospace, Menlo, Consolas, monospace`;
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';

  const outline = (pose: Pose, ink: string, line = 1, dash: number[] = []) => {
    ctx.beginPath();
    corners(pose).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.setLineDash(dash);
    ctx.lineWidth = line;
    ctx.strokeStyle = ink;
    ctx.stroke();
  };
  const path = (points: readonly [number, number][], ink: string, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.setLineDash([]);
    ctx.lineWidth = 1;
    ctx.strokeStyle = ctx.fillStyle = ink;
    ctx.beginPath();
    points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
    // A dot a frame: far apart is fast, close together slow.
    for (const [x, y] of points) ctx.fillRect(x - 1.25, y - 1.25, 2.5, 2.5);
    ctx.globalAlpha = 1;
  };

  // Names go on last, the ones that matter first, and one with no room is left out rather than laid over another.
  const taken: [number, number, number, number][] = [];
  const names: (() => void)[][] = [[], [], [], [], []];
  const name = (rank: number, pose: Pose, text: string, ink: string, must = false) => {
    if (!text) return;
    names[rank]!.push(() => {
      const at = corners(pose);
      const w = ctx.measureText(text).width + 4;
      const h = SIZE + 3;
      const [tl, , br, bl] = at as [[number, number], [number, number], [number, number], [number, number]];
      const spots: [number, number][] = [
        [tl[0], tl[1]],
        [tl[0], tl[1] - h],
        [bl[0], bl[1] - h],
        [br[0] - w, br[1] - h],
      ];
      const fit = (x: number, y: number): [number, number] => [Math.min(Math.max(x, 0), width - w), Math.min(Math.max(y, 0), height - h)];
      const free = spots.map(([x, y]) => fit(x, y)).find(([x, y]) => taken.every(([a, b, c, d]) => x + w <= a || x >= a + c || y + h <= b || y >= b + d));
      const spot = free ?? (must ? fit(...spots[0]!) : null);
      if (!spot) return;
      taken.push([spot[0], spot[1], w, h]);
      ctx.fillStyle = 'rgb(12 12 16 / 0.82)';
      ctx.fillRect(spot[0], spot[1], w, h);
      ctx.fillStyle = ink;
      ctx.fillText(text, spot[0] + 2, spot[1] + 2);
    });
  };

  if (on.boxes)
    for (const b of frame.boxes) {
      ctx.globalAlpha = 0.7;
      outline(b.pose, INK.boxes);
      ctx.globalAlpha = 1;
      name(4, b.pose, b.name, INK.boxes);
    }
  if (on.places)
    for (const p of frame.places) {
      outline(p.pose, INK.places, 1, [4, 3]);
      name(3, p.pose, p.name, INK.places);
    }
  if (on.cards)
    for (const c of frame.cards) {
      ctx.globalAlpha = c.hidden ? 0.8 : 1;
      outline(c.pose, INK.cards, 1, c.hidden ? [2, 3] : []);
      ctx.globalAlpha = 1;
      if (!c.hidden && !c.moving) name(2, c.pose, c.name, INK.cards);
    }
  if (on.moves) {
    for (const t of watch.trails) path(t.points, INK.moves, Math.max(0, 1 - (now - t.at) / 2500));
    for (const m of frame.moving) {
      outline(m.pose, SLIDE, 1.5);
      name(1, m.pose, m.name, SLIDE);
    }
    for (const f of frame.flights) {
      path(f.trail, INK.moves, 1);
      outline(f.pose, INK.moves, 2);
      name(1, f.pose, f.name, INK.moves);
    }
    for (const s of watch.seams) {
      const age = now - s.at;
      if (s.off && age < 4000) {
        outline(s.pose, BAD, 2);
        name(0, s.pose, s.off, BAD, true);
      } else if (!s.off && age < 700) {
        ctx.globalAlpha = 1 - age / 700;
        ctx.setLineDash([]);
        ctx.lineWidth = 2;
        ctx.strokeStyle = INK.cards;
        ctx.beginPath();
        ctx.arc(s.pose.x, s.pose.y, 5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
  }
  ctx.setLineDash([]);
  for (const rank of names) for (const put of rank) put();
}
