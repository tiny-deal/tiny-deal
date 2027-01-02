// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t's fast pieces, for the shared engine's playouts (player.ts) and for the levels that play without search:
 *
 * - **A table in numbers** (`Sim`): cards as 0..51 (suit × 13 + rank − 2, suits in S H D C order), mutated in place,
 *   so a playout of a ten-card hand is a few hundred array steps.
 * - **The policy**: a fair player, seeing only its own hand, the cards played, the trick and the bids. It plays to
 *   land its bid: wanting tricks, it wins them as cheaply as it can and leads its sure winners; wanting none, it ducks
 *   under the trick and throws its dangerous cards; once its bid is out of reach, it plays as if it wanted none, or, where
 *   every trick still scores (the Alternate scoring), as if it wanted them all.
 * - **The count**: a bid by adding up what each card is likely to take, the Dealer kept off the forbidden number.
 *
 * None of it looks at another seat's cards, so the same policy plays every seat of an imagined deal.
 */
import { FULL_DECK, rankOf, suitOf, SUITS, type Card, type Suit } from '../../engine/cards';
import { forbiddenFor, tricksAlwaysPay, type OhShtView, type Seat } from '../../engine/ohSht';
import { shuffle, type Rng } from '../../engine/rng';

export const SUIT_INDEX: Record<Suit, number> = { S: 0, H: 1, D: 2, C: 3 };
export const NO_TRUMP = -1;
export const toIdx = (c: Card): number => SUIT_INDEX[suitOf(c)] * 13 + rankOf(c) - 2;
export const toCard = (i: number): Card => FULL_DECK[i]!;
const suit = (i: number) => (i / 13) | 0;
const rank = (i: number) => (i % 13) + 2;

/** A hand in play, in numbers, at a table of `hands.length`. Everything but `hands` is public. */
export interface Sim {
  hands: number[][];
  bids: number[];
  won: number[];
  /** The current trick's cards and who played them, in play order. */
  trick: number[];
  trickSeats: number[];
  turn: number;
  /** Trump's suit index, or `NO_TRUMP`, which no card's suit is. */
  trump: number;
  /** A trick scores even when the bid is missed (`tricksAlwaysPay`). */
  tricksPay: boolean;
  /** 1 for each card already played (public), so the policy can tell a sure winner. */
  gone: Uint8Array;
}

export function copySim(s: Sim): Sim {
  return { hands: s.hands.map((h) => h.slice()), bids: s.bids.slice(), won: s.won.slice(), trick: s.trick.slice(), trickSeats: s.trickSeats.slice(), turn: s.turn, trump: s.trump, tricksPay: s.tricksPay, gone: s.gone.slice() };
}

/** How strong a card is in a trick: a trump beats any other suit; a card off the led suit is nothing. */
const power = (c: number, led: number, trump: number) => (suit(c) === trump ? 100 + rank(c) : suit(c) === led ? rank(c) : -1);

/** Whether no card above `c` in its suit is still out there: not played and not in `hand`. */
function boss(c: number, hand: readonly number[], gone: Uint8Array): boolean {
  const s = suit(c);
  for (let r = rank(c) + 1; r <= 14; r++) {
    const x = s * 13 + r - 2;
    if (!gone[x] && !hand.includes(x)) return false;
  }
  return true;
}

/** The legal cards for `seat`: the led suit if it holds any, else the whole hand. */
export function legalIdx(hand: readonly number[], trick: readonly number[]): number[] {
  if (trick.length === 0) return hand.slice();
  const led = suit(trick[0]!);
  const follow = hand.filter((c) => suit(c) === led);
  return follow.length > 0 ? follow : hand.slice();
}

const lowest = (cs: readonly number[]) => cs.reduce((a, b) => (rank(b) < rank(a) ? b : a));
const highest = (cs: readonly number[]) => cs.reduce((a, b) => (rank(b) > rank(a) ? b : a));

/** The policy's card for the seat to play. */
export function policyCard(s: Sim): number {
  const me = s.turn;
  const hand = s.hands[me]!;
  const legal = legalIdx(hand, s.trick);
  if (legal.length === 1) return legal[0]!;
  const need = s.bids[me]! - s.won[me]!;
  const left = hand.length;
  const missed = need < 0 || need > left;
  const want = missed ? s.tricksPay : need > 0;
  const trump = s.trump;

  if (s.trick.length === 0) {
    const sides = legal.filter((c) => suit(c) !== trump);
    if (want) {
      // Lead a sure winner, trump first; else low from the longest side suit, keeping the high cards.
      const sure = legal.filter((c) => boss(c, hand, s.gone));
      const sureTrump = sure.filter((c) => suit(c) === trump);
      if (sureTrump.length) return highest(sureTrump);
      if (sure.length) return highest(sure);
      if (sides.length === 0) return lowest(legal);
      const bySuit = [0, 1, 2, 3].map((x) => sides.filter((c) => suit(c) === x));
      const longest = bySuit.reduce((a, b) => (b.length > a.length ? b : a));
      return lowest(longest);
    }
    // Wanting none: lead low, never a trump while there is a side card.
    return lowest(sides.length ? sides : legal);
  }

  const led = suit(s.trick[0]!);
  let top = -1;
  for (const c of s.trick) top = Math.max(top, power(c, led, trump));
  const last = s.trick.length === s.hands.length - 1;
  const winners = legal.filter((c) => power(c, led, trump) > top);
  const losers = legal.filter((c) => power(c, led, trump) <= top);

  if (want) {
    if (winners.length === 0) return lowest(legal);
    // Last to play, or a card nobody can beat: win as cheaply as it can.
    if (last) return winners.reduce((a, b) => (power(b, led, trump) < power(a, led, trump) ? b : a));
    const sure = winners.filter((c) => boss(c, hand, s.gone) && (suit(c) === trump || suit(c) === led));
    if (sure.length) return sure.reduce((a, b) => (power(b, led, trump) < power(a, led, trump) ? b : a));
    return winners.reduce((a, b) => (power(b, led, trump) > power(a, led, trump) ? b : a));
  }
  // Wanting none: duck under the trick with the highest card that still loses; throw the dangerous cards when void.
  if (losers.length) {
    const offSuit = losers.filter((c) => suit(c) !== led && suit(c) !== trump);
    if (offSuit.length) return highest(offSuit);
    return losers.reduce((a, b) => (power(b, led, trump) > power(a, led, trump) ? b : a));
  }
  // Every card wins: if it must take the trick anyway, take it with the biggest; else the smallest, hoping to be beaten.
  return last ? winners.reduce((a, b) => (power(b, led, trump) > power(a, led, trump) ? b : a)) : winners.reduce((a, b) => (power(b, led, trump) < power(a, led, trump) ? b : a));
}

/** Play one card for the seat to play, resolving the trick when it is full. */
export function playIdx(s: Sim, c: number): void {
  const seats = s.hands.length;
  const hand = s.hands[s.turn]!;
  hand.splice(hand.indexOf(c), 1);
  s.trick.push(c);
  s.trickSeats.push(s.turn);
  s.gone[c] = 1;
  if (s.trick.length < seats) {
    s.turn = (s.turn + 1) % seats;
    return;
  }
  const led = suit(s.trick[0]!);
  let best = 0;
  for (let i = 1; i < seats; i++) if (power(s.trick[i]!, led, s.trump) > power(s.trick[best]!, led, s.trump)) best = i;
  const winner = s.trickSeats[best]!;
  s.won[winner]!++;
  s.trick = [];
  s.trickSeats = [];
  s.turn = winner;
}

/** The hand played to its end by the policy in every seat. Mutates `s`. */
export function playOut(s: Sim): Sim {
  while (s.trick.length > 0 || s.hands[s.turn]!.length > 0) playIdx(s, policyCard(s));
  return s;
}

// ---------------------------------------------------------------------------
// The count: a bid from the hand alone.
// ---------------------------------------------------------------------------

/** Roughly how many tricks a hand takes: each card's chance, by rank, trump and the hand's size. */
export function countTricks(hand: readonly Card[], trump: Suit | null, size: number): number {
  const bySuit = new Map<Suit, Card[]>(SUITS.map((x) => [x, []]));
  for (const c of hand) bySuit.get(suitOf(c))!.push(c);
  const trumps = trump === null ? 0 : bySuit.get(trump)!.length;
  let est = 0;
  for (const c of hand) {
    const r = rankOf(c);
    const len = bySuit.get(suitOf(c))!.length;
    if (suitOf(c) === trump) est += r === 14 ? 1 : r === 13 ? 0.85 : r === 12 ? 0.7 : r === 11 ? 0.55 : r >= 9 ? 0.4 : 0.3;
    else if (r === 14) est += size <= 2 ? 0.75 : 0.85;
    else if (r === 13) est += len >= 2 ? 0.45 : 0.25;
    else if (r === 12 && len >= 3) est += 0.2;
  }
  // A short side suit lets the trumps ruff.
  if (trumps >= 2) for (const x of SUITS) if (x !== trump && bySuit.get(x)!.length === 0 && size >= 4) est += 0.35;
  return Math.min(size, est);
}

/**
 * What a card of each rank takes with no trump: only four hands of thirteen have none, and every trick in them is
 * somebody's high card or long suit, so the four of each come to its thirteen tricks (notebook 209).
 */
const NO_TRUMP_WORTH: Readonly<Record<number, number>> = { 14: 1.1, 13: 0.85, 12: 0.65, 11: 0.45, 10: 0.2 };

/**
 * How many tricks a seat bidding by the count says its own hand takes. The count above leaves tricks over when there is
 * no trump. The seats imagined round the table still bid by it there: imagined bidding this, truer count, they fight
 * the playouts' every trick, and Hard bids itself short (notebook 209).
 */
export function ownTricks(hand: readonly Card[], trump: Suit | null, size: number): number {
  return trump === null ? Math.min(size, hand.reduce((t, c) => t + (NO_TRUMP_WORTH[rankOf(c)] ?? 0), 0)) : countTricks(hand, trump, size);
}

/** The count's bid for `seat`: the estimate rounded, the Dealer moved off the forbidden number to the nearer side. */
export function countBid(hand: readonly Card[], trump: Suit | null, size: number, bids: readonly (number | null)[], seat: Seat, dealer: Seat, tricks = countTricks): number {
  const est = tricks(hand, trump, size);
  let bid = Math.max(0, Math.min(size, Math.round(est)));
  const no = forbiddenFor(size, bids, seat, dealer);
  if (bid === no) bid = est >= bid ? (bid + 1 <= size ? bid + 1 : bid - 1) : bid - 1 >= 0 ? bid - 1 : bid + 1;
  return bid;
}

// ---------------------------------------------------------------------------
// Imagined deals: the other hands, from what the viewing seat can see.
// ---------------------------------------------------------------------------

/** Each other seat's hand, drawn from the unseen cards; with `reads`, nobody is given a suit it has shown out of. */
export function imagineHands(view: OhShtView, rng: Rng, reads: boolean, voids: readonly Set<Suit>[]): Card[][] {
  const me = view.seat;
  for (let attempt = 0; attempt < 20; attempt++) {
    const pool = shuffle(view.unseen, rng);
    const hands: Card[][] = view.handSizes.map(() => []);
    hands[me] = [...view.hand];
    const order = hands.map((_, s) => s).filter((s) => s !== me).sort((a, b) => (reads ? voids[b]!.size - voids[a]!.size : 0));
    let ok = true;
    for (const s of order) {
      const need = view.handSizes[s as Seat];
      const fits = (c: Card) => !reads || !voids[s]!.has(suitOf(c));
      for (let i = 0; i < pool.length && hands[s]!.length < need; ) {
        if (fits(pool[i]!)) hands[s]!.push(pool.splice(i, 1)[0]!);
        else i++;
      }
      if (hands[s]!.length < need) {
        ok = false;
        break;
      }
    }
    if (ok) return hands;
  }
  // Constraints too tight to meet by chance (rare): deal without them.
  return imagineHands(view, rng, false, voids);
}

/** The table, in numbers, with `hands` as the imagined deal and `bids` as every seat's bid. */
export function simFrom(view: OhShtView, hands: readonly (readonly Card[])[], bids: readonly number[]): Sim {
  const gone = new Uint8Array(52);
  for (const t of view.tricks) for (const p of t.plays) gone[toIdx(p.card)] = 1;
  for (const p of view.trick) gone[toIdx(p.card)] = 1;
  return {
    hands: hands.map((h) => h.map(toIdx)),
    bids: bids.slice(),
    won: [...view.tricksWon],
    trick: view.trick.map((p) => toIdx(p.card)),
    trickSeats: view.trick.map((p) => p.seat),
    turn: view.turn,
    trump: view.trump === null ? NO_TRUMP : SUIT_INDEX[view.trump],
    tricksPay: tricksAlwaysPay(view.rules),
    gone,
  };
}
