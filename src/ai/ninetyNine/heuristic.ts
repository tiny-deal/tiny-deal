// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine heuristics: how to pick three cards to bid with, and how to
 * steer a hand toward taking *exactly* that many tricks.
 *
 * The whole game turns on one number: `need`, the tricks you still have to
 * win, against `left`, the cards you still hold. Wanting a trick and wanting
 * to avoid one are equally common, so every decision here is "win this trick
 * or duck it", then "with which card".
 */

import { rankOf, suitOf, type Card, type Suit } from '../../engine/cards';
import { BID_VALUE, power, trickWinner, type Seat, type TrickPlay } from '../../engine/ninetyNine';
import { shuffle, type Rng } from '../../engine/rng';

/** Three hands of nine, plus the six cards nobody plays. */
export type Hands = readonly [readonly Card[], readonly Card[], readonly Card[]];

export interface Table {
  hands: Hands;
  trump: Suit | null;
  turn: Seat;
  leader: Seat;
  trick: readonly TrickPlay[];
  won: [number, number, number];
}

const next = (s: Seat): Seat => ((s + 1) % 3) as Seat;

/** Cards `seat` may legally play at `table`. */
export function legalAt(table: Table, seat: Seat): Card[] {
  const hand = table.hands[seat];
  const led = table.trick[0];
  if (!led) return [...hand];
  const ledSuit = suitOf(led.card);
  const following = hand.filter((c) => suitOf(c) === ledSuit);
  return following.length > 0 ? following : [...hand];
}

/** Would this card be winning the trick as it stands? */
function winsSoFar(card: Card, table: Table): boolean {
  if (table.trick.length === 0) return true; // leading: nothing to beat yet
  const led = suitOf(table.trick[0]!.card);
  const best = table.trick.reduce((a, b) => (power(b.card, led, table.trump) > power(a.card, led, table.trump) ? b : a));
  return power(card, led, table.trump) > power(best.card, led, table.trump);
}

const byRank = (a: Card, b: Card) => rankOf(a) - rankOf(b);

/**
 * How badly a seat wants the trick in front of it: above one half it should be
 * taking tricks, below it should be ducking. Leading is a weaker signal than
 * following, because the trick is not yet decided.
 */
function appetite(need: number, left: number): number {
  if (left <= 0) return 0;
  return need / left;
}

/**
 * The heuristic policy: one card, given what this seat needs. Used for the
 * easy agent, and as the rollout policy inside the sampling agent.
 */
export function policyCard(table: Table, seat: Seat, need: number, rng?: Rng): Card {
  const legal = legalAt(table, seat);
  if (legal.length === 1) return legal[0]!;
  const left = table.hands[seat].length;
  const want = appetite(need, left);
  const winners = legal.filter((c) => winsSoFar(c, table)).sort(byRank);
  const losers = legal.filter((c) => !winsSoFar(c, table)).sort(byRank);
  const trumpsFirst = (cs: Card[]) => cs.filter((c) => table.trump !== null && suitOf(c) === table.trump);

  // A small amount of noise keeps the easy agent from being a machine.
  const jitter = rng ? rng() * 0.18 - 0.09 : 0;

  if (want + jitter <= 0) {
    // Wants no more tricks: duck as high as it safely can, to shed danger.
    if (losers.length > 0) return losers[losers.length - 1]!;
    // Forced to win: do it with the biggest card, which is the one most likely
    // to win an unwanted trick later anyway.
    return winners[winners.length - 1]!;
  }
  if (want + jitter >= 1) {
    // Needs every remaining trick: take it as cheaply as possible, or shed the
    // smallest card if this trick is already lost.
    if (winners.length > 0) return winners[0]!;
    return losers[0]!;
  }
  // In between: take the trick when the appetite is strong, duck when it is not.
  if (want + jitter >= 0.5) {
    if (winners.length > 0) {
      // Prefer winning with a plain card over spending a trump.
      const plain = winners.filter((c) => table.trump === null || suitOf(c) !== table.trump);
      return (plain.length > 0 ? plain : trumpsFirst(winners))[0]!;
    }
    return losers[0]!;
  }
  if (losers.length > 0) return losers[losers.length - 1]!;
  return winners[winners.length - 1]!;
}

/** Play a table out to the end with the heuristic policy. Returns tricks won. */
export function rollout(table: Table, needs: readonly [number, number, number], rng: Rng): [number, number, number] {
  let t: Table = { ...table, hands: [...table.hands] as unknown as Hands, trick: [...table.trick], won: [...table.won] };
  const remaining = [...needs] as [number, number, number];
  let guard = 0;
  while (t.hands[0].length + t.hands[1].length + t.hands[2].length > 0 && guard++ < 40) {
    const seat = t.turn;
    const card = policyCard(t, seat, remaining[seat], rng);
    const hands = t.hands.map((h, i) => (i === seat ? h.filter((c) => c !== card) : h)) as unknown as Hands;
    const trick = [...t.trick, { seat, card }];
    if (trick.length < 3) {
      t = { ...t, hands, trick, turn: next(seat) };
      continue;
    }
    const winner = trickWinner(trick, t.trump);
    const won = [...t.won] as [number, number, number];
    won[winner] += 1;
    remaining[winner] -= 1;
    t = { ...t, hands, trick: [], won, leader: winner, turn: winner };
  }
  return t.won;
}

/**
 * Deal the unseen cards into two opponent hands, leaving the rest aside. Nine
 * of the thirty-six cards are set aside by the other seats and never appear,
 * so a sampled world must leave some out.
 */
export function sampleHands(mine: readonly Card[], unseen: readonly Card[], me: Seat, sizes: readonly [number, number, number], rng: Rng): Hands {
  const pool = shuffle(unseen, rng);
  const hands: Card[][] = [[], [], []];
  hands[me] = [...mine];
  let i = 0;
  for (const seat of [0, 1, 2] as Seat[]) {
    if (seat === me) continue;
    hands[seat] = pool.slice(i, i + sizes[seat]);
    i += sizes[seat];
  }
  return hands as unknown as Hands;
}

/**
 * How often a nine-card holding lands exactly `bid` tricks when it plays for
 * that number, over sampled deals. This is the question a bid actually asks,
 * so it is the one the bidder should be answering.
 */
export function hitRate(
  hand: readonly Card[],
  trump: Suit | null,
  unseen: readonly Card[],
  leader: Seat,
  me: Seat,
  bid: number,
  samples: number,
  rng: Rng,
  coherent = false,
): number {
  let hits = 0;
  const sizes = [9, 9, 9] as [number, number, number];
  for (let i = 0; i < samples; i++) {
    let hands: Hands;
    // Nobody knows anyone's bid, so the opponents are assumed to be after a
    // middling number of tricks while this seat plays for its own. Coherently,
    // each imagined opponent is dealt twelve and sets aside by the static count.
    const needs = [3, 3, 3] as [number, number, number];
    if (coherent && unseen.length === 24) {
      const pool = shuffle(unseen, rng);
      const dealt: Card[][] = [[], [], []];
      dealt[me] = [...hand];
      let k = 0;
      for (const seat of [0, 1, 2] as Seat[]) {
        if (seat === me) continue;
        const twelve = pool.slice(k, k + 12);
        k += 12;
        const theirs = chooseBid(twelve, trump, [], leader, seat, rng, { samples: 0 });
        dealt[seat] = twelve.filter((c) => !theirs.cards.includes(c));
        needs[seat] = theirs.bid;
      }
      hands = dealt as unknown as Hands;
    } else {
      hands = sampleHands(hand, unseen, me, sizes, rng);
    }
    needs[me] = bid;
    const won = rollout({ hands, trump, turn: leader, leader, trick: [], won: [0, 0, 0] }, needs, rng);
    if (won[me] === bid) hits++;
  }
  return hits / samples;
}

/** A static count for when there is no time to simulate: honours plus length. */
export function countTricks(hand: readonly Card[], trump: Suit | null): number {
  let n = 0;
  for (const suit of ['S', 'H', 'D', 'C'] as Suit[]) {
    const cards = hand.filter((c) => suitOf(c) === suit).sort((a, b) => rankOf(b) - rankOf(a));
    if (cards.length === 0) continue;
    const isTrump = suit === trump;
    cards.forEach((c, i) => {
      const r = rankOf(c);
      // The top of a suit is worth most; a card's value falls with how many
      // higher cards are still out and with how deep in the suit it sits.
      const higherOut = 14 - r - i;
      const base = Math.max(0, 1 - higherOut * 0.3);
      n += isTrump ? Math.min(1, base + 0.3) : base;
    });
    if (isTrump && cards.length >= 4) n += 0.5;
    if (!isTrump && trump !== null && cards.length <= 1) n += 0.2; // a ruff or two
  }
  return n;
}

export interface BidChoice {
  cards: Card[];
  bid: number;
  /** How often the remaining nine landed this bid in simulation, 0 to 1. */
  chance: number;
}

/**
 * Every bid from 0 to 9 is reachable, but each costs three specific cards. For
 * each bid value, find the cheapest three cards that reach it, then keep the
 * bid whose cost leaves a hand that can actually deliver it.
 */
export function bidCandidates(hand: readonly Card[], trump: Suit | null): { cards: Card[]; bid: number }[] {
  const best = new Map<number, { cards: Card[]; loss: number }>();
  // Cheapest-first within a suit: give up low cards before high ones.
  const value = (c: Card) => (trump !== null && suitOf(c) === trump ? rankOf(c) + 6 : rankOf(c));
  for (let i = 0; i < hand.length; i++) {
    for (let j = i + 1; j < hand.length; j++) {
      for (let k = j + 1; k < hand.length; k++) {
        const three = [hand[i]!, hand[j]!, hand[k]!];
        const bid = three.reduce((n, c) => n + BID_VALUE[suitOf(c)], 0);
        const loss = three.reduce((n, c) => n + value(c), 0);
        const held = best.get(bid);
        if (!held || loss < held.loss) best.set(bid, { cards: three, loss });
      }
    }
  }
  return [...best.entries()].map(([bid, v]) => ({ bid, cards: v.cards })).sort((a, b) => a.bid - b.bid);
}

/**
 * Pick the bid: the candidate most likely to come off. Note what is *not*
 * passed to the sampler — the three cards being set aside are out of the deal
 * altogether, so they must not be dealt to an opponent.
 */
export function chooseBid(
  hand: readonly Card[],
  trump: Suit | null,
  unseen: readonly Card[],
  leader: Seat,
  me: Seat,
  rng: Rng,
  opts: { samples: number; coherent?: boolean },
): BidChoice {
  let pick: BidChoice | null = null;
  let bestScore = -Infinity;
  for (const cand of bidCandidates(hand, trump)) {
    const rest = hand.filter((c) => !cand.cards.includes(c));
    let chance: number;
    if (opts.samples > 0) {
      chance = hitRate(rest, trump, unseen, leader, me, cand.bid, opts.samples, rng, opts.coherent);
    } else {
      // No time to simulate: score by how near a static count lands, mapped
      // onto something that reads like a probability.
      chance = Math.max(0, 1 - Math.abs(countTricks(rest, trump) - cand.bid) * 0.45);
    }
    // A hair of preference for the middle: an extreme bid leaves no room for a
    // card to fall wrong, and ties are common with few samples.
    const score = chance - Math.abs(cand.bid - 4) * 0.012;
    if (score > bestScore) {
      bestScore = score;
      pick = { cards: cand.cards, bid: cand.bid, chance };
    }
  }
  return pick!;
}
