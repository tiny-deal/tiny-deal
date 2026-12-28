// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The card count's log-odds, computed on bitmasks (docs/notebook.md, entry
 * 86): the same number as `countLogOdds` over `features` (static.ts, the
 * readable definition, which the lab fits against), at a fraction of the
 * cost. It is the inner loop of every count-family search.
 *
 * Each side's cards are four 13-bit masks, one per suit, bit 0 the two and
 * bit 12 the ace. A card's *higher cards against* is then the number of set
 * bits above it in the opponent's and the stock's mask of its suit.
 */
import { FULL_DECK, SUITS, rankOf, suitOf, type Card } from '../../engine/cards';
import type { PlayerId } from '../../engine/germanWhist';
import { BUCKETS, type Table } from './static';

/** Where each card sits in the masks: its suit's index, and its bit. */
const SUIT_INDEX: Record<string, number> = Object.fromEntries(SUITS.map((s, i) => [s, i]));
const CARD_SUIT: Record<string, number> = {};
const CARD_BIT: Record<string, number> = {};
for (const c of FULL_DECK) {
  CARD_SUIT[c] = SUIT_INDEX[suitOf(c)]!;
  CARD_BIT[c] = 1 << (rankOf(c) - 2);
}

/** Set bits in a 13-bit mask. */
const POP = new Uint8Array(1 << 13);
for (let m = 1; m < POP.length; m++) POP[m] = POP[m >> 1]! + (m & 1);

/** The weights as numbers in fixed slots, compiled once per weights object. */
interface Compiled {
  lead: number;
  longest: number;
  trumps: number;
  voids: number;
  trump: Float64Array;
  side: Float64Array;
}
const COMPILED = new WeakMap<object, Compiled>();
function compile(w: Readonly<Record<string, number>>): Compiled {
  let c = COMPILED.get(w);
  if (!c) {
    c = {
      lead: w.lead ?? 0,
      longest: w.longest ?? 0,
      trumps: w.trumps ?? 0,
      voids: w.voids ?? 0,
      trump: Float64Array.from({ length: BUCKETS }, (_, k) => w[`trump${k}`] ?? 0),
      side: Float64Array.from({ length: BUCKETS }, (_, k) => w[`side${k}`] ?? 0),
    };
    COMPILED.set(w, c);
  }
  return c;
}

const masks = (cards: readonly Card[], into: Int32Array) => {
  into.fill(0);
  for (const c of cards) into[CARD_SUIT[c]!]! |= CARD_BIT[c]!;
};
const A = new Int32Array(4);
const B = new Int32Array(4);
const O = new Int32Array(4);

/** One side's weighted sum: its cards priced by trump-or-side and higher cards against, plus its shape. */
function sideValue(mine: Int32Array, theirs: Int32Array, others: Int32Array, trump: number, w: Compiled): number {
  let v = 0;
  let longest = 0;
  let voids = 0;
  for (let s = 0; s < 4; s++) {
    const m = mine[s]!;
    const against = theirs[s]! | others[s]!;
    const prices = s === trump ? w.trump : w.side;
    for (let bits = m; bits; bits &= bits - 1) {
      const low = bits & -bits;
      // The live cards of this suit above this one that are not mine.
      const k = POP[against & ~(low * 2 - 1) & 0x1fff]!;
      v += prices[k < BUCKETS ? k : BUCKETS - 1]!;
    }
    const n = POP[m]!;
    if (s === trump) v += w.trumps * n;
    else {
      if (n === 0) voids++;
      if (n > longest) longest = n;
    }
  }
  return v + w.voids * voids + w.longest * longest;
}

/** Log-odds that `me` wins from `t` by the plain card count with weights `w`: equal to countLogOdds over `features`. */
export function fastCountLogOdds(t: Table, me: PlayerId, w: Readonly<Record<string, number>>): number {
  const c = compile(w);
  masks(t.hands[me], A);
  masks(t.hands[1 - me]!, B);
  masks(t.others ?? [], O);
  const trump = SUIT_INDEX[t.trump]!;
  return c.lead * (t.leader === me ? 1 : -1) + sideValue(A, B, O, trump, c) - sideValue(B, A, O, trump, c);
}
