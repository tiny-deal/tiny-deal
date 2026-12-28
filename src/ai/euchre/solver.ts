// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Double-dummy solver for Euchre: with every hand visible, how many tricks
 * can team 0 force from here? Alpha-beta over single card plays with a
 * transposition table and equivalent-card pruning. Hands are five cards, so
 * this runs thousands of times per decision without trouble.
 *
 * A sitting-out seat must be given an empty hand.
 */
import { rankOf, type Card, type Suit } from '../../engine/cards';
import { effectiveSuit, isLeftBower, isRightBower, next, teamOf, trickWinner, type Seat, type TrickPlay } from '../../engine/euchre';

export type Hands = readonly [readonly Card[], readonly Card[], readonly Card[], readonly Card[]];

export interface Position {
  hands: Hands;
  trump: Suit;
  /** Cards already on the table this trick, in play order. */
  trick: readonly TrickPlay[];
  turn: Seat;
  sittingOut: Seat | null;
}

class BudgetExceeded extends Error {}

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

/** Total order within an effective suit under trump. */
export function orderKey(card: Card, trump: Suit): number {
  if (isRightBower(card, trump)) return 100;
  if (isLeftBower(card, trump)) return 99;
  return rankOf(card);
}

export class EuchreSolver {
  private nodes = 0;
  private readonly tt = new Map<string, { value: number; flag: 'exact' | 'lower' | 'upper' }>();

  private readonly deadline: number;

  /**
   * Both bounds matter. The node budget keeps a search honest; the clock keeps
   * the *caller* honest, because this runs in a worker that cannot be
   * interrupted — one pathological solve used to wedge the worker for good and
   * freeze the table with a seat left "thinking". A five-card position solves
   * in single-digit milliseconds, so a tenth of a second is already generous.
   */
  constructor(
    private readonly budget = 1_000_000,
    timeLimitMs = 100,
  ) {
    this.deadline = now() + timeLimitMs;
  }

  get nodeCount(): number {
    return this.nodes;
  }

  /** Tricks team 0 can force from `pos`, counting the trick in progress. null if over budget. */
  solve(pos: Position): number | null {
    try {
      return this.search(pos, -1, 6);
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  private playersInHand(pos: Position): number {
    return pos.sittingOut === null ? 4 : 3;
  }

  private nextActive(pos: Position, seat: Seat): Seat {
    let s = next(seat);
    if (s === pos.sittingOut) s = next(s);
    return s;
  }

  private legal(pos: Position): Card[] {
    const hand = pos.hands[pos.turn];
    const led = pos.trick[0];
    if (!led) return [...hand];
    const ledSuit = effectiveSuit(led.card, pos.trump);
    const following = hand.filter((c) => effectiveSuit(c, pos.trump) === ledSuit);
    return following.length > 0 ? following : [...hand];
  }

  /** Drop cards whose next-lower remaining card in the same effective suit is also a candidate. */
  private representatives(cards: Card[], pos: Position): Card[] {
    if (cards.length <= 1) return cards;
    const set = new Set(cards);
    // Cards on the table this trick still matter for who wins it.
    const remaining = [...pos.hands[0], ...pos.hands[1], ...pos.hands[2], ...pos.hands[3], ...pos.trick.map((p) => p.card)];
    const out: Card[] = [];
    for (const c of cards) {
      const es = effectiveSuit(c, pos.trump);
      const k = orderKey(c, pos.trump);
      let lower: Card | null = null;
      let lowerKey = -1;
      for (const o of remaining) {
        if (effectiveSuit(o, pos.trump) !== es) continue;
        const ok = orderKey(o, pos.trump);
        if (ok < k && ok > lowerKey) {
          lowerKey = ok;
          lower = o;
        }
      }
      if (lower !== null && set.has(lower)) continue;
      out.push(c);
    }
    return out;
  }

  private key(pos: Position): string {
    return `${pos.hands[0].join('')}|${pos.hands[1].join('')}|${pos.hands[2].join('')}|${pos.hands[3].join('')}#${pos.trick.map((p) => p.card).join('')}#${pos.turn}`;
  }

  private search(pos: Position, alpha: number, beta: number): number {
    const remaining = pos.hands[0].length + pos.hands[1].length + pos.hands[2].length + pos.hands[3].length;
    if (remaining === 0) return 0;
    if (++this.nodes > this.budget) throw new BudgetExceeded();
    if ((this.nodes & 0x3ff) === 0 && now() > this.deadline) throw new BudgetExceeded();

    const key = this.key(pos);
    const entry = this.tt.get(key);
    if (entry) {
      if (entry.flag === 'exact') return entry.value;
      if (entry.flag === 'lower') alpha = Math.max(alpha, entry.value);
      else beta = Math.min(beta, entry.value);
      if (alpha >= beta) return entry.value;
    }
    const alphaOrig = alpha;
    const betaOrig = beta;

    const maximizing = teamOf(pos.turn) === 0;
    const trump = pos.trump;
    // Ordering: trumps and high cards first; a decent guess at the strongest play.
    const cards = this.representatives(this.legal(pos), pos).sort((a, b) => {
      const ka = orderKey(a, trump) + (effectiveSuit(a, trump) === trump ? 50 : 0);
      const kb = orderKey(b, trump) + (effectiveSuit(b, trump) === trump ? 50 : 0);
      return kb - ka;
    });

    let best = maximizing ? -1 : 7;
    for (const c of cards) {
      const v = this.after(pos, c, alpha, beta);
      if (maximizing) {
        if (v > best) best = v;
        if (best >= beta) break;
        if (best > alpha) alpha = best;
      } else {
        if (v < best) best = v;
        if (best <= alpha) break;
        if (best < beta) beta = best;
      }
    }

    const flag = best <= alphaOrig ? 'upper' : best >= betaOrig ? 'lower' : 'exact';
    this.tt.set(key, { value: best, flag });
    return best;
  }

  /** `after`, for a caller outside the search: null if over budget, as `solve` is. */
  valueAfter(pos: Position, card: Card): number | null {
    try {
      return this.after(pos, card);
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  /** Value (team 0 tricks) after `pos.turn` plays `card`. */
  after(pos: Position, card: Card, alpha = -1, beta = 6): number {
    const hands = pos.hands.map((h, i) => (i === pos.turn ? h.filter((c) => c !== card) : h)) as unknown as Hands;
    const trick = [...pos.trick, { seat: pos.turn, card }];
    if (trick.length < this.playersInHand(pos)) {
      return this.search({ ...pos, hands, trick, turn: this.nextActive(pos, pos.turn) }, alpha, beta);
    }
    const winner = trickWinner(trick, pos.trump);
    const gain = teamOf(winner) === 0 ? 1 : 0;
    return gain + this.search({ ...pos, hands, trick: [], turn: winner }, alpha - gain, beta - gain);
  }
}

/** Tricks still to be played from `pos`, counting the one in progress. */
export function tricksLeft(pos: Position): number {
  return Math.max(...pos.hands.map((h, i) => (i === pos.sittingOut ? 0 : h.length)));
}

export function solveForTeam(pos: Position, team: 0 | 1, solver = new EuchreSolver()): number | null {
  const v = solver.solve(pos);
  if (v === null) return null;
  return team === 0 ? v : tricksLeft(pos) - v;
}
