// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Exact search over the end of German Whist's building phase, for a player
 * who knows the whole deal: every remaining building trick, every card each
 * side could play in it (and so who takes which stock card), then the exact
 * solver on the scoring phase that results. It answers one question: is there
 * a card that forces a won scoring phase against any defence?
 *
 * Only an oracle (or a single imagined world) knows the whole deal, so this
 * is how the league measures what depth is worth under perfect information
 * (docs/notebook.md, entries 41–42). Searching a world as if it were known is
 * honest only for a player who really knows it.
 */
import { rankOf, suitOf, type Card } from '../engine/cards';
import { legalPlays, other, playCard, TRICKS_TO_WIN, type GameState, type PlayerId } from '../engine/germanWhist';
import { countLogOdds } from './eval/model';
import { FastSolver } from './fastSolver';

class OverBudget extends Error {}

export class EndSearch {
  private nodes = 0;
  /** Scoring phases already solved: hands and leader to "me wins" (shareable between the deals of a decision). */
  private readonly ends: Map<string, boolean>;
  /** Building positions already settled in this search (two orders of play can reach one). */
  private readonly seen = new Map<string, boolean>();
  /** For each count of cards played, the card that last settled a position there: tried first next time. */
  private readonly killers: (Card | undefined)[] = [];
  /** One solver for the whole search, so its table carries from ending to ending. */
  private solver: FastSolver | null = null;

  constructor(
    private readonly me: PlayerId,
    /** Building positions to visit before giving up; the solver's own budget is per scoring phase. */
    private readonly budget = 200_000,
    private readonly solverBudget = 400_000,
    /** A solver to share with other searches of the same decision (its table is true for any question with this trump). */
    shared?: FastSolver,
    /** Solved scoring phases to share likewise: a scoring phase's verdict depends only on the hands and the leader. */
    ends?: Map<string, boolean>,
    /** A clock time (performance.now()) after which the search gives up, as over budget. */
    private readonly deadline = Infinity,
  ) {
    this.solver = shared ?? null;
    this.ends = ends ?? new Map();
  }

  get nodeCount(): number {
    return this.nodes;
  }

  /**
   * A card for `me`, to move in `s`, that forces a won scoring phase: the
   * first such card in `order` (the caller's preference), then any other.
   * Null when no card forces a win, or the search ran over its budget.
   */
  winningCard(s: GameState, order: readonly Card[] = []): Card | null {
    if (s.phase !== 'build' || s.turn !== this.me) return null;
    const moves = this.distinct(s);
    const ranked = [...order.filter((c) => moves.includes(c)), ...moves.filter((c) => !order.includes(c))];
    try {
      for (const c of ranked) if (this.wins(playCard(s, c))) return c;
      return null;
    } catch (e) {
      if (e instanceof OverBudget) return null;
      throw e;
    }
  }

  /**
   * Whether `card`, played by `me` now, forces a won scoring phase; null over
   * budget. Asked of several cards in a row, the search shares its tables.
   */
  forces(s: GameState, card: Card): boolean | null {
    if (s.phase !== 'build' || s.turn !== this.me) return null;
    try {
      return this.wins(playCard(s, card));
    } catch (e) {
      if (e instanceof OverBudget) return null;
      throw e;
    }
  }

  /** Whether `me` can force a won scoring phase from `s`, both sides playing perfectly. */
  private wins(s: GameState): boolean {
    if (s.phase !== 'build') return this.scoring(s);
    // The stock is fixed in order, so its length says which cards are left in it.
    const key = `${s.hands[0].join('')}|${s.hands[1].join('')}|${s.stock.length}|${s.leader}|${s.trick.join('')}`;
    const known = this.seen.get(key);
    if (known !== undefined) return known;
    if (++this.nodes > this.budget || (this.nodes % 256 === 0 && performance.now() > this.deadline)) throw new OverBudget();
    // A position is settled by one card: mine that wins, or theirs that refutes. Try the last one that did, at this depth, first.
    const ply = s.moves.length;
    const killer = this.killers[ply];
    const moves = this.distinct(s);
    const mine = s.turn === this.me;
    // Most promising first, by the card count of the position each move leaves (the answer is exact in any order;
    // a good order finds the deciding card sooner, and so reaches fewer scoring phases).
    if (moves.length > 1) {
      const score = new Map<Card, number>();
      for (const c of moves) {
        const t = playCard(s, c);
        score.set(c, countLogOdds({ hands: [t.hands[0], t.hands[1]], trump: t.trump, leader: t.leader, others: t.stock }, this.me));
      }
      moves.sort((a, b) => (mine ? score.get(b)! - score.get(a)! : score.get(a)! - score.get(b)!));
    }
    if (killer !== undefined && moves.includes(killer)) {
      moves.splice(moves.indexOf(killer), 1);
      moves.unshift(killer);
    }
    let result = !mine;
    for (const c of moves) {
      if (this.wins(playCard(s, c)) === mine) {
        this.killers[ply] = c;
        result = mine;
        break;
      }
    }
    this.seen.set(key, result);
    return result;
  }

  /** The scoring phase that starts at `s`, solved exactly (and remembered). */
  private scoring(s: GameState): boolean {
    const key = `${s.hands[0].join('')}|${s.hands[1].join('')}|${s.leader}`;
    const known = this.ends.get(key);
    if (known !== undefined) return known;
    this.solver ??= new FastSolver(s.trump, this.solverBudget);
    const leaderMakes = this.solver.canForce(s.hands, s.leader, TRICKS_TO_WIN);
    if (leaderMakes === null) throw new OverBudget();
    const mine = s.leader === this.me ? leaderMakes : !leaderMakes;
    this.ends.set(key, mine);
    return mine;
  }

  /**
   * The legal cards of the side to move, one per run of touching cards: two
   * cards of a suit with nothing between them but cards already played (not
   * in either hand, the stock, or the trick) lead to the same futures.
   */
  private distinct(s: GameState): Card[] {
    const legal = legalPlays(s, s.turn);
    const live = new Set<Card>([...s.hands[other(s.turn)], ...s.stock, ...s.trick]);
    const bySuit = new Map<string, Card[]>();
    for (const c of legal) bySuit.set(suitOf(c), [...(bySuit.get(suitOf(c)) ?? []), c]);
    const out: Card[] = [];
    for (const cards of bySuit.values()) {
      const sorted = cards.sort((a, b) => rankOf(a) - rankOf(b));
      out.push(sorted[0]!);
      for (let k = 1; k < sorted.length; k++) {
        const lo = rankOf(sorted[k - 1]!);
        const hi = rankOf(sorted[k]!);
        const suit = suitOf(sorted[k]!);
        const between = [...live].some((c) => suitOf(c) === suit && rankOf(c) > lo && rankOf(c) < hi);
        if (between) out.push(sorted[k]!);
      }
    }
    return out;
  }
}
