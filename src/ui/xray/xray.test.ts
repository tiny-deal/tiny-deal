// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { angleOf, corners, heightOf, offBetween, PLAIN, saysOff, times, type Pose } from './geometry';
import { asked, OFF, remembered } from './mode';

const turned = (deg: number) => {
  const r = (deg * Math.PI) / 180;
  return { a: Math.cos(r), b: Math.sin(r), c: -Math.sin(r), d: Math.cos(r) };
};
const card: Pose = { x: 100, y: 100, w: 50, h: 70, m: PLAIN };

describe('X-ray', () => {
  it('turns and scales a card about its middle', () => {
    expect(corners(card)[0]).toEqual([75, 65]);
    const [x, y] = corners({ ...card, m: turned(90) })[0]!;
    expect([x, y].map(Math.round)).toEqual([135, 75]);
  });

  it('reads the angle and size of a card edge-on, as it turns over', () => {
    const p = { ...card, m: times(times(turned(12), { a: 0.8, b: 0, c: 0, d: 0.8 }), { a: 0.03, b: 0, c: 0, d: 1 }) };
    expect(angleOf(p)).toBeCloseTo(12);
    expect(heightOf(p)).toBeCloseTo(56);
  });

  it('says what does not meet, and nothing when all of it does', () => {
    expect(saysOff(offBetween(card, { ...card, x: 100.3, m: turned(180.2) }), 0)).toBe('');
    expect(saysOff(offBetween(card, { ...card, x: 103, m: turned(-5) }), 2)).toBe('3.0px 5.0° gap 2f');
  });

  it('is turned on and off by the address, and survives an odd save', () => {
    expect(asked(null, OFF)).toBeNull();
    expect(asked('', OFF)).toEqual({ ...OFF, on: true });
    expect(asked('slow,boxes', OFF)).toMatchObject({ on: true, slow: 4, layers: { boxes: true, cards: true } });
    expect(asked('off', { ...OFF, on: true })?.on).toBe(false);
    for (const odd of [null, '', 'null', '{', '3', '{"on":1,"slow":9,"layers":{"cards":"x"}}']) expect(remembered(odd)).toEqual(OFF);
  });
});
