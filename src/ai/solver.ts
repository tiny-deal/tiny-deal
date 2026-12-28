// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Exact solver for the scoring phase.
 *
 * Once the stock is gone every card is accounted for, so a player with
 * perfect memory knows the opponent's hand. The remaining 13 tricks are then
 * a perfect-information game, small enough to solve with alpha-beta search:
 *
 *  - a node is "start of a trick" with a given leader;
 *  - the leader picks a card, the follower replies, the winner leads on;
 *  - value = tricks the leader can force from here;
 *  - cards of consecutive rank held by the same player are interchangeable,
 *    so only one per run is searched;
 *  - a transposition table caches positions reached by different move orders.
 *
 * The search is budgeted: if it blows the node budget it returns null and the
 * caller falls back to heuristics. In practice a fresh 13-card position solves
 * in a few milliseconds.
 */
import { rankOf, sortCards, suitOf, type Card, type Suit } from '../engine/cards';
import { other, trickWinner, type PlayerId } from '../engine/germanWhist';

type Hands = readonly [readonly Card[], readonly Card[]];

class BudgetExceeded extends Error {}

interface TTEntry {
  value: number;
  flag: 'exact' | 'lower' | 'upper';
}

export class Solver {
  private nodes = 0;
  private readonly tt = new Map<string, TTEntry>();

  constructor(
    private readonly trump: Suit,
    private readonly budget: number = 2_000_000,
    /** A `performance.now()` time past which the search gives up, as if over budget. */
    private readonly deadline: number = Infinity,
  ) {}

  get nodeCount(): number {
    return this.nodes;
  }

  /** Max tricks `leader` can force from the start of a trick. null if over budget. */
  solve(hands: Hands, leader: PlayerId): number | null {
    try {
      return this.value(hands, leader, -1, hands[leader].length + 1);
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  /**
   * Whether `leader` can force at least `need` tricks from the start of a
   * trick: a null-window search, much cheaper than the exact count. null if
   * over budget.
   */
  canForce(hands: Hands, leader: PlayerId, need: number): boolean | null {
    try {
      return this.value(hands, leader, need - 1, need) >= need;
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  /**
   * Tricks `leader` can force by leading `card` now, searched in (alpha, beta).
   * Returns null if over budget.
   */
  valueOfLead(hands: Hands, leader: PlayerId, card: Card, alpha: number, beta: number): number | null {
    try {
      return this.leadValue(hands, leader, card, alpha, beta);
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  /**
   * Tricks the follower can force by replying `reply` to `led`, in (alpha, beta),
   * counting the current trick. Returns null if over budget.
   */
  valueOfReply(hands: Hands, leader: PlayerId, led: Card, reply: Card, alpha: number, beta: number): number | null {
    try {
      return this.replyValueForFollower(hands, leader, led, reply, alpha, beta);
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  // -------------------------------------------------------------------------

  private tick(): void {
    if (++this.nodes > this.budget) throw new BudgetExceeded();
    if ((this.nodes & 1023) === 0 && this.deadline !== Infinity && performance.now() > this.deadline) throw new BudgetExceeded();
  }

  /** One representative per run of consecutive-rank cards held by the same hand. */
  private representatives(cards: readonly Card[], hands: Hands): Card[] {
    if (cards.length <= 1) return [...cards];
    const all = [...hands[0], ...hands[1]];
    const out: Card[] = [];
    const set = new Set(cards);
    for (const c of cards) {
      // c is redundant if the next-lower remaining card of its suit is also a candidate.
      const s = suitOf(c);
      const r = rankOf(c);
      let nextLower: Card | null = null;
      let nextLowerRank = -1;
      for (const o of all) {
        if (suitOf(o) === s) {
          const orr = rankOf(o);
          if (orr < r && orr > nextLowerRank) {
            nextLowerRank = orr;
            nextLower = o;
          }
        }
      }
      if (nextLower !== null && set.has(nextLower)) continue;
      out.push(c);
    }
    return out;
  }

  private legalReplies(hand: readonly Card[], led: Card): Card[] {
    const s = suitOf(led);
    const following = hand.filter((c) => suitOf(c) === s);
    return following.length > 0 ? following : [...hand];
  }

  private remove(hands: Hands, a: Card, b: Card): Hands {
    return [hands[0].filter((c) => c !== a && c !== b), hands[1].filter((c) => c !== a && c !== b)];
  }

  private key(hands: Hands, leader: PlayerId): string {
    return `${hands[0].join('')}|${hands[1].join('')}|${leader}`;
  }

  /** Tricks `leader` can force from the start of a trick, fail-soft alpha-beta. */
  private value(hands: Hands, leader: PlayerId, alpha: number, beta: number): number {
    const n = hands[leader].length;
    if (n === 0) return 0;
    this.tick();

    const key = this.key(hands, leader);
    const entry = this.tt.get(key);
    if (entry) {
      if (entry.flag === 'exact') return entry.value;
      if (entry.flag === 'lower') alpha = Math.max(alpha, entry.value);
      else beta = Math.min(beta, entry.value);
      if (alpha >= beta) return entry.value;
    }
    const alphaOrig = alpha;

    // Move ordering: high cards first tends to find forcing lines quickly.
    const leads = this.representatives(hands[leader], hands).sort((a, b) => {
      const ta = suitOf(a) === this.trump ? 1 : 0;
      const tb = suitOf(b) === this.trump ? 1 : 0;
      if (ta !== tb) return tb - ta;
      return rankOf(b) - rankOf(a);
    });

    let best = -1;
    for (const c of leads) {
      const v = this.leadValue(hands, leader, c, alpha, beta);
      if (v > best) best = v;
      if (best >= beta) break;
      if (best > alpha) alpha = best;
    }

    const flag: TTEntry['flag'] = best <= alphaOrig ? 'upper' : best >= beta ? 'lower' : 'exact';
    this.tt.set(key, { value: best, flag });
    return best;
  }

  /** Tricks `leader` gets (from this trick on) after leading `card`; follower minimises. */
  private leadValue(hands: Hands, leader: PlayerId, card: Card, alpha: number, beta: number): number {
    const follower = other(leader);
    const n = hands[leader].length;
    const replies = this.orderReplies(this.representatives(this.legalReplies(hands[follower], card), hands), card);

    let worst = Infinity;
    for (const r of replies) {
      const winner = trickWinner(card, r, this.trump, leader);
      const next = this.remove(hands, card, r);
      let v: number;
      if (winner === leader) {
        v = 1 + this.value(next, leader, alpha - 1, beta - 1);
      } else {
        v = n - 1 - this.value(next, follower, n - 1 - beta, n - 1 - alpha);
      }
      if (v < worst) worst = v;
      if (worst <= alpha) break;
      if (worst < beta) beta = worst;
    }
    return worst;
  }

  /** Tricks the follower gets (from this trick on) after replying `reply` to `led`. */
  private replyValueForFollower(
    hands: Hands,
    leader: PlayerId,
    led: Card,
    reply: Card,
    alpha: number,
    beta: number,
  ): number {
    const follower = other(leader);
    const n = hands[follower].length; // tricks remaining including this one
    const winner = trickWinner(led, reply, this.trump, leader);
    const next = this.remove(hands, led, reply);
    if (winner === follower) return 1 + this.value(next, follower, alpha - 1, beta - 1);
    return n - 1 - this.value(next, leader, n - 1 - beta, n - 1 - alpha);
  }

  /** Try winning replies first (cheapest winner), then cheapest discards. */
  private orderReplies(replies: Card[], led: Card): Card[] {
    return replies.sort((a, b) => {
      const wa = trickWinner(led, a, this.trump, 0) === 1 ? 1 : 0;
      const wb = trickWinner(led, b, this.trump, 0) === 1 ? 1 : 0;
      if (wa !== wb) return wb - wa;
      return rankOf(a) - rankOf(b);
    });
  }
}

/** Convenience for tests: exact value of a position for the leader. */
export function solvePosition(hands: [Card[], Card[]], trump: Suit, leader: PlayerId): number | null {
  return new Solver(trump).solve([sortCards(hands[0]), sortCards(hands[1])], leader);
}
