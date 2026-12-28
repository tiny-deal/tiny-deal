// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's fast core for search (docs/notebook.md, entries 152–): a deal with every card known, as the
 * search imagines it, in a form cheap enough to play out tens of thousands of times a decision.
 *
 * A card is an integer: suit × 9 + rank, the suits in bid-value order (♦ 0, ♠ 1, ♥ 2, ♣ 3, so a set-aside card's
 * suit index *is* its bid value) and the ranks six to ace as 0 to 8. A hand is four 9-bit masks, one a suit.
 *
 * What lives here:
 * - `Deal`, a mutable perfect-information position, and `play`, which applies a card and settles a full trick;
 * - `choose`, the playout policy: the need against cards left, as `policyCard` (heuristic.ts) has it, but leading
 *   and following with sight of every hand, as a perfect-information playout may;
 * - `playOut`, the whole deal by that policy, and `solve`, max-n over the last few tricks exactly;
 * - `handPoints` and `relative`, what a seat scores and its score less the others' mean;
 * - a fast static count (`countMask`) and a set-aside chooser by it, for imagined opponents' bids.
 */
import { makeCard, rankOf, suitOf, type Card, type Rank, type Suit } from '../../engine/cards';
import type { Rng } from '../../engine/rng';

export const SUIT_INDEX: Record<Suit, number> = { D: 0, S: 1, H: 2, C: 3 };
export const INDEX_SUIT: readonly Suit[] = ['D', 'S', 'H', 'C'];
export const toIdx = (c: Card): number => SUIT_INDEX[suitOf(c)] * 9 + (rankOf(c) - 6);
export const toCard = (i: number): Card => makeCard(((i % 9) + 6) as Rank, INDEX_SUIT[(i / 9) | 0]!);
export const suitIdx = (i: number) => (i / 9) | 0;
export const rankIdx = (i: number) => i % 9;

/** Set bits in a 9-bit mask. */
export function popcount(m: number): number {
  m = m - ((m >>> 1) & 0x55555555);
  m = (m & 0x33333333) + ((m >>> 2) & 0x33333333);
  return (((m + (m >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}
/** The highest and lowest rank in a non-empty mask. */
export const highBit = (m: number) => 31 - Math.clz32(m);
export const lowBit = (m: number) => 31 - Math.clz32(m & -m);

/** A position with every card known: the search's imagined deal. Mutable; `copy` before playing on. */
export interface Deal {
  /** hands[seat * 4 + suit]: the ranks held, as a 9-bit mask. */
  hands: Int32Array;
  /** Trump suit index, or −1 for none. */
  trump: number;
  leader: number;
  turn: number;
  /** The trick so far, in play order: cards, and how many (0–2 between plays). */
  trick: Int32Array;
  inTrick: number;
  won: Int32Array;
  bids: Int32Array;
  /** The declarer's seat, or −1; the premium at stake (30 or 60). */
  declarer: number;
  premium: number;
  /** Cards still to be played, all seats together. */
  left: number;
}

export function copy(d: Deal): Deal {
  return {
    hands: d.hands.slice(),
    trump: d.trump,
    leader: d.leader,
    turn: d.turn,
    trick: d.trick.slice(),
    inTrick: d.inTrick,
    won: d.won.slice(),
    bids: d.bids,
    declarer: d.declarer,
    premium: d.premium,
    left: d.left,
  };
}

export function makeDeal(hands: readonly (readonly Card[])[], o: { trump: Suit | null; leader: number; turn: number; trick: readonly Card[]; won: readonly number[]; bids: readonly number[]; declarer: number; premium: number }): Deal {
  const masks = new Int32Array(12);
  let left = 0;
  hands.forEach((h, s) => {
    for (const c of h) {
      const i = toIdx(c);
      masks[s * 4 + suitIdx(i)]! |= 1 << rankIdx(i);
      left++;
    }
  });
  const trick = new Int32Array(3).fill(-1);
  o.trick.forEach((c, k) => (trick[k] = toIdx(c)));
  return {
    hands: masks,
    trump: o.trump === null ? -1 : SUIT_INDEX[o.trump],
    leader: o.leader,
    turn: o.turn,
    trick,
    inTrick: o.trick.length,
    won: Int32Array.from(o.won),
    bids: Int32Array.from(o.bids),
    declarer: o.declarer,
    premium: o.premium,
    left,
  };
}

export const cardsLeft = (d: Deal, seat: number) => popcount(d.hands[seat * 4]!) + popcount(d.hands[seat * 4 + 1]!) + popcount(d.hands[seat * 4 + 2]!) + popcount(d.hands[seat * 4 + 3]!);

/** A card's strength in a trick led in `led`: trumps above everything, then the led suit, others nothing. */
export const power = (card: number, led: number, trump: number) => {
  const s = suitIdx(card);
  return s === trump ? 100 + rankIdx(card) : s === led ? rankIdx(card) : -1;
};

/** The legal suits for `seat` as a 4-bit set: the led suit if it holds one, else any it holds. */
export function legalSuits(d: Deal, seat: number): number {
  if (d.inTrick > 0) {
    const led = suitIdx(d.trick[0]!);
    if (d.hands[seat * 4 + led] !== 0) return 1 << led;
  }
  let set = 0;
  for (let s = 0; s < 4; s++) if (d.hands[seat * 4 + s] !== 0) set |= 1 << s;
  return set;
}

/** Every legal card for the seat to move, as card indices. */
export function legalList(d: Deal): number[] {
  const seat = d.turn;
  const suits = legalSuits(d, seat);
  const out: number[] = [];
  for (let s = 0; s < 4; s++) {
    if (!(suits & (1 << s))) continue;
    let m = d.hands[seat * 4 + s]!;
    while (m) {
      const r = lowBit(m);
      m &= m - 1;
      out.push(s * 9 + r);
    }
  }
  return out;
}

/** Play `card` for the seat to move; a third card settles the trick. Returns the trick's winner, or −1. */
export function play(d: Deal, card: number): number {
  const seat = d.turn;
  d.hands[seat * 4 + suitIdx(card)]! &= ~(1 << rankIdx(card));
  d.trick[d.inTrick++] = card;
  d.left--;
  if (d.inTrick < 3) {
    d.turn = (seat + 1) % 3;
    return -1;
  }
  const led = suitIdx(d.trick[0]!);
  let best = 0;
  let bestPow = power(d.trick[0]!, led, d.trump);
  for (let k = 1; k < 3; k++) {
    const p = power(d.trick[k]!, led, d.trump);
    if (p > bestPow) {
      bestPow = p;
      best = k;
    }
  }
  const winner = (d.leader + best) % 3;
  d.won[winner]!++;
  d.leader = winner;
  d.turn = winner;
  d.inTrick = 0;
  d.trick[0] = d.trick[1] = d.trick[2] = -1;
  return winner;
}

/** What each seat scores for the deal as it stands, once it is over: tricks, the shared bonus, the premium. */
export function handPoints(d: Deal, out: Float64Array = new Float64Array(3)): Float64Array {
  let made = 0;
  for (let s = 0; s < 3; s++) if (d.won[s] === d.bids[s]) made++;
  const bonus = made === 1 ? 30 : made === 2 ? 20 : made === 3 ? 10 : 0;
  const declarerMade = d.declarer >= 0 && d.won[d.declarer] === d.bids[d.declarer];
  for (let s = 0; s < 3; s++) {
    let p = d.won[s]! + (d.won[s] === d.bids[s] ? bonus : 0);
    if (d.declarer >= 0) {
      if (declarerMade ? s === d.declarer : s !== d.declarer) p += d.premium;
    }
    out[s] = p;
  }
  return out;
}

/** A seat's points less the mean of the other two's: what a three-way match rewards. */
export function relative(points: Float64Array, out: Float64Array = new Float64Array(3)): Float64Array {
  const total = points[0]! + points[1]! + points[2]!;
  for (let s = 0; s < 3; s++) out[s] = points[s]! - (total - points[s]!) / 2;
  return out;
}

/** Can `seat` beat a trick whose best so far is `bestPow` in led suit `led`, given its holding? */
function canBeat(d: Deal, seat: number, led: number, bestPow: number): boolean {
  const own = d.hands[seat * 4 + led]!;
  if (own !== 0) {
    // Following suit: a higher card of it, unless the trick is already trumped.
    if (led === d.trump) return 100 + highBit(own) > bestPow;
    return bestPow < 100 && highBit(own) > bestPow;
  }
  if (d.trump < 0) return false;
  const tr = d.hands[seat * 4 + d.trump]!;
  return tr !== 0 && 100 + highBit(tr) > bestPow;
}

export interface PolicyOptions {
  /** ±jitter on the appetite, as policyCard has it (0.09), for variety between playouts. */
  jitter: number;
  /**
   * The declarer's opponents play to break the bid when that is worth more to them than their own: always against a
   * revelation (60 each), and against a declaration once their own bid is out of reach. Breaking means feeding the
   * declarer tricks once it has its number, and taking them from it while it still needs some.
   */
  spoil?: boolean;
}
export const DEFAULT_POLICY: PolicyOptions = { jitter: 0.09 };

/**
 * The playout policy for the seat to move. Like policyCard: the appetite is the tricks still needed over the cards
 * left, and every play is "win this trick or duck it". Unlike it, the seat sees every hand, so it knows which of its
 * cards are sure to win the trick, and which leads the others can beat.
 */
export function choose(d: Deal, rng: Rng | null, opt: PolicyOptions = DEFAULT_POLICY): number {
  const seat = d.turn;
  const suits = legalSuits(d, seat);
  // A lone legal card.
  let only = -1;
  let count = 0;
  for (let s = 0; s < 4 && count < 2; s++) {
    if (!(suits & (1 << s))) continue;
    const m = d.hands[seat * 4 + s]!;
    count += popcount(m);
    only = s * 9 + lowBit(m);
  }
  if (count === 1) return only;

  const left = cardsLeft(d, seat);
  const need = d.bids[seat]! - d.won[seat]!;
  let want = (left > 0 ? need / left : 0) + (rng && opt.jitter > 0 ? (rng() * 2 - 1) * opt.jitter : 0);
  if (opt.spoil && d.declarer >= 0 && seat !== d.declarer && (d.premium >= 60 || need < 0 || need > left)) {
    // Against the declarer: once it has its number, give it tricks; while it needs some, take them.
    const theirs = d.bids[d.declarer]! - d.won[d.declarer]!;
    want = theirs <= 0 ? 0 : 1;
  }
  const trump = d.trump;
  const n1 = (seat + 1) % 3;
  const n2 = (seat + 2) % 3;

  if (d.inTrick === 0) return lead(d, seat, suits, want, n1, n2);

  const led = suitIdx(d.trick[0]!);
  let bestPow = -2;
  for (let k = 0; k < d.inTrick; k++) bestPow = Math.max(bestPow, power(d.trick[k]!, led, trump));
  const last = d.inTrick === 2;

  // Classify the legal cards: losing, winning for sure, winning so far but beatable by the last seat.
  let sureLow = -1, sureLowPlain = -1, sureHigh = -1, maybeLow = -1, maybeHigh = -1, loseLow = -1, loseHigh = -1;
  let sureLowP = 1e9, sureLowPlainP = 1e9, sureHighP = -1e9, maybeLowP = 1e9, maybeHighP = -1e9, loseLowR = 1e9, loseHighR = -1e9;
  for (let s = 0; s < 4; s++) {
    if (!(suits & (1 << s))) continue;
    let m = d.hands[seat * 4 + s]!;
    while (m) {
      const r = lowBit(m);
      m &= m - 1;
      const c = s * 9 + r;
      const p = power(c, led, trump);
      if (p <= bestPow) {
        // A loser: the low one to keep strength, the high one to shed danger (trumps count as high).
        const key = r + (s === trump ? 20 : 0);
        if (key < loseLowR) { loseLowR = key; loseLow = c; }
        if (key > loseHighR) { loseHighR = key; loseHigh = c; }
        continue;
      }
      const sure = last || !canBeat(d, n1, led, p);
      if (sure) {
        if (p < sureLowP) { sureLowP = p; sureLow = c; }
        if (s !== trump && p < sureLowPlainP) { sureLowPlainP = p; sureLowPlain = c; }
        if (p > sureHighP) { sureHighP = p; sureHigh = c; }
      } else {
        if (p < maybeLowP) { maybeLowP = p; maybeLow = c; }
        if (p > maybeHighP) { maybeHighP = p; maybeHigh = c; }
      }
    }
  }

  if (want >= 0.5) {
    // Wants tricks: take this one surely and cheaply, a plain card before a trump.
    if (sureLowPlain >= 0) return sureLowPlain;
    if (sureLow >= 0) return sureLow;
    // Only a beatable winner: try it when the need is pressing, else keep the strength.
    if (maybeHigh >= 0 && (want >= 0.75 || loseLow < 0)) return maybeHigh;
    if (loseLow >= 0) return loseLow;
    return maybeLow;
  }
  // Wants to duck: shed the highest card that still loses.
  if (loseHigh >= 0) return loseHigh;
  // Forced above the trick: hope the last seat goes over a low one; if it surely wins, win with the biggest.
  if (maybeLow >= 0) return maybeLow;
  return sureHigh;
}

function lead(d: Deal, seat: number, suits: number, want: number, n1: number, n2: number): number {
  const trump = d.trump;
  // For each card: does either other seat hold a card that beats it (a higher one of its suit, or a ruff)?
  let best = -1;
  let bestKey = -1e9;
  for (let s = 0; s < 4; s++) {
    if (!(suits & (1 << s))) continue;
    let m = d.hands[seat * 4 + s]!;
    const o1 = d.hands[n1 * 4 + s]!;
    const o2 = d.hands[n2 * 4 + s]!;
    const ruff1 = s !== trump && trump >= 0 && o1 === 0 && d.hands[n1 * 4 + trump] !== 0;
    const ruff2 = s !== trump && trump >= 0 && o2 === 0 && d.hands[n2 * 4 + trump] !== 0;
    const length = popcount(m);
    while (m) {
      const r = lowBit(m);
      m &= m - 1;
      const above = (o1 >>> (r + 1)) | (o2 >>> (r + 1));
      const beaten = above !== 0 || ruff1 || ruff2;
      const higher = popcount(o1 >>> (r + 1)) + popcount(o2 >>> (r + 1));
      let key: number;
      if (want >= 0.5) {
        // A sure winner, the cheapest first (plain before trump); failing one, low from the longest suit.
        key = !beaten ? 100 - r - (s === trump ? 10 : 0) : length * 2 - r * 0.1;
      } else {
        // A card the others can beat, the more cards over it the better, the highest such (to shed danger).
        key = beaten ? 50 + higher * 3 + r * 0.5 - (s === trump ? 20 : 0) : -r;
      }
      if (key > bestKey) {
        bestKey = key;
        best = s * 9 + r;
      }
    }
  }
  return best;
}

/** Play the deal out by the policy. */
export function playOut(d: Deal, rng: Rng | null, opt: PolicyOptions = DEFAULT_POLICY): Deal {
  while (d.left > 0) play(d, choose(d, rng, opt));
  return d;
}

/**
 * Max-n over the rest of the deal, every hand known: each seat plays the card that leaves it the best relative
 * score, ties broken against the root seat (a cautious reading of indifferent opponents). Returns the points every
 * seat scores on the line so played (relative() turns them into relative scores). For the last few tricks only: the
 * tree grows as the cube of the cards left.
 */
export function solve(d: Deal, root: number): Float64Array {
  if (d.left === 0) return handPoints(d);
  const seat = d.turn;
  const cards = legalList(d);
  let best: Float64Array | null = null;
  let bestOwn = 0;
  let bestRoot = 0;
  for (const c of cards) {
    const child = copy(d);
    play(child, c);
    const v = solve(child, root);
    const total = v[0]! + v[1]! + v[2]!;
    const own = v[seat]! - (total - v[seat]!) / 2;
    const forRoot = v[root]! - (total - v[root]!) / 2;
    if (best === null || own > bestOwn + 1e-9 || (Math.abs(own - bestOwn) <= 1e-9 && forRoot < bestRoot)) {
      best = v;
      bestOwn = own;
      bestRoot = forRoot;
    }
  }
  return best!;
}

// ---------------------------------------------------------------------------------------------------------------
// The static count, on masks: honours plus length, as countTricks (heuristic.ts) has it, by table.
// ---------------------------------------------------------------------------------------------------------------

/** COUNT[mode * 512 + mask]: mode 0 a plain suit with no trump in the deal, 1 a plain suit with one, 2 the trump suit. */
const COUNT = new Float64Array(3 * 512);
for (let mode = 0; mode < 3; mode++) {
  for (let mask = 0; mask < 512; mask++) {
    let n = 0;
    let i = 0;
    const len = popcount(mask);
    for (let r = 8; r >= 0; r--) {
      if (!(mask & (1 << r))) continue;
      const higherOut = 14 - (r + 6) - i;
      const base = Math.max(0, 1 - higherOut * 0.3);
      n += mode === 2 ? Math.min(1, base + 0.3) : base;
      i++;
    }
    if (len > 0) {
      if (mode === 2 && len >= 4) n += 0.5;
      if (mode === 1 && len <= 1) n += 0.2;
    }
    COUNT[mode * 512 + mask] = n;
  }
}

/** The static trick count of a hand given as four suit masks (from `hands` at `offset`). */
export function countMask(hands: Int32Array | readonly number[], offset: number, trump: number): number {
  let n = 0;
  for (let s = 0; s < 4; s++) {
    const mode = trump < 0 ? 0 : s === trump ? 2 : 1;
    n += COUNT[mode * 512 + hands[offset + s]!]!;
  }
  return n;
}

/** How well a set-aside suits the hand it leaves, by the static count: hard@1's static score (heuristic.ts). */
export function staticBidScore(rest: Int32Array | readonly number[], offset: number, trump: number, bid: number): number {
  const chance = Math.max(0, 1 - Math.abs(countMask(rest, offset, trump) - bid) * 0.45);
  return chance - Math.abs(bid - 4) * 0.012;
}

/** Twelve cards (as indices) → the three to set aside by the static score, over all 220. */
export function staticSetAside(twelve: readonly number[], trump: number): [number, number, number] {
  const masks = [0, 0, 0, 0];
  for (const c of twelve) masks[suitIdx(c)]! |= 1 << rankIdx(c);
  let best: [number, number, number] = [twelve[0]!, twelve[1]!, twelve[2]!];
  let bestScore = -1e9;
  const n = twelve.length;
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const a = twelve[i]!, b = twelve[j]!, c = twelve[k]!;
        masks[suitIdx(a)]! &= ~(1 << rankIdx(a));
        masks[suitIdx(b)]! &= ~(1 << rankIdx(b));
        masks[suitIdx(c)]! &= ~(1 << rankIdx(c));
        const score = staticBidScore(masks, 0, trump, suitIdx(a) + suitIdx(b) + suitIdx(c));
        masks[suitIdx(a)]! |= 1 << rankIdx(a);
        masks[suitIdx(b)]! |= 1 << rankIdx(b);
        masks[suitIdx(c)]! |= 1 << rankIdx(c);
        if (score > bestScore) {
          bestScore = score;
          best = [a, b, c];
        }
      }
  return best;
}

/**
 * The log-likelihood of a set-aside under a softmax of the static score over all 220, at inverse temperature
 * `beta`: how plausible a bid is for a hand, for weighting imagined deals.
 */
export function setAsideLogLik(twelve: readonly number[], aside: readonly number[], trump: number, beta: number): number {
  const masks = [0, 0, 0, 0];
  for (const c of twelve) masks[suitIdx(c)]! |= 1 << rankIdx(c);
  const scoreOf = (a: number, b: number, c: number) => {
    masks[suitIdx(a)]! &= ~(1 << rankIdx(a));
    masks[suitIdx(b)]! &= ~(1 << rankIdx(b));
    masks[suitIdx(c)]! &= ~(1 << rankIdx(c));
    const score = staticBidScore(masks, 0, trump, suitIdx(a) + suitIdx(b) + suitIdx(c));
    masks[suitIdx(a)]! |= 1 << rankIdx(a);
    masks[suitIdx(b)]! |= 1 << rankIdx(b);
    masks[suitIdx(c)]! |= 1 << rankIdx(c);
    return score;
  };
  const chosen = scoreOf(aside[0]!, aside[1]!, aside[2]!);
  let max = -1e9;
  const scores: number[] = [];
  const n = twelve.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const s = scoreOf(twelve[i]!, twelve[j]!, twelve[k]!);
    scores.push(s);
    if (s > max) max = s;
  }
  let z = 0;
  for (const s of scores) z += Math.exp(beta * (s - max));
  return beta * (chosen - max) - Math.log(z);
}
