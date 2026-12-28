// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The euchre-lab port against the Python (docs/notebook.md, entry 135): 80 recorded hands of the network against
 * euchre-lab's rule-based bot, replayed in our engine; at every recorded decision the same active inputs, the same
 * Q values (float16 weights against the Python's float32), the same choice, and (every fifth) the same outcome
 * probabilities.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { Card, Suit } from '../../engine/cards';
import { applyAction, euchreFromDeal, euchreView, type Action, type EuchreState, type Seat } from '../../engine/euchre';
import { encode, loadElNet, rankActions } from './elnet';

type Act = { card: Card } | { type: 'pass' } | { type: 'orderUp'; alone: boolean } | { type: 'call'; suit: Suit; alone: boolean };
interface Fixture {
  hands: Card[][];
  kitty: Card[];
  dealer: Seat;
  score: [number, number];
  decisions: { history: [Seat, Act][]; seat: Seat; obs: number[]; legal: number[]; q: number[]; p?: number[][] }[];
}
const here = new URL('.', import.meta.url).pathname;
const fixtures = JSON.parse(gunzipSync(readFileSync(`${here}fixtures/elnet.json.gz`)).toString()) as Fixture[];
const net = loadElNet(readFileSync(`${here}models/euchre-lab-v1.f16.bin`));

const ours = (s: EuchreState, a: Act): Action => ('card' in a ? (s.phase === 'discard' ? { type: 'discard', card: a.card } : { type: 'play', card: a.card }) : a);

describe('euchre-lab, ported (notebook 135)', () => {
  it('sees, values and chooses as the Python does', () => {
    let checked = 0, laidDown = 0, maxDq = 0, maxDp = 0, agree = 0;
    for (const f of fixtures) {
      let s = euchreFromDeal(f.hands, f.kitty, f.dealer, f.score);
      let applied = 0;
      for (const d of f.decisions) {
        for (; applied < d.history.length; applied++) s = applyAction(s, ours(s, d.history[applied]![1]));
        // Our house rule lays a proven lone sweep down instead of playing it; the hand ends there.
        if (s.phase === 'handOver') {
          laidDown++;
          break;
        }
        expect(s.turn).toBe(d.seat);
        const v = euchreView(s, d.seat);
        expect(encode(v)).toEqual(d.obs);
        const feats = net.features(encode(v));
        const q = net.points(feats);
        for (let a = 0; a < 33; a++) maxDq = Math.max(maxDq, Math.abs(q[a]! - d.q[a]!));
        const legal = new Set(d.legal);
        const best = d.legal.reduce((b, a) => (d.q[a]! > d.q[b]! ? a : b), d.legal[0]!);
        const mine = rankActions(v, q);
        expect(new Set(mine.map((m) => m.canon))).toEqual(legal);
        // The same choice, unless the Python's two best are within float16's rounding.
        if (mine[0]!.canon === best) agree++;
        else expect(Math.abs(d.q[mine[0]!.canon]! - d.q[best]!)).toBeLessThan(5e-3);
        if (d.p) {
          const p = net.outcomes(feats);
          for (let a = 0; a < 33; a++) for (let k = 0; k < 7; k++) maxDp = Math.max(maxDp, Math.abs(p[a * 7 + k]! - d.p[a]![k]!));
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(1000);
    expect(maxDq).toBeLessThan(5e-3);
    expect(maxDp).toBeLessThan(5e-3);
    expect(agree / checked).toBeGreaterThan(0.995);
    console.log(`elnet: ${checked} decisions, ${agree} same choice, max |dq| ${maxDq.toFixed(5)}, max |dp| ${maxDp.toFixed(5)}, ${laidDown} hands laid down`);
  }, 120_000);
});

describe('euchre-lab, int8 (notebook 137)', () => {
  it('reads the int8 weights and nearly always chooses as the float16 does', () => {
    const net8 = loadElNet(readFileSync(`${here}models/euchre-lab-v1.i8.bin`));
    let checked = 0, agree = 0, maxDq = 0;
    for (const f of fixtures.slice(0, 40)) {
      let s = euchreFromDeal(f.hands, f.kitty, f.dealer, f.score);
      let applied = 0;
      for (const d of f.decisions) {
        for (; applied < d.history.length; applied++) s = applyAction(s, ours(s, d.history[applied]![1]));
        if (s.phase === 'handOver') break;
        const v = euchreView(s, d.seat);
        const q16 = net.points(net.features(encode(v))), q8 = net8.points(net8.features(encode(v)));
        for (const a of d.legal) maxDq = Math.max(maxDq, Math.abs(q8[a]! - q16[a]!));
        if (rankActions(v, q8)[0]!.canon === rankActions(v, q16)[0]!.canon) agree++;
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
    expect(agree / checked).toBeGreaterThan(0.95);
    expect(maxDq).toBeLessThan(0.1);
    console.log(`elnet int8: ${checked} decisions, ${agree} the same as float16, max |dq| ${maxDq.toFixed(4)}`);
  }, 120_000);
});
