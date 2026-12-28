// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's value network (docs/decisions/0004-oceans-network-judge.md; docs/notebook.md, entries 190–): the
 * chance a seat goes on to win the game from a state, for the shared engine to judge with.
 *
 * Nothing is hidden in this game but the order of the two decks (every card gone was face up), so a state is all
 * there is to know: the score, what is left in each deck, and the two rows. The network sees them from one seat
 * (`me`), the other seat's the same way round, so one network answers for both; it is trained on self-play
 * (src/cli/oceansSelfplay.ts, scripts/oceans-train.py), each state labelled with how its game ended.
 *
 * The file is JSON: `{ kind, inputs, layers: [{ w: number[][] (out × in), b: number[] }], ... }`, ReLU between
 * layers, a logistic on the one output.
 */
import { rankOf, type Card } from '../../engine/cards';
import { bestFive, categoryOf, ranksOf } from '../../engine/poker';
import { HANDS_TO_WIN, type OceansState, type Seat } from '../../engine/oceans';

export const VNET_INPUTS = 68;

export interface VNet {
  readonly kind: 'oceans-value';
  readonly inputs: number;
  readonly layers: readonly { readonly w: readonly (readonly number[])[]; readonly b: readonly number[] }[];
  /** Provenance, free text. */
  readonly about?: string;
}

/** The parts of a state the network reads. */
export type Seen = Pick<OceansState, 'phase' | 'turn' | 'score' | 'rows'> & {
  /** What is left in each deck, in any order. */
  readonly left: readonly [readonly Card[], readonly Card[]];
};

function rankCounts(cards: readonly Card[], out: Float32Array, at: number): void {
  // Ranks 2 (wild) to ace: 13 places, each a count over 4.
  for (const c of cards) out[at + rankOf(c) - 2]! += 0.25;
}

function rowFeatures(row: readonly Card[], out: Float32Array, at: number): void {
  // 9 categories one-hot, the best five's two most significant ranks over 14, the row's length over 10.
  const f = bestFive(row);
  if (f) {
    out[at + categoryOf(f.value)] = 1;
    const r = ranksOf(f.value);
    out[at + 9] = r[0]! / 14;
    out[at + 10] = r[1]! / 14;
  }
  out[at + 11] = row.length / 10;
}

/** The network's input for `s` as seat `me` sees it. */
export function encode(s: Seen, me: Seat, out: Float32Array = new Float32Array(VNET_INPUTS)): Float32Array {
  out.fill(0);
  const op: Seat = me === 0 ? 1 : 0;
  out[Math.min(s.score[me], HANDS_TO_WIN - 1)] = 1; //               0–5
  out[6 + Math.min(s.score[op], HANDS_TO_WIN - 1)] = 1; //           6–11
  out[12] = s.left[me].length / 52;
  out[13] = s.left[op].length / 52;
  rankCounts(s.left[me], out, 14); //                                 14–26
  rankCounts(s.left[op], out, 27); //                                 27–39
  if (s.phase === 'play') out[s.turn === me ? 40 : 41] = 1; //       40–41: who is behind
  else if (s.phase === 'flip') out[42] = 1; //                       42: level rows, both owe a card
  else out[43] = 1; //                                               43: between hands
  rowFeatures(s.rows[me], out, 44); //                                44–55
  rowFeatures(s.rows[op], out, 56); //                                56–67
  return out;
}

/** The network's answer: the chance `me` wins the game from here. */
export function forward(net: VNet, x: Float32Array): number {
  let a: ArrayLike<number> = x;
  for (let l = 0; l < net.layers.length; l++) {
    const { w, b } = net.layers[l]!;
    const y = new Float32Array(b.length);
    for (let o = 0; o < b.length; o++) {
      const row = w[o]!;
      let sum = b[o]!;
      for (let i = 0; i < row.length; i++) sum += row[i]! * a[i]!;
      y[o] = l < net.layers.length - 1 ? (sum > 0 ? sum : 0) : sum;
    }
    a = y;
  }
  return 1 / (1 + Math.exp(-a[0]!));
}

const scratch = new Float32Array(VNET_INPUTS);

/** The chance seat `me` wins from state `s`: 1 or 0 once the game is over (a draw ½). */
export function winChance(net: VNet, s: OceansState, me: Seat): number {
  if (s.phase === 'over') return s.winner === null ? 0.5 : s.winner === me ? 1 : 0;
  return forward(net, encode({ phase: s.phase, turn: s.turn, score: s.score, rows: s.rows, left: s.decks }, me, scratch));
}
