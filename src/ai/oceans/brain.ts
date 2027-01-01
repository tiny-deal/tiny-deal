// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's judge: how likely a seat is to win the game from any position (docs/decisions/0024-oceans-looks-at-every-card.md;
 * docs/notebook.md, entry 207).
 *
 * Nothing is hidden in this game but the order of the two decks, so a position is a small thing: the score, what is
 * left in each deck, and the two rows. Two networks judge it, each with one job: `hands`, the position between two
 * hands, which is what a fold leads to; and `rows`, a position in the middle of a hand, seen by the seat that is
 * behind. They were trained by scripts/oceans/train.cpp on games the player played against itself, each position
 * taught the value of the best choice there, averaged over every card that could come.
 *
 * Every input below is written the same way in scripts/oceans/oceans.hpp: change one, change both, and train again.
 */
import { rankOf, suitOf, type Card } from '../../engine/cards';
import { applyAction, HANDS_TO_WIN, mayConcede, other, type OceansState, type Seat } from '../../engine/oceans';
import { bestFive, categoryOf, isWild, ranksOf, type Wild } from '../../engine/poker';

/** A network of two hidden layers, its weights flat: w1 (inputs × h1), b1, w2 (h1 × h2), b2, w3 (h2), b3. */
export interface Net {
  readonly inputs: number;
  readonly h1: number;
  readonly h2: number;
  readonly w: Float32Array;
}

/** The two networks, for one choice of wild cards. */
export interface Brain {
  readonly hands: Net;
  readonly rows: Net;
}

/** A network as its file has it: each part of `Net.w` in turn as 16-bit whole numbers times its scale, in base64. */
export interface NetFile {
  readonly inputs: number;
  readonly h1: number;
  readonly h2: number;
  readonly scales: readonly number[];
  readonly data: string;
}

export interface BrainFile {
  readonly about: string;
  readonly hands: NetFile;
  readonly rows: NetFile;
}

const partsOf = (n: { inputs: number; h1: number; h2: number }) => [n.inputs * n.h1, n.h1, n.h1 * n.h2, n.h2, n.h2, 1];

function readNet(f: NetFile): Net {
  const bytes = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const w = new Float32Array(bytes.length / 2);
  let at = 0;
  partsOf(f).forEach((size, i) => {
    for (const end = at + size; at < end; at++) w[at] = view.getInt16(at * 2, true) * f.scales[i]!;
  });
  return { inputs: f.inputs, h1: f.h1, h2: f.h2, w };
}

export const readBrain = (f: BrainFile): Brain => ({ hands: readNet(f.hands), rows: readNet(f.rows) });

// ---------------------------------------------------------------------------
// What the networks see
// ---------------------------------------------------------------------------

/** A deck's length is also told as which of these it is past: a card matters more in a short deck. */
const LENGTHS = [0, 1, 2, 3, 5, 7, 10, 14, 19, 25, 32, 40];
const HANDS_INPUTS = 64;
const ROW_INPUTS = 39;
const ROWS_INPUTS = HANDS_INPUTS + 2 + 2 * ROW_INPUTS;

/** The score and the decks, from seat `me`: inputs 0–63, the whole of what `hands` sees. */
function writeDecks(s: OceansState, me: Seat, x: Float32Array): void {
  const op = other(me);
  x[Math.min(s.score[me], HANDS_TO_WIN - 1)] = 1;
  x[6 + Math.min(s.score[op], HANDS_TO_WIN - 1)] = 1;
  [me, op].forEach((seat, i) => {
    const deck = s.decks[seat];
    x[12 + i] = deck.length / 52;
    LENGTHS.forEach((n, k) => (x[14 + 12 * i + k] = deck.length > n ? 1 : 0));
    for (const c of deck) x[38 + 13 * i + rankOf(c) - 2]! += 0.25;
  });
}

/** How many of the five ranks of a straight to `top` are in `has` (by rank). */
function inStraight(has: readonly boolean[], top: number): number {
  let n = 0;
  for (let r = top - 4; r <= top; r++) if (has[r === 1 ? 14 : r]) n++;
  return n;
}

/** One row and what its deck could still do for it: 39 inputs from `at`. */
function writeRow(row: readonly Card[], deck: readonly Card[], wild: Wild, x: Float32Array, at: number): void {
  const value = bestFive(row, wild)!.value;
  x[at + categoryOf(value)] = 1;
  const top = ranksOf(value);
  for (let i = 0; i < 4; i++) x[at + 9 + i] = top[i]! / 14;
  x[at + 13] = row.length / 10;
  [1, 2, 3, 4, 6].forEach((n, i) => (x[at + 14 + i] = row.length > n ? 1 : 0));

  const inRow = { S: 0, H: 0, D: 0, C: 0 };
  const inDeck = { S: 0, H: 0, D: 0, C: 0 };
  const has: boolean[] = new Array<boolean>(15).fill(false);
  let wilds = 0;
  for (const c of row) {
    if (isWild(c, wild)) {
      wilds++;
      continue;
    }
    inRow[suitOf(c)]++;
    has[rankOf(c)] = true;
    x[at + 26 + rankOf(c) - 2]! += 0.5;
  }
  let pairs = 0;
  for (const c of deck) {
    inDeck[suitOf(c)]++;
    if (isWild(c, wild) || has[rankOf(c)]) pairs++;
  }
  // The suit nearest a flush; between two as near, the one with more to come.
  let suit: keyof typeof inRow = 'S';
  for (const s of ['H', 'D', 'C'] as const) if (inRow[s] > inRow[suit] || (inRow[s] === inRow[suit] && inDeck[s] > inDeck[suit])) suit = s;
  let run = 0;
  for (let t = 14; t >= 5; t--) run = Math.max(run, inStraight(has, t));
  x[at + 19] = wilds * 0.5;
  x[at + 20] = inRow[suit] + wilds >= 3 ? 1 : 0;
  x[at + 21] = inRow[suit] + wilds >= 4 ? 1 : 0;
  x[at + 22] = run + wilds >= 3 ? 1 : 0;
  x[at + 23] = run + wilds >= 4 ? 1 : 0;
  x[at + 24] = deck.length ? pairs / deck.length : 0;
  x[at + 25] = deck.length ? inDeck[suit] / deck.length : 0;
}

/** The chance the next card puts the seat that is behind ahead, by the rows' first five cards; level counts as half. */
function catchUp(s: OceansState): number {
  const wild = s.rules.wild;
  const row = s.rows[s.turn];
  const deck = s.decks[s.turn];
  const target = bestFive(s.rows[other(s.turn)], wild)!.value;
  // Two cards or more short of a flush, no one card's suit decides anything: a card of each rank answers for the rest.
  const inRow = { S: 0, H: 0, D: 0, C: 0 };
  for (const c of row) if (!isWild(c, wild)) inRow[suitOf(c)]++;
  const wilds = row.filter((c) => isWild(c, wild)).length;
  const suited = Math.max(inRow.S, inRow.H, inRow.D, inRow.C) + wilds >= 4;
  const answers = new Map<Card | number, number>();
  let sum = 0;
  for (const card of deck) {
    const kind = suited ? card : rankOf(card);
    let gain = answers.get(kind);
    if (gain === undefined) {
      const v = bestFive([...row, card], wild)!.value;
      answers.set(kind, (gain = v > target ? 1 : v === target ? 0.5 : 0));
    }
    sum += gain;
  }
  return deck.length ? sum / deck.length : 0;
}

// ---------------------------------------------------------------------------
// The judgement
// ---------------------------------------------------------------------------

/** The network's answer, before it is made a chance (`chance`). */
function forward(net: Net, x: Float32Array): number {
  const { inputs, h1, h2, w } = net;
  const a = new Float32Array(h1);
  const b = new Float32Array(h2);
  let at = inputs * h1;
  for (let j = 0; j < h1; j++) a[j] = w[at + j]!;
  for (let i = 0; i < inputs; i++) {
    const v = x[i]!;
    if (v !== 0) for (let j = 0, p = i * h1; j < h1; j++) a[j]! += v * w[p + j]!;
  }
  at += h1;
  const bias = at + h1 * h2;
  for (let j = 0; j < h2; j++) b[j] = w[bias + j]!;
  for (let i = 0; i < h1; i++) {
    const v = a[i]!;
    if (v > 0) for (let j = 0, p = at + i * h2; j < h2; j++) b[j]! += v * w[p + j]!;
  }
  let out = w[bias + 2 * h2]!;
  for (let j = 0; j < h2; j++) if (b[j]! > 0) out += b[j]! * w[bias + h2 + j]!;
  return out;
}

const chance = (x: number): number => 1 / (1 + Math.exp(-x));

/** What a position looks like to `me`, to the network that judges it. */
function seen(s: OceansState, me: Seat): Float32Array {
  const between = s.phase === 'handOver';
  const x = new Float32Array(between ? HANDS_INPUTS : ROWS_INPUTS);
  writeDecks(s, me, x);
  if (between) return x;
  x[64] = s.phase === 'flip' ? 1 : 0;
  x[65] = s.phase === 'play' ? catchUp(s) : 0;
  writeRow(s.rows[me], s.decks[me], s.rules.wild, x, 66);
  writeRow(s.rows[other(me)], s.decks[other(me)], s.rules.wild, x, 66 + ROW_INPUTS);
  return x;
}

/** The chance seat `me` wins the game from `s` (a draw is half a win). */
export function winChance(brain: Brain, s: OceansState, me: Seat): number {
  if (s.phase === 'over') return s.winner === null ? 0.5 : s.winner === me ? 1 : 0;
  if (s.phase === 'play') {
    const p = chance(forward(brain.rows, seen(s, s.turn)));
    return s.turn === me ? p : 1 - p;
  }
  // Nobody is behind: both seats' views, weighed evenly, so the two chances always add to one.
  const net = s.phase === 'handOver' ? brain.hands : brain.rows;
  return chance((forward(net, seen(s, me)) - forward(net, seen(s, other(me)))) / 2);
}

/** The seat that is behind, and its chance of winning the game if it draws, and if it folds (null where it may not). */
export interface Look {
  readonly draw: number;
  readonly fold: number | null;
}

/** Weighs the two choices: folding as it stands, and drawing as the average over every card that could come. */
export function look(brain: Brain, s: OceansState): Look {
  const me = s.turn;
  const deck = s.decks[me];
  let sum = 0;
  for (const card of deck) {
    const top = [card, ...deck.filter((c) => c !== card)];
    const decks: OceansState['decks'] = me === 0 ? [top, s.decks[1]] : [s.decks[0], top];
    sum += winChance(brain, applyAction({ ...s, decks }, { type: 'deal' }), me);
  }
  return { draw: sum / deck.length, fold: mayConcede(s) ? winChance(brain, applyAction(s, { type: 'concede' }), me) : null };
}
