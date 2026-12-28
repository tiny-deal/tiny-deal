// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' own network (docs/notebook.md, entries 141–): learned from nothing by self-play, Deep Monte-Carlo style
 * (DouZero's and euchre-lab's method): every decision is scored by what actually happened after it, and the network
 * learns to predict that for each card it could play.
 *
 * One decision, one forward pass: `encode` turns a seat's view into the active indices of a 716-wide binary input,
 * and the network answers 52 values a head, one per card. Two heads:
 *  - **points**: the hand's result for this seat, the others' mean less its own, over 26 (a moon is +1 to the
 *    shooter, −1/3 to the rest);
 *  - **match**: this seat's share of the match win, less a quarter.
 * The pass is three picks, one card at a time, each a forward pass with the picks so far in the input.
 *
 * The file (`HNT1`): a JSON header (layer sizes, heads, provenance), padding to 4, then each layer as float16
 * [out][in] weights and float16 biases; ReLU between layers, none on the output.
 */
import { FULL_DECK, suitOf, type Card, type Suit } from '../../engine/cards';
import { legalCardsFromView, PASS_CARDS, QUEEN_OF_SPADES, JACK_OF_DIAMONDS, type Action, type HeartsView } from '../../engine/hearts';
import type { Rng } from '../../engine/rng';
import { halfToFloat } from '../euchre/elnet';
import type { HeartsAgent } from './agent';

export const CARD_INDEX: ReadonlyMap<Card, number> = new Map(FULL_DECK.map((c, i) => [c, i]));
const SUIT_INDEX: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };
const PENALTY: readonly Card[] = [...FULL_DECK.filter((c) => suitOf(c) === 'H'), QUEEN_OF_SPADES, JACK_OF_DIAMONDS];
const PENALTY_INDEX: ReadonlyMap<Card, number> = new Map(PENALTY.map((c, i) => [c, i]));
const DIRECTIONS = ['left', 'right', 'across', 'hold'] as const;

// The input, block by block (offsets).
const HAND = 0; //            52: my hand
const PLAYED = 52; //         4 × 52: what each seat (relative: me, left, across, right) has played this deal
const TRICK = 260; //         3 × 52: the current trick, by who played it (left, across, right)
const TAKEN = 416; //         4 × 15: the penalty cards (13 hearts, Q♠, J♦) each seat has taken
const VOID = 476; //          3 × 4: suits the others have shown out of
const DIRECTION = 488; //     4: the pass direction
const PASSING = 492; //       1: this is a pass pick
const SENT = 493; //          52: the three I passed (or have picked so far, during the pass)
const RECEIVED = 545; //      52: the three I was given
const TRICK_NO = 597; //      13: which trick this is
const POSITION = 610; //      4: my place in the trick (0 leads)
const BROKEN = 614; //        1: hearts are broken
const SCORE = 615; //         4 × 12: each seat's match total, a thermometer in tenths of the target
const LOWEST = 663; //        4: who is lowest now (all the tied)
const JACK_RULE = 667; //     1: the J♦ pays its −10
const SCORE_AFTER = 668; //   4 × 12: each seat's total with this deal's points so far added
export const INPUTS = 716;

const rel = (seat: number, me: number) => (seat - me + 4) % 4;

/** The active inputs for `view`; during the pass, `picked` are the cards chosen so far. */
export function encode(view: HeartsView, picked: readonly Card[] = []): number[] {
  const me = view.seat;
  const on: number[] = [];
  const card = (c: Card) => CARD_INDEX.get(c)!;
  for (const c of view.hand) on.push(HAND + card(c));
  const voids = new Set<number>();
  for (const t of view.tricks) {
    const led = suitOf(t.plays[0]!.card);
    for (const p of t.plays) {
      on.push(PLAYED + 52 * rel(p.seat, me) + card(p.card));
      if (suitOf(p.card) !== led && p.seat !== me) voids.add((rel(p.seat, me) - 1) * 4 + SUIT_INDEX[led]);
    }
  }
  const led = view.trick[0] ? suitOf(view.trick[0].card) : null;
  for (const p of view.trick) {
    const r = rel(p.seat, me);
    on.push(PLAYED + 52 * r + card(p.card));
    if (r > 0) on.push(TRICK + 52 * (r - 1) + card(p.card));
    if (led && suitOf(p.card) !== led && r > 0) voids.add((r - 1) * 4 + SUIT_INDEX[led]);
  }
  const dealPoints = [0, 0, 0, 0];
  view.taken.forEach((cards, s) => {
    for (const c of cards) {
      const k = PENALTY_INDEX.get(c);
      if (k !== undefined) on.push(TAKEN + 15 * rel(s, me) + k);
      dealPoints[s]! += c === QUEEN_OF_SPADES ? 13 : suitOf(c) === 'H' ? 1 : c === JACK_OF_DIAMONDS && view.rules.jack ? -10 : 0;
    }
  });
  for (const v of voids) on.push(VOID + v);
  on.push(DIRECTION + DIRECTIONS.indexOf(view.direction));
  if (view.phase === 'pass') {
    on.push(PASSING);
    for (const c of picked) on.push(SENT + card(c));
  } else {
    for (const c of view.sent) on.push(SENT + card(c));
    for (const c of view.received) on.push(RECEIVED + card(c));
    on.push(TRICK_NO + Math.min(12, view.tricks.length));
    on.push(POSITION + view.trick.length);
    if (view.heartsBroken) on.push(BROKEN);
  }
  const step = view.rules.to / 10;
  const thermo = (base: number, s: number, total: number) => {
    const n = Math.max(0, Math.min(12, Math.floor(total / step) + 1));
    for (let k = 0; k < n; k++) on.push(base + 12 * rel(s, me) + k);
  };
  const best = Math.min(...view.score);
  for (let s = 0; s < 4; s++) {
    thermo(SCORE, s, view.score[s]!);
    thermo(SCORE_AFTER, s, view.score[s]! + dealPoints[s]!);
    if (view.score[s] === best) on.push(LOWEST + rel(s, me));
  }
  if (view.rules.jack) on.push(JACK_RULE);
  return on;
}

export interface HNet {
  readonly description: string;
  /** The 52 values of each head, for the active inputs: points first, then match. */
  values(active: readonly number[]): { points: Float32Array; match: Float32Array };
}

export function loadHNet(buf: ArrayBuffer | Uint8Array): HNet {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'HNT1') throw new Error('not an HNT1 network');
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hlen))) as { sizes: number[]; description?: string };
  const { sizes } = header;
  if (sizes[0] !== INPUTS || sizes.at(-1) !== 104) throw new Error(`the network is ${sizes.join('-')}, the encoder writes ${INPUTS} and wants 104 out`);
  let off = 8 + hlen;
  while (off % 4) off++;
  const half = (n: number) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = halfToFloat(dv.getUint16(off + 2 * i, true));
    off += 2 * n;
    return a;
  };
  const layers = sizes.slice(1).map((out, k) => ({ inp: sizes[k]!, out, w: half(out * sizes[k]!), b: half(out) }));
  const first = layers[0]!;
  const firstT = new Float32Array(first.inp * first.out);
  for (let o = 0; o < first.out; o++) for (let i = 0; i < first.inp; i++) firstT[i * first.out + o] = first.w[o * first.inp + i]!;
  return {
    description: header.description ?? '',
    values(active) {
      let x = new Float32Array(first.b);
      for (const i of active) {
        const base = i * first.out;
        for (let o = 0; o < first.out; o++) x[o]! += firstT[base + o]!;
      }
      for (let k = 1; k < layers.length; k++) {
        const { inp, out, w, b } = layers[k]!;
        for (let i = 0; i < inp; i++) if (x[i]! < 0) x[i] = 0;
        const y = new Float32Array(out);
        for (let o = 0; o < out; o++) {
          let s = b[o]!;
          const base = o * inp;
          for (let i = 0; i < inp; i++) s += w[base + i]! * x[i]!;
          y[o] = s;
        }
        x = y;
      }
      return { points: x.subarray(0, 52), match: x.subarray(52, 104) };
    },
  };
}

/** How a network player weighs its two heads: `w` on the match head (0: points only, 1: match only). */
export interface HNetPlay {
  matchWeight: number;
}

/** The best of `cards` by the network, ties to the lower card. */
function best(net: HNet, active: readonly number[], cards: readonly Card[], play: HNetPlay): Card {
  const { points, match } = net.values(active);
  let pick = cards[0]!;
  let top = -Infinity;
  for (const c of cards) {
    const i = CARD_INDEX.get(c)!;
    const v = (1 - play.matchWeight) * points[i]! + play.matchWeight * 4 * match[i]!;
    if (v > top + 1e-9) {
      top = v;
      pick = c;
    }
  }
  return pick;
}

/** The pass, three picks, each with the picks so far in the input. */
export function hnetPass(net: HNet, view: HeartsView, play: HNetPlay, choose = best): Card[] {
  const picked: Card[] = [];
  while (picked.length < PASS_CARDS) picked.push(choose(net, encode(view, picked), view.hand.filter((c) => !picked.includes(c)), play));
  return picked;
}

export function hnetAgent(name: string, net: () => HNet, play: HNetPlay = { matchWeight: 0 }): HeartsAgent {
  return {
    name,
    act(view: HeartsView, _rng: Rng): Action {
      if (view.phase === 'handOver' || view.phase === 'over') return { type: 'next' };
      const n = net();
      if (view.phase === 'pass') return { type: 'pass', cards: hnetPass(n, view, play) };
      const legal = legalCardsFromView(view);
      if (legal.length === 1) return { type: 'play', card: legal[0]! };
      return { type: 'play', card: best(n, encode(view), legal, play) };
    },
  };
}
