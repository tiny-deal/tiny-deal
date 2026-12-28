// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The scoring phase's exact solver, again, for speed: the same search as
 * solver.ts (alpha-beta, a transposition table, one card per run of touching
 * cards), but with each hand held as four 13-bit masks, one per suit, and
 * positions cached by number instead of by string. Hard v2 asks it thousands
 * of questions a decision, so this is the difference between a quarter of a
 * second and several.
 *
 * Hard v1 keeps solver.ts, so its play (and its league fingerprint) never
 * moves. fastSolver.test.ts holds the two to the same answers.
 */
import { rankOf, suitOf, type Card, type Suit } from '../engine/cards';
import type { PlayerId } from '../engine/germanWhist';

/** A hand: four suit masks, bit r − 2 set for rank r. */
type Masks = [number, number, number, number];

class BudgetExceeded extends Error {}

const SUIT_INDEX: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };
const SHIFT = [1, 2 ** 13, 2 ** 26, 2 ** 39];
const TT_BITS = 18;
const TT_SIZE = 1 << TT_BITS;
const TT_MASK = TT_SIZE - 1;
/**
 * One table for every solver: a solver's entries carry its generation, so a
 * new solver starts with an empty table without clearing or allocating one.
 * Solvers run one at a time (each worker and process has its own copy).
 */
const TT_GEN = new Int32Array(TT_SIZE);
const TT_A = new Float64Array(TT_SIZE);
const TT_B = new Float64Array(TT_SIZE);
const TT_SLOT = new Int32Array(TT_SIZE);
let generation = 0;

/** A well-mixed slot for a position: every bit of both hands reaches the index. */
function slotOf(h: readonly number[], leader: number): number {
  let x = 0x811c9dc5 ^ leader;
  for (let k = 0; k < 8; k++) {
    x = Math.imul(x ^ h[k]!, 0x01000193);
    x ^= x >>> 15;
  }
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  return (x ^ (x >>> 16)) & TT_MASK;
}

function toMasks(cards: readonly Card[]): Masks {
  const m: Masks = [0, 0, 0, 0];
  for (const c of cards) {
    const i = SUIT_INDEX[suitOf(c)];
    m[i] = m[i]! | (1 << (rankOf(c) - 2));
  }
  return m;
}



const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

/** Set bits in a 13-bit suit mask. */
const POP = new Uint8Array(1 << 13);
for (let m = 1; m < POP.length; m++) POP[m] = POP[m >> 1]! + (m & 1);
/**
 * `m`'s bits gathered to the bottom in the order of `all`'s set bits (bit k of the result is set when `all`'s
 * k-th lowest set bit is in `m`): x86's PEXT, by two lookup tables over the low seven and the high six bits.
 */
const PEXT_LO = new Uint8Array(128 * 128);
const PEXT_HI = new Uint8Array(64 * 64);
for (let all = 0; all < 128; all++)
  for (let m = 0; m < 128; m++) {
    let out = 0;
    for (let b = 0, k = 0; b < 7; b++) if (all & (1 << b)) out |= ((m >> b) & 1) << k++;
    PEXT_LO[all * 128 + m] = out;
    if (all < 64 && m < 64) PEXT_HI[all * 64 + m] = out;
  }
const pext13 = (m: number, all: number) => PEXT_LO[(all & 127) * 128 + (m & 127)]! | (PEXT_HI[(all >> 7) * 64 + (m >> 7)]! << POP[all & 127]!);

/** The bits of `m` above the highest bit of `top` (all of `m` when `top` is empty). */
const above = (m: number, top: number) => (top ? m & ~((2 << (31 - Math.clz32(top))) - 1) : m);

export class FastSolver {
  private nodes = 0;
  /**
   * This solver's generation in the shared transposition table (below): a
   * fixed table indexed by a hash of both hands, each slot holding the full
   * position (to tell a hit from a collision) and value × 4 + bound (0 exact,
   * 1 lower, 2 upper). A newer position overwrites an older one in its slot,
   * which costs a re-search, never a wrong answer.
   */
  private readonly gen = ++generation;
  private readonly trump: number;
  private readonly deadline: number;
  /** Both hands, suit masks, seat 0's four then seat 1's: changed in place as cards are played, and restored. */
  private readonly h = [0, 0, 0, 0, 0, 0, 0, 0];
  /** Scratch: both hands in relative ranks, for the table's key. */
  private readonly rel = [0, 0, 0, 0, 0, 0, 0, 0];
  /**
   * Move lists, one set per depth (cards left in each hand), reused at every node of that depth: the search
   * allocates nothing as it runs. A list holds at most thirteen cards; `KEYS` holds the replies' sort keys.
   */
  private readonly LEADS = Array.from({ length: 14 }, () => new Int32Array(16));
  private readonly REST = Array.from({ length: 14 }, () => new Int32Array(16));
  private readonly REPLIES = Array.from({ length: 14 }, () => new Int32Array(16));
  private readonly KEYS = Array.from({ length: 14 }, () => new Int32Array(16));

  constructor(
    trump: Suit,
    private readonly budget = 2_000_000,
    timeLimitMs = Infinity,
  ) {
    this.trump = SUIT_INDEX[trump];
    this.deadline = now() + timeLimitMs;
  }

  get nodeCount(): number {
    return this.nodes;
  }

  /**
   * Set up a new question. One solver may answer many (the budget is per
   * question), and its table carries over between them: an entry is a bound
   * on a position's value, true however the position was reached, so a run
   * of related endings (EndSearch's) shares its work.
   */
  private load(hands: readonly [readonly Card[], readonly Card[]]) {
    this.nodes = 0;
    const a = toMasks(hands[0]);
    const b = toMasks(hands[1]);
    for (let s = 0; s < 4; s++) {
      this.h[s] = a[s]!;
      this.h[4 + s] = b[s]!;
    }
  }

  /** Max tricks `leader` can force from the start of a trick; null over budget. */
  solve(hands: readonly [readonly Card[], readonly Card[]], leader: PlayerId): number | null {
    this.load(hands);
    const n = hands[leader].length;
    try {
      return this.value(leader, n, -1, n + 1);
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  /** Whether `leader` can force at least `need` tricks: a null-window search. null over budget. */
  canForce(hands: readonly [readonly Card[], readonly Card[]], leader: PlayerId, need: number): boolean | null {
    this.load(hands);
    try {
      return this.value(leader, hands[leader].length, need - 1, need) >= need;
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  /** Card codes (suit × 16 + rank bit) of the top of each run of `p`'s touching cards in suit `s`, high first, written to `out` from `len`; the new length. */
  private tops(p: number, s: number, out: Int32Array, len: number): number {
    const mine = this.h[p * 4 + s]!;
    if (!mine) return len;
    const all = this.h[s]! | this.h[4 + s]!;
    let inRun = false;
    for (let b = 12; b >= 0; b--) {
      const bit = 1 << b;
      if (!(all & bit)) continue;
      if (mine & bit) {
        if (!inRun) out[len++] = s * 16 + b;
        inRun = true;
      } else inRun = false;
    }
    return len;
  }

  /** Tricks `leader` can force from the start of a trick, with `n` cards each. */
  private value(leader: number, n: number, alpha: number, beta: number): number {
    if (n === 0) return 0;
    if (++this.nodes > this.budget || (this.nodes % 4096 === 0 && now() > this.deadline)) throw new BudgetExceeded();
    const h = this.h;

    // Quick tricks (notebook 88): bounds on the leader's tricks that need no search.
    // - At most: every trump of the follower's above all of the leader's wins whenever it is played
    //   (led, it is the top trump; following, it is played only on a trump lead, which it beats, or when void, as a ruff).
    // - At least: the leader's trumps above all of the follower's win when led, keeping the lead; if there are enough of
    //   them to draw every trump the follower has, the leader's other trumps and every side card above the follower's
    //   cards of its suit win too, led one after another.
    const follower = 1 - leader;
    const lt = h[leader * 4 + this.trump]!;
    const ft = h[follower * 4 + this.trump]!;
    const upper = n - POP[above(ft, lt)]!;
    if (upper <= alpha) return upper;
    const topTrumps = POP[above(lt, ft)]!;
    let lower = topTrumps;
    if (POP[ft]! <= topTrumps) {
      lower = POP[lt]!;
      for (let s = 0; s < 4; s++) if (s !== this.trump) lower += POP[above(h[leader * 4 + s]!, h[follower * 4 + s]!)]!;
    }
    if (lower >= beta || lower === upper) return lower;

    // The table is keyed by relative rank (notebook 96): only the order of the cards still in play matters, so a
    // position with the 7 gone and one with the 8 gone, all else equal, are one position. Each suit's live cards are
    // renumbered from the bottom, and both hands' masks rewritten in those numbers.
    const r = this.rel;
    for (let s = 0; s < 4; s++) {
      const all = h[s]! | h[4 + s]!;
      r[s] = pext13(h[s]!, all);
      r[4 + s] = pext13(h[4 + s]!, all);
    }
    const a = r[0]! + r[1]! * SHIFT[1]! + r[2]! * SHIFT[2]! + r[3]! * SHIFT[3]!;
    const b = (r[4]! + r[5]! * SHIFT[1]! + r[6]! * SHIFT[2]! + r[7]! * SHIFT[3]!) * 2 + leader;
    const i = slotOf(r, leader);
    if (TT_GEN[i] === this.gen && TT_A[i] === a && TT_B[i] === b) {
      const hit = TT_SLOT[i]!;
      const v = hit >> 2;
      const flag = hit & 3;
      if (flag === 0) return v;
      if (flag === 1) alpha = Math.max(alpha, v);
      else beta = Math.min(beta, v);
      if (alpha >= beta) return v;
    }
    const alphaOrig = alpha;

    // Leads: trumps first, high first, then every other suit's cards by rank, high first (solver.ts's order).
    const leads = this.LEADS[n]!;
    const rest = this.REST[n]!;
    let nLeads = this.tops(leader, this.trump, leads, 0);
    let nRest = 0;
    for (let s = 0; s < 4; s++) if (s !== this.trump) nRest = this.tops(leader, s, rest, nRest);
    // High first, ties in suit order: a stable insertion sort (the lists are a handful long).
    for (let k = 1; k < nRest; k++) {
      const c = rest[k]!;
      let j = k - 1;
      for (; j >= 0 && (rest[j]! & 15) < (c & 15); j--) rest[j + 1] = rest[j]!;
      rest[j + 1] = c;
    }
    for (let k = 0; k < nRest; k++) leads[nLeads++] = rest[k]!;

    let best = -1;
    for (let k = 0; k < nLeads; k++) {
      const c = leads[k]!;
      const v = this.leadValue(leader, n, c >> 4, c & 15, alpha, beta);
      if (v > best) best = v;
      if (best >= beta) break;
      if (best > alpha) alpha = best;
    }

    TT_GEN[i] = this.gen;
    TT_A[i] = a;
    TT_B[i] = b;
    TT_SLOT[i] = best * 4 + (best <= alphaOrig ? 2 : best >= beta ? 1 : 0);
    return best;
  }

  /** Whether reply `c` takes a lead of rank bit `r` (of its own suit, when `following`; else only a trump does). */
  private wins(c: number, r: number, following: boolean): boolean {
    return following ? (c & 15) > r : c >> 4 === this.trump;
  }

  /** The order replies are tried in, lowest first. */
  private replyKey(c: number, r: number, following: boolean): number {
    return (this.wins(c, r, following) ? 0 : 32) + (c >> 4 === this.trump ? 16 : 0) + (c & 15);
  }

  /** Tricks the leader gets from here after leading suit `s`, rank bit `r`; the follower minimises. */
  private leadValue(leader: number, n: number, s: number, r: number, alpha: number, beta: number): number {
    const follower = 1 - leader;
    const h = this.h;
    // Replies: one per run of touching cards, following suit if they can; winners first (cheapest), then cheapest losers.
    const replies = this.REPLIES[n]!;
    const keys = this.KEYS[n]!;
    const following = h[follower * 4 + s]! !== 0;
    let nReplies = 0;
    if (following) nReplies = this.tops(follower, s, replies, 0);
    else for (let t = 0; t < 4; t++) nReplies = this.tops(follower, t, replies, nReplies);
    for (let k = 0; k < nReplies; k++) keys[k] = this.replyKey(replies[k]!, r, following);
    // Winners first, then non-trumps before trumps, then low before high; stable, as above.
    for (let k = 1; k < nReplies; k++) {
      const c = replies[k]!;
      const key = keys[k]!;
      let j = k - 1;
      for (; j >= 0 && keys[j]! > key; j--) {
        replies[j + 1] = replies[j]!;
        keys[j + 1] = keys[j]!;
      }
      replies[j + 1] = c;
      keys[j + 1] = key;
    }

    const li = leader * 4 + s;
    const lead = 1 << r;
    let worst = Infinity;
    h[li] = h[li]! & ~lead;
    for (let k = 0; k < nReplies; k++) {
      const c = replies[k]!;
      const fi = follower * 4 + (c >> 4);
      const reply = 1 << (c & 15);
      h[fi] = h[fi]! & ~reply;
      let v: number;
      if (!this.wins(c, r, following)) v = 1 + this.value(leader, n - 1, alpha - 1, beta - 1);
      else v = n - 1 - this.value(follower, n - 1, n - 1 - beta, n - 1 - alpha);
      h[fi] = h[fi]! | reply;
      if (v < worst) worst = v;
      if (worst <= alpha) break;
      if (worst < beta) beta = worst;
    }
    h[li] = h[li]! | lead;
    return worst;
  }
}
