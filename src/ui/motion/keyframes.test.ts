// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every movement is one movement (docs/decisions/0007): no flight's path has a corner in its speed, a stop on the way,
 * or a turn that snaps. Read from the keyframes themselves, for every kind of flight.
 */
import { describe, expect, it } from 'vitest';
import { edgeOf, keyframes, type Flight, type FlightKind } from './Motion';

const card = (x: number, y: number, width: number) => ({ x, y, width, height: width * 1.4 });
const flight = (over: Partial<Flight>): Flight => {
  const to = over.to ?? card(200, 180, 60);
  return { id: 1, card: '7H', kind: 'play', from: card(20, 600, 75), to, size: { width: to.width, height: to.height }, duration: 320, fromAngle: -9, toAngle: 4, ...over };
};
/** Each step's [x, y, angle, scale, fold]. */
const steps = (f: Flight) => keyframes(f).frames.map((k) => (k.transform as string).match(/-?\d+(?:\.\d+)?/g)!.map(Number) as [number, number, number, number, number]);

const via = card(180, 300, 60);
const FLIGHTS: [string, Flight][] = [
  ...(['deal', 'play', 'gather', 'draw', 'pickup', 'discard'] as FlightKind[]).map((kind): [string, Flight] => [kind, flight({ kind })]),
  ['a bid, turning down', flight({ turn: 'down', to: card(160, 420, 36) })],
  ['a trick gathered, turning down', flight({ kind: 'gather', from: card(120, 300, 60), via, viaAngle: 3, to: card(300, 60, 32), toAngle: 90, turn: 'down' })],
  ['a row gathered face up', flight({ kind: 'gather', from: card(40, 300, 60), via, viaAngle: 1, to: card(300, 60, 32) })],
];

describe('every flight is one smooth movement', () => {
  for (const [name, f] of FLIGHTS)
    it(name, () => {
      const s = steps(f);
      const speed = s.slice(1).map((p, i) => Math.hypot(p[0] - s[i]![0], p[1] - s[i]![1]));
      const top = Math.max(...speed);
      // No jump in speed from one step to the next.
      for (let i = 1; i < speed.length; i++) expect(Math.abs(speed[i]! - speed[i - 1]!)).toBeLessThan(top * 0.3);
      // No stop on the way.
      expect(Math.min(...speed.slice(2, -2))).toBeGreaterThan(top * 0.05);
      // No snap of the angle, the size or the fold.
      for (const [j, most] of [[2, 14], [3, 0.2], [4, 0.35]] as const) for (let i = 1; i < s.length; i++) expect(Math.abs(s[i]![j]! - s[i - 1]![j]!)).toBeLessThan(most);
    });

  it('is edge-on where the other face shows', () => {
    const f = FLIGHTS.find(([n]) => n === 'a bid, turning down')![1];
    const s = steps(f);
    expect(s[Math.round(edgeOf(f) * (s.length - 1))]![4]).toBeLessThan(0.05);
  });
});
