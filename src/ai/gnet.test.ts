// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { legalPlaysFromView, newGame, playCard, viewFor } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';
import { gBest, gEncode, G_INPUTS, loadGNet } from './gnet';
import { gnetFromFile } from './gnetFile';
import { gsearchChoice, netSearchAgent } from './gsearch';
import { whistLeague } from '../league/whist';

/** A GNT1 file with seeded random weights: enough to check the plumbing, not to play well. */
function randomNet(sizes: number[], seed = 1): Uint8Array {
  const rng = mulberry32(seed);
  const header = new TextEncoder().encode(JSON.stringify({ format: 'f16', sizes }));
  let off = 8 + header.length;
  while (off % 4) off++;
  const n = sizes.slice(1).reduce((t, o, k) => t + o * sizes[k]! + o, 0);
  const buf = new Uint8Array(off + 2 * n);
  const dv = new DataView(buf.buffer);
  buf.set(new TextEncoder().encode('GNT1'));
  dv.setUint32(4, header.length, true);
  buf.set(header, 8);
  for (let i = 0; i < n; i++) dv.setUint16(off + 2 * i, ((rng() < 0.5 ? 1 : 0) << 15) | ((0x0d + Math.floor(rng() * 2)) << 10) | Math.floor(rng() * 1024), true);
  return buf;
}

describe("German Whist's network (gnet.ts) and its search (gsearch.ts)", () => {
  const net = loadGNet(randomNet([G_INPUTS, 16, 52]));

  it('encodes every view within its inputs, without repeats, and the network plays only legal cards', () => {
    for (const seed of [1, 2, 3]) {
      let s = newGame(seed);
      let n = 0;
      while (s.phase !== 'over') {
        const v = viewFor(s, s.turn);
        const on = gEncode(v);
        expect(new Set(on).size).toBe(on.length);
        expect(Math.max(...on)).toBeLessThan(G_INPUTS);
        const c = gBest(net, v);
        expect(legalPlaysFromView(v)).toContain(c);
        s = playCard(s, c);
        n++;
      }
      expect(n).toBe(52);
    }
  });

  it('the search picks a legal building card', () => {
    let s = newGame(7);
    for (let k = 0; k < 6; k++) s = playCard(s, legalPlaysFromView(viewFor(s, s.turn))[0]!);
    const v = viewFor(s, s.turn);
    expect(legalPlaysFromView(v)).toContain(gsearchChoice(v, mulberry32(3), net, { worlds: 4 }));
  });

  it('refuses a network of the wrong shape', () => {
    expect(() => loadGNet(randomNet([G_INPUTS + 1, 8, 52]))).toThrow();
  });

  // The app's Hard (whistWorker.ts) is netSearchAgent with a clock; unclocked it must be the league's frozen
  // gsearch@2XL+d1 card for card, or the league's measurement is not of what ships (notebook 158).
  it("the app's Hard, unclocked, plays exactly as the league's gsearch@2XL+d1", () => {
    const app = netSearchAgent(gnetFromFile('gnet2XL'));
    const league = whistLeague.agents['gsearch@2XL+d1']!;
    let s = newGame(11);
    for (let k = 0; k < 10 && s.phase !== 'over'; k++) {
      const v = viewFor(s, s.turn);
      const card = app.chooseCard(v, mulberry32(100 + k));
      expect(league.act({ view: v, state: s, seat: v.player, rng: mulberry32(100 + k) })).toBe(card);
      s = playCard(s, card);
    }
  }, 60_000);
});
