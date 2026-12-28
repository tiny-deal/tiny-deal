// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { bandAt, packBands } from './packSide';

describe("a pack's side", () => {
  it('has bands for any pack, more for a bigger one, none for a single card', () => {
    expect([1, 3, 4, 24, 52].map(packBands)).toEqual([0, 8, 8, 11, 12]);
  });

  it('steps down the screen and a little left, however the pack is turned', () => {
    for (const angle of [-90, -40, 0, 33, 90]) {
      const { x, y } = bandAt(10, 100, angle);
      const a = (angle * Math.PI) / 180;
      expect(x * Math.cos(a) - y * Math.sin(a)).toBeCloseTo(-9.45);
      expect(x * Math.sin(a) + y * Math.cos(a)).toBeCloseTo(21);
    }
  });

  it("agrees with the stylesheet's axes for a pack turned to a side seat (kit.css)", () => {
    expect(bandAt(1, 1 / 0.021, 90).x).toBeCloseTo(1);
    expect(bandAt(1, 1 / 0.021, 90).y).toBeCloseTo(0.45);
    expect(bandAt(1, 1 / 0.021, -90).x).toBeCloseTo(-1);
    expect(bandAt(1, 1 / 0.021, -90).y).toBeCloseTo(-0.45);
  });
});
