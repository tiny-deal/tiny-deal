// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Exact endgame search for Hearts: with every hand visible, what does each
 * seat end the deal on if all four play their own best game?
 *
 * Hearts is not zero-sum — the moon makes it plainly so — and there are no
 * teams, so alpha-beta over a single number does not apply. This is max-n
 * instead: at each node the seat to play picks the move that minimises *its
 * own* final score, and the whole four-vector is passed back up. That is a
 * weaker guarantee than double-dummy Euchre gets, because max-n has no pruning
 * to speak of, which is exactly why this only runs near the end of a deal.
 *
 * Both bounds from the Euchre solver apply for the same reason: a node budget
 * keeps a search honest, and a clock keeps the caller honest, because this runs
 * in a worker that cannot be interrupted.
 */
import { rankOf, suitOf, type Card } from '../../engine/cards';
import { QUEEN_OF_SPADES, trickWinner, type Seat, type TrickPlay } from '../../engine/hearts';
import { legalAt, scoreTaken, type Hands, type Table } from './heuristic';

class BudgetExceeded extends Error {}

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

export type Scores = [number, number, number, number];

/** Cards at which an exact search is worth trying at all. */
export const ENDGAME_CARDS = 16;

export class HeartsEndgame {
  private nodes = 0;
  private readonly memo = new Map<string, Scores>();
  private readonly deadline: number;

  constructor(
    private readonly budget = 400_000,
    timeLimitMs = 60,
  ) {
    this.deadline = now() + timeLimitMs;
  }

  get nodeCount(): number {
    return this.nodes;
  }

  /** Final scores from `table` with everyone playing their own best game, or null if it ran out of room. */
  solve(table: Table): Scores | null {
    try {
      return this.search(table);
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  /**
   * The best card for `seat` and what it leads to. Returned together because
   * the caller wants the card and the search wants the vector.
   */
  best(table: Table, seat: Seat): { card: Card; scores: Scores } | null {
    const legal = dedupe(legalAt(table, seat), table);
    if (legal.length === 0) return null;
    try {
      let bestCard = legal[0]!;
      let bestScores: Scores | null = null;
      for (const card of legal) {
        const scores = this.search(play(table, seat, card));
        if (bestScores === null || scores[seat] < bestScores[seat]) {
          bestScores = scores;
          bestCard = card;
        }
      }
      return { card: bestCard, scores: bestScores! };
    } catch (e) {
      if (e instanceof BudgetExceeded) return null;
      throw e;
    }
  }

  private search(table: Table): Scores {
    if (++this.nodes > this.budget || (this.nodes % 2048 === 0 && now() > this.deadline)) throw new BudgetExceeded();
    if (table.hands.every((h) => h.length === 0)) return scoreTaken(table.taken, table.noJack);

    const key = keyOf(table);
    const hit = this.memo.get(key);
    if (hit) return hit;

    const seat = table.turn;
    let best: Scores | null = null;
    for (const card of dedupe(legalAt(table, seat), table)) {
      const scores = this.search(play(table, seat, card));
      if (best === null || scores[seat] < best[seat]) best = scores;
    }
    const result = best ?? scoreTaken(table.taken, table.noJack);
    this.memo.set(key, result);
    return result;
  }
}

/** Advance one card, resolving a completed trick. */
function play(table: Table, seat: Seat, card: Card): Table {
  const hands = table.hands.map((h, i) => (i === seat ? h.filter((c) => c !== card) : h)) as unknown as Hands;
  const trick: TrickPlay[] = [...table.trick, { seat, card }];
  const heartsBroken = table.heartsBroken || suitOf(card) === 'H';
  if (trick.length < 4) {
    return { ...table, hands, trick, heartsBroken, turn: ((seat + 1) % 4) as Seat };
  }
  const winner = trickWinner(trick);
  const taken = table.taken.map((t, i) => (i === winner ? [...t, ...trick.map((p) => p.card)] : t));
  return { ...table, hands, trick: [], taken, heartsBroken, leader: winner, turn: winner, tricksPlayed: table.tricksPlayed + 1 };
}

/**
 * Cards that are interchangeable here play to the same result, so only one of
 * each run needs searching. Two cards are equivalent when they are adjacent in
 * the same suit among everything still unplayed and neither scores differently
 * — which rules out the queen of spades, and rules out pairing a heart with a
 * non-heart.
 */
function dedupe(legal: readonly Card[], table: Table): Card[] {
  if (legal.length < 2) return [...legal];
  const held = new Set<Card>(table.hands.flat());
  for (const p of table.trick) held.add(p.card);
  const out: Card[] = [];
  const bySuit = new Map<string, Card[]>();
  for (const c of legal) {
    const s = suitOf(c);
    bySuit.set(s, [...(bySuit.get(s) ?? []), c]);
  }
  for (const [, cards] of bySuit) {
    const sorted = [...cards].sort((a, b) => rankOf(a) - rankOf(b));
    let prev: Card | null = null;
    for (const c of sorted) {
      const gapFree =
        prev !== null &&
        c !== QUEEN_OF_SPADES &&
        prev !== QUEEN_OF_SPADES &&
        // Nothing unplayed sits between them, so they are the same card here.
        ![...held].some((x) => suitOf(x) === suitOf(c) && rankOf(x) > rankOf(prev!) && rankOf(x) < rankOf(c));
      if (!gapFree) out.push(c);
      prev = c;
    }
  }
  return out;
}

/** Hands, the trick in progress, and who has taken what: everything that matters. */
function keyOf(table: Table): string {
  return (
    table.hands.map((h) => [...h].sort().join('')).join('|') +
    '/' +
    table.trick.map((p) => `${p.seat}${p.card}`).join('') +
    '/' +
    table.turn +
    // Only the points taken matter to the final score, not which plain cards.
    '/' +
    table.taken.map((t) => t.filter((c) => suitOf(c) === 'H' || c === QUEEN_OF_SPADES || c === 'JD').sort().join('')).join(',')
  );
}
