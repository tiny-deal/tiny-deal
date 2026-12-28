// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * BlindCount (docs/notebook.md, entries 95–96): the card count from one
 * player's knowledge only. That player's own cards are priced exactly (a
 * card's higher cards against are the live cards above it they do not hold,
 * wherever those are). The opponent's cards are priced by their expectation:
 * the cards known to be theirs (face-up draws they still hold), and for each
 * card the player cannot see, the chance the opponent holds it times its
 * expected price if they do. That price depends on how many of the higher
 * unseen cards they hold too, which, the unseen cards being dealt at random
 * between their hidden hand and the stock, is hypergeometric.
 *
 * Exact in expectation for every feature of the count but the longest side
 * suit (a maximum; its weight is near zero, and it is left out), given that
 * the opponent's hidden cards are a uniform draw from the unseen cards of the
 * suits they have not shown void in. Suits they have shown void in are barred
 * from their hand entirely (a cap above zero is treated as no cap).
 */
import { FULL_DECK, SUITS, rankOf, suitOf, type Card, type Suit } from '../../engine/cards';
import type { PlayerId, PlayerView } from '../../engine/germanWhist';
import { voidCaps } from '../sampling';
import { COUNT_WEIGHTS, weightsAt, type Weights } from './model';
import { BUCKETS } from './static';

/** What one player knows, for pricing: their cards, the opponent's known cards, the unseen ones, and the rest. */
export interface Blind {
  me: PlayerId;
  trump: Suit;
  leader: PlayerId;
  mine: readonly Card[];
  /** The opponent's cards this player can see (face-up draws they still hold). */
  theirs: readonly Card[];
  /** Cards this player cannot see: in the opponent's hidden hand or face down in the stock. */
  unseen: readonly Card[];
  /** How many of the opponent's cards this player cannot see. */
  unknown: number;
  /** Stock cards this player can see (the face-up card). */
  stock: readonly Card[];
  /** Suits the opponent has shown they hold none of among the unseen cards. */
  barred: readonly Suit[];
}

/** A player's knowledge, from their view. */
export function blindOf(view: PlayerView): Blind {
  const caps = voidCaps(view);
  return {
    me: view.player,
    trump: view.trump,
    leader: view.leader,
    mine: view.hand,
    theirs: view.opponentKnown,
    unseen: view.unseen,
    unknown: view.opponentHandSize - view.opponentKnown.length,
    stock: view.faceUp ? [view.faceUp] : [],
    barred: SUITS.filter((s) => caps[s] === 0),
  };
}

const SUIT_INDEX: Record<string, number> = Object.fromEntries(SUITS.map((s, i) => [s, i]));
const CARD_SUIT: Record<string, number> = {};
const CARD_BIT: Record<string, number> = {};
for (const c of FULL_DECK) {
  CARD_SUIT[c] = SUIT_INDEX[suitOf(c)]!;
  CARD_BIT[c] = 1 << (rankOf(c) - 2);
}
const POP = new Uint8Array(1 << 13);
for (let m = 1; m < POP.length; m++) POP[m] = POP[m >> 1]! + (m & 1);
/** ln k!, for the hypergeometric weights. */
const LOG_FACT = new Float64Array(64);
for (let k = 1; k < 64; k++) LOG_FACT[k] = LOG_FACT[k - 1]! + Math.log(k);
const logChoose = (n: number, k: number) => (k < 0 || k > n ? -Infinity : LOG_FACT[n]! - LOG_FACT[k]! - LOG_FACT[n - k]!);
/** P(X = x) for X the number of `a` marked cards among `draw` drawn from `pool`. */
const hyper = (pool: number, a: number, draw: number, x: number) => Math.exp(logChoose(a, x) + logChoose(pool - a, draw - x) - logChoose(pool, draw));

interface Compiled {
  /** A constant for whoever is priced: refitted BlindCount's correction of its self-favour (notebook 107). */
  bias: number;
  lead: number;
  trumps: number;
  voids: number;
  trump: Float64Array;
  side: Float64Array;
}
const COMPILED = new WeakMap<object, Compiled>();
function compile(w: Weights): Compiled {
  let c = COMPILED.get(w);
  if (!c) {
    c = {
      bias: w.bias ?? 0,
      lead: w.lead ?? 0,
      trumps: w.trumps ?? 0,
      voids: w.voids ?? 0,
      trump: Float64Array.from({ length: BUCKETS }, (_, k) => w[`trump${k}`] ?? 0),
      side: Float64Array.from({ length: BUCKETS }, (_, k) => w[`side${k}`] ?? 0),
    };
    COMPILED.set(w, c);
  }
  return c;
}

const toMasks = (cards: readonly Card[], into: Int32Array, at = 0) => {
  for (let k = 0; k < 4; k++) into[at + k] = 0;
  for (const c of cards) into[at + CARD_SUIT[c]!]! |= CARD_BIT[c]!;
};
const above = (m: number, bit: number) => m & ~(bit * 2 - 1) & 0x1fff;

/** Hypergeometric weights, cached: P(X = x), x = 0..a, for `a` marked cards among `draw` drawn from `pool`. */
const HYPER = new Map<number, Float64Array>();
function weightsFor(pool: number, a: number, draw: number): Float64Array {
  const key = (pool * 16 + a) * 16 + draw;
  let h = HYPER.get(key);
  if (!h) {
    h = new Float64Array(a + 1);
    for (let x = 0; x <= a; x++) h[x] = pool > 0 ? hyper(pool, a, draw, x) : x === 0 ? 1 : 0;
    HYPER.set(key, h);
  }
  return h;
}

/**
 * Knowledge as bitmasks, for the hot paths (blindPlayer.ts): sixteen suit masks in one array, mine at 0, the
 * opponent's known cards at 4, the unseen at 8, the visible stock at 12; how many of the opponent's cards are
 * hidden; the suits barred from their hand (a 4-bit mask); trump; whether I lead next.
 */
export interface BlindMasks {
  m: Int32Array;
  unknown: number;
  barred: number;
  trump: number;
  leadMine: boolean;
}

export function masksOf(b: Blind): BlindMasks {
  const m = new Int32Array(16);
  toMasks(b.mine, m, 0);
  toMasks(b.theirs, m, 4);
  toMasks(b.unseen, m, 8);
  toMasks(b.stock, m, 12);
  let barred = 0;
  for (const s of b.barred) barred |= 1 << SUIT_INDEX[s]!;
  return { m, unknown: b.unknown, barred, trump: SUIT_INDEX[b.trump]!, leadMine: b.leader === b.me };
}

/** Building tricks left, as the masks show the stock: the unseen cards not in the opponent's hand, and the face-up card. */
function tricksLeft(k: BlindMasks): number {
  let n = 0;
  for (let s = 0; s < 4; s++) n += POP[k.m[8 + s]!]! + POP[k.m[12 + s]!]!;
  return (n - k.unknown) / 2;
}

/** blindLogOdds, on masks. */
export function blindValue(k: BlindMasks, weights: Weights = COUNT_WEIGHTS): number {
  const w = compile(weightsAt(weights, tricksLeft(k)));
  const m = k.m;
  const trump = k.trump;
  let pool = 0;
  for (let s = 0; s < 4; s++) if (!(k.barred & (1 << s))) pool += POP[m[8 + s]!]!;
  const u = Math.min(k.unknown, pool);
  let mine = 0;
  let theirs = 0;
  for (let s = 0; s < 4; s++) {
    const prices = s === trump ? w.trump : w.side;
    const ms = m[s]!;
    const ts = m[4 + s]!;
    const us = m[8 + s]!;
    const ss = m[12 + s]!;
    // Mine, exactly.
    const against = ts | us | ss;
    for (let bits = ms; bits; bits &= bits - 1) {
      const kk = POP[above(against, bits & -bits)]!;
      mine += prices[kk < BUCKETS ? kk : BUCKETS - 1]!;
    }
    const n = POP[ms]!;
    if (s === trump) mine += w.trumps * n;
    else if (n === 0) mine += w.voids;
    // Theirs, in expectation.
    const open = k.barred & (1 << s) ? 0 : us;
    const sure = ms | ss | (us & ~open);
    for (let bits = ts; bits; bits &= bits - 1) {
      const bit = bits & -bits;
      const fixed = POP[above(sure, bit)]!;
      const a = POP[above(open, bit)]!;
      const h = weightsFor(pool, a, u);
      for (let x = 0; x <= a; x++) {
        const kk = fixed + a - x;
        theirs += h[x]! * prices[kk < BUCKETS ? kk : BUCKETS - 1]!;
      }
    }
    if (u > 0)
      for (let bits = open; bits; bits &= bits - 1) {
        const bit = bits & -bits;
        const fixed = POP[above(sure, bit)]!;
        const a = POP[above(open, bit)]!;
        const h = weightsFor(pool - 1, a, u - 1);
        let e = 0;
        for (let x = 0; x <= a; x++) {
          const kk = fixed + a - x;
          e += h[x]! * prices[kk < BUCKETS ? kk : BUCKETS - 1]!;
        }
        theirs += (u / pool) * e;
      }
    const held = POP[ts]!;
    const mo = POP[open]!;
    if (s === trump) theirs += w.trumps * (held + (pool ? (u * mo) / pool : 0));
    else if (held === 0) theirs += w.voids * (pool ? Math.exp(logChoose(pool - mo, u) - logChoose(pool, u)) : 1);
  }
  return w.bias + w.lead * (k.leadMine ? 1 : -1) + mine - theirs;
}

/** The expected price, in my hand, of one face-down card drawn from the unseen ones (for the loser of a trick). */
export function drawValue(k: BlindMasks, weights: Weights = COUNT_WEIGHTS): number {
  const w = compile(weightsAt(weights, tricksLeft(k)));
  const m = k.m;
  let sum = 0;
  let n = 0;
  for (let s = 0; s < 4; s++) {
    const prices = s === k.trump ? w.trump : w.side;
    const live = m[4 + s]! | m[8 + s]! | m[12 + s]!;
    for (let bits = m[8 + s]!; bits; bits &= bits - 1) {
      const kk = POP[above(live, bits & -bits)]!;
      sum += prices[kk < BUCKETS ? kk : BUCKETS - 1]! + (s === k.trump ? w.trumps : 0);
      n++;
    }
  }
  return n ? sum / n : 0;
}

/** Log-odds that `b.me` wins, by the card count, the opponent's hand taken at its expectation. */
export function blindLogOdds(b: Blind, weights: Weights = COUNT_WEIGHTS): number {
  return blindValue(masksOf(b), weights);
}

/** Where each card sits in the masks: its suit's index and its bit. */
export const cardSuit = (c: Card) => CARD_SUIT[c]!;
export const cardBit = (c: Card) => CARD_BIT[c]!;

/** The chance that `b.me` wins, by BlindCount. */
export const blindChance = (b: Blind, weights: Weights = COUNT_WEIGHTS): number => 1 / (1 + Math.exp(-blindLogOdds(b, weights)));
