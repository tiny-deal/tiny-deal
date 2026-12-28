// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { applyAction, heartsView, newHeartsGame, legalCardsFromView, STANDARD_RULES, type HeartsState } from '../../engine/hearts';
import { mulberry32 } from '../../engine/rng';
import { encode, hnetAgent, INPUTS, loadHNet } from './hnet';

/** An HNT1 file with seeded random weights: enough to check the plumbing, not to play well. */
function randomNet(sizes: number[], seed = 1): Uint8Array {
  const rng = mulberry32(seed);
  const header = new TextEncoder().encode(JSON.stringify({ format: 'f16', sizes }));
  let off = 8 + header.length;
  while (off % 4) off++;
  const n = sizes.slice(1).reduce((t, o, k) => t + o * sizes[k]! + o, 0);
  const buf = new Uint8Array(off + 2 * n);
  const dv = new DataView(buf.buffer);
  buf.set(new TextEncoder().encode('HNT1'));
  dv.setUint32(4, header.length, true);
  buf.set(header, 8);
  // Small values as float16: sign, exponent 0x0d–0x0e, a random mantissa (about ±0.0003 to ±0.002).
  for (let i = 0; i < n; i++) dv.setUint16(off + 2 * i, ((rng() < 0.5 ? 1 : 0) << 15) | ((0x0d + Math.floor(rng() * 2)) << 10) | Math.floor(rng() * 1024), true);
  return buf;
}

function playMatch(seed: number, rules = newHeartsGame(seed).rules) {
  const net = loadHNet(randomNet([INPUTS, 32, 104]));
  const agent = hnetAgent('t', () => net, { matchWeight: 0.5 });
  let s: HeartsState = newHeartsGame(seed, 3, rules);
  let checked = 0;
  while (s.phase !== 'over') {
    if (s.phase === 'handOver') {
      s = applyAction(s, { type: 'next' });
      continue;
    }
    const v = heartsView(s, s.turn);
    const on = encode(v);
    expect(new Set(on).size).toBe(on.length);
    expect(Math.max(...on)).toBeLessThan(INPUTS);
    expect(Math.min(...on)).toBeGreaterThanOrEqual(0);
    const a = agent.act(v, mulberry32(1));
    if (a.type === 'play') expect(legalCardsFromView(v)).toContain(a.card);
    s = applyAction(s, a);
    checked++;
  }
  return checked;
}

describe("Hearts' network (hnet.ts)", () => {
  it('encodes every view within its inputs, without repeats, and plays only legal cards for whole matches', () => {
    expect(playMatch(3)).toBeGreaterThan(100);
    expect(playMatch(4, STANDARD_RULES)).toBeGreaterThan(100);
  });

  it('refuses a network of the wrong shape', () => {
    expect(() => loadHNet(randomNet([INPUTS - 1, 8, 104]))).toThrow();
  });
});
