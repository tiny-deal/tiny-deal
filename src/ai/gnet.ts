// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's own network (docs/notebook.md, entries 147–): one forward pass a decision, a value for each of the
 * 52 cards, from a player's view. Trained by distillation (expert iteration, as Hearts' was, entries 142–146): first
 * on Hard v6's per-card chances of winning, then on the network-playout search's own.
 *
 * The input, 398 binary features from the player's view: its hand, the opponent's known cards (face-up draws not yet
 * played), the face-up stock card, trump, the cards each side has played, the card led to it, the phase, the stock
 * left, both sides' scoring tricks, who leads, and the unseen cards.
 *
 * The file (`GNT1`): a JSON header (layer sizes), padding to 4, then each layer as float16 [out][in] weights and
 * float16 biases; ReLU between layers, none on the output.
 */
import { FULL_DECK, type Card, type Suit } from '../engine/cards';
import { legalPlaysFromView, type PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { halfToFloat } from './euchre/elnet';
import type { Agent } from './types';

export const CARD_INDEX: ReadonlyMap<Card, number> = new Map(FULL_DECK.map((c, i) => [c, i]));
const SUIT_INDEX: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };

const HAND = 0; //         52
const OPP_KNOWN = 52; //   52: the opponent's face-up draws not yet played
const FACE_UP = 104; //    52: the stock's face-up card
const TRUMP = 156; //      4
const PLAYED_ME = 160; //  52
const PLAYED_OPP = 212; // 52
const LED = 264; //        52: the card led to me, when I follow
const PHASE = 316; //      2: building, scoring
const STOCK = 318; //      13: the stock left, a thermometer in pairs
const MY_SCORE = 331; //   7: my scoring tricks, a thermometer
const OPP_SCORE = 338; //  7
const LEADING = 345; //    1: I lead this trick
const UNSEEN = 346; //     52
export const G_INPUTS = 398;

/** The active inputs for `view`. */
export function gEncode(view: PlayerView): number[] {
  const on: number[] = [];
  const card = (c: Card) => CARD_INDEX.get(c)!;
  for (const c of view.hand) on.push(HAND + card(c));
  for (const c of view.opponentKnown) on.push(OPP_KNOWN + card(c));
  if (view.faceUp) on.push(FACE_UP + card(view.faceUp));
  on.push(TRUMP + SUIT_INDEX[view.trump]);
  for (const t of view.tricks) {
    const follower = t.leader === 0 ? 1 : 0;
    on.push((t.leader === view.player ? PLAYED_ME : PLAYED_OPP) + card(t.cards[0]));
    on.push((follower === view.player ? PLAYED_ME : PLAYED_OPP) + card(t.cards[1]));
  }
  if (view.trick.length === 1) {
    on.push(PLAYED_OPP + card(view.trick[0]!));
    on.push(LED + card(view.trick[0]!));
  } else on.push(LEADING);
  on.push(PHASE + (view.phase === 'build' ? 0 : 1));
  for (let k = 0; k < Math.min(13, Math.ceil(view.stockCount / 2)); k++) on.push(STOCK + k);
  const mine = view.score[view.player]!, theirs = view.score[view.player === 0 ? 1 : 0]!;
  for (let k = 0; k < Math.min(7, mine); k++) on.push(MY_SCORE + k);
  for (let k = 0; k < Math.min(7, theirs); k++) on.push(OPP_SCORE + k);
  for (const c of view.unseen) on.push(UNSEEN + card(c));
  return on;
}

export interface GNet {
  /** Each card's value, for the active inputs. */
  values(active: readonly number[]): Float32Array;
}

export function loadGNet(buf: ArrayBuffer | Uint8Array): GNet {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GNT1') throw new Error('not a GNT1 network');
  const hlen = dv.getUint32(4, true);
  const { sizes } = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hlen))) as { sizes: number[] };
  if (sizes[0] !== G_INPUTS || sizes.at(-1) !== 52) throw new Error(`the network is ${sizes.join('-')}, the encoder writes ${G_INPUTS} and wants 52 out`);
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
      return x;
    },
  };
}

/** The network's best legal card at `view` (ties to the first legal card). */
export function gBest(net: GNet, view: PlayerView, legal: readonly Card[] = legalPlaysFromView(view)): Card {
  if (legal.length === 1) return legal[0]!;
  const v = net.values(gEncode(view));
  let pick = legal[0]!;
  for (const c of legal) if (v[CARD_INDEX.get(c)!]! > v[CARD_INDEX.get(pick)!]! + 1e-9) pick = c;
  return pick;
}

/** The network alone, building; the exact solver once the stock is gone (its scoring is solved, as every Hard's). */
export function gnetAgent(name: string, net: () => GNet, scoring: (view: PlayerView) => Card): Agent {
  return {
    name,
    chooseCard(view: PlayerView, _rng: Rng) {
      return view.phase === 'build' ? gBest(net(), view) : scoring(view);
    },
  };
}
