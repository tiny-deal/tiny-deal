// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen (Sixty-Six) rules engine. Same design as every other engine here:
 * pure functions over immutable state, deterministic from a seed plus a list
 * of actions, and views that expose only what a seat is entitled to know.
 *
 * See docs/rules-schnapsen.md for the rules this file implements, and the
 * simplifications it names on purpose (auto-win at 66 rather than a bluffable
 * claim; no minimum-strength rule for closing the talon).
 */

import { makeCard, rankOf, suitOf, SUITS, type Card, type Rank, type Suit } from './cards';
import { mulberry32, shuffle } from './rng';

export type Seat = 0 | 1;
export type Phase = 'play' | 'handOver' | 'over';

/** The 20-card pack: A, 10, K, Q, J of each suit. No 9s or lower. */
export const SCHNAPSEN_RANKS: readonly Rank[] = [11, 12, 13, 10, 14];
export const SCHNAPSEN_DECK: readonly Card[] = SUITS.flatMap((s) => SCHNAPSEN_RANKS.map((r) => makeCard(r, s)));
export const HAND_SIZE = 5;
/** Trick points needed to win a hand outright. */
export const POINTS_TO_WIN = 66;
/** Game points (the "Bummerl") needed to win the match. */
export const GAME_TO = 7;

const CARD_POINTS: Partial<Record<Rank, number>> = { 14: 11, 10: 10, 13: 4, 12: 3, 11: 2 };

export function cardPoints(card: Card): number {
  return CARD_POINTS[rankOf(card)]!;
}

export function other(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

export type Action =
  | { type: 'play'; card: Card; marriage?: boolean }
  | { type: 'exchangeTrump' }
  | { type: 'close' }
  | { type: 'next' };

export interface Trick {
  leader: Seat;
  /** cards[0] is the leader's card, cards[1] the follower's. */
  cards: readonly [Card, Card];
  winner: Seat;
  /** Card points this trick was worth, including the +10 last-trick bonus. */
  points: number;
}

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  winner: Seat;
  /** Trick and marriage points each seat had when the hand ended. */
  points: readonly [number, number];
  closedBy: Seat | null;
  /** The closer failed to reach 66 first: the opponent's win is scored off the closer's own points. */
  closerFailed: boolean;
  gamePoints: readonly [number, number];
}

export interface SchnapsenState {
  readonly seed: number;
  readonly handIndex: number;
  readonly dealer: Seat;
  readonly phase: Phase;
  readonly hands: readonly [readonly Card[], readonly Card[]];
  /** Undrawn cards, in draw order. The trump card is drawn last and is not in here. */
  readonly talon: readonly Card[];
  /** The exposed trump card, until it is drawn or exchanged for the trump Jack. */
  readonly trumpCard: Card;
  readonly trumpDrawn: boolean;
  readonly trumpSuit: Suit;
  readonly closed: boolean;
  readonly closedBy: Seat | null;
  readonly leader: Seat;
  readonly turn: Seat;
  /** The current, incomplete trick: [] or [leader's card]. */
  readonly trick: readonly Card[];
  readonly tricks: readonly Trick[];
  /** Running trick + marriage points this hand. */
  readonly points: readonly [number, number];
  /** Suits each seat has declared a marriage in, for narration and re-declare guards. */
  readonly marriages: readonly (readonly Suit[])[];
  /** Game points (the match score). */
  readonly score: readonly [number, number];
  readonly results: readonly HandResult[];
  /** Set once a seat reaches GAME_TO game points. */
  readonly winner: Seat | null;
  /** Every action applied, in order. seed + actions fully define a game. */
  readonly actions: readonly Action[];
}

function handSeed(seed: number, handIndex: number): number {
  return (Math.imul(seed ^ 0x9e3779b9, 1_000_003) + handIndex * 7919) >>> 0;
}

/** A per-seat pair with `seat`'s value increased by `by`. */
function bump(pair: readonly [number, number], seat: Seat, by: number): [number, number] {
  return seat === 0 ? [pair[0] + by, pair[1]] : [pair[0], pair[1] + by];
}

function sortHand(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const s = SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b));
    return s !== 0 ? s : rankOf(b) - rankOf(a);
  });
}

function deal(
  seed: number,
  handIndex: number,
  dealer: Seat,
  score: readonly [number, number],
  results: readonly HandResult[],
  actions: readonly Action[],
): SchnapsenState {
  const deck = shuffle(SCHNAPSEN_DECK, mulberry32(handSeed(seed, handIndex)));
  const hands: [Card[], Card[]] = [[], []];
  for (let i = 0; i < HAND_SIZE * 2; i++) hands[i % 2]!.push(deck[i]!);
  const trumpCard = deck[HAND_SIZE * 2]!;
  const talon = deck.slice(HAND_SIZE * 2 + 1);
  const first = other(dealer);
  return {
    seed,
    handIndex,
    dealer,
    phase: 'play',
    hands: [sortHand(hands[0]), sortHand(hands[1])],
    talon,
    trumpCard,
    trumpDrawn: false,
    trumpSuit: suitOf(trumpCard),
    closed: false,
    closedBy: null,
    leader: first,
    turn: first,
    trick: [],
    tricks: [],
    points: [0, 0],
    marriages: [[], []],
    score,
    results,
    winner: null,
    actions,
  };
}

export function newSchnapsenGame(seed: number, dealer: Seat = 1): SchnapsenState {
  return deal(seed, 0, dealer, [0, 0], [], []);
}

export class SchnapsenIllegalAction extends Error {}

/** True once neither player may draw any more: closed by choice, or the talon and trump card are both gone. */
export function endgame(state: Pick<SchnapsenState, 'closed' | 'talon' | 'trumpDrawn'>): boolean {
  return state.closed || (state.talon.length === 0 && state.trumpDrawn);
}

/** Cards `seat` may legally play right now (empty if not their turn). */
export function legalCards(state: SchnapsenState, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat) return [];
  const hand = state.hands[seat];
  const led = state.trick[0];
  if (led === undefined || !endgame(state)) return [...hand];
  const ledSuit = suitOf(led);
  const same = hand.filter((c) => suitOf(c) === ledSuit);
  if (same.length > 0) {
    const higher = same.filter((c) => rankOf(c) > rankOf(led));
    return higher.length > 0 ? higher : same;
  }
  const trumps = hand.filter((c) => suitOf(c) === state.trumpSuit);
  return trumps.length > 0 ? trumps : [...hand];
}

export function canDeclareMarriage(state: SchnapsenState, seat: Seat, suit: Suit): boolean {
  if (state.phase !== 'play' || state.turn !== seat || state.trick.length !== 0) return false;
  const hand = state.hands[seat];
  const hasKing = hand.some((c) => suitOf(c) === suit && rankOf(c) === 13);
  const hasQueen = hand.some((c) => suitOf(c) === suit && rankOf(c) === 12);
  return hasKing && hasQueen && !state.marriages[seat]!.includes(suit);
}

export function canExchangeTrump(state: SchnapsenState, seat: Seat): boolean {
  if (state.phase !== 'play' || state.turn !== seat || state.trick.length !== 0) return false;
  if (state.closed || state.trumpDrawn) return false;
  return state.hands[seat].some((c) => suitOf(c) === state.trumpSuit && rankOf(c) === 11);
}

export function canClose(state: SchnapsenState, seat: Seat): boolean {
  if (state.phase !== 'play' || state.turn !== seat || state.trick.length !== 0) return false;
  if (state.closed) return false;
  return state.talon.length > 0 || !state.trumpDrawn;
}

/** Who wins a two-card trick: highest trump, else highest card of the suit led. */
export function trickWinner(leadCard: Card, followCard: Card, trump: Suit, leader: Seat): Seat {
  const ls = suitOf(leadCard);
  const fs = suitOf(followCard);
  if (fs === ls) return rankOf(followCard) > rankOf(leadCard) ? other(leader) : leader;
  if (fs === trump) return other(leader);
  return leader;
}

function finishHand(state: SchnapsenState, winner: Seat): SchnapsenState {
  const closerFailed = state.closedBy !== null && state.closedBy !== winner;
  const bracketSeat = closerFailed ? state.closedBy! : other(winner);
  const bracketPoints = state.points[bracketSeat];
  const awarded = bracketPoints === 0 ? 3 : bracketPoints < 33 ? 2 : 1;
  const gamePoints: [number, number] = winner === 0 ? [awarded, 0] : [0, awarded];
  const score: [number, number] = [state.score[0] + gamePoints[0], state.score[1] + gamePoints[1]];
  const result: HandResult = {
    handIndex: state.handIndex,
    dealer: state.dealer,
    winner,
    points: state.points,
    closedBy: state.closedBy,
    closerFailed,
    gamePoints,
  };
  const matchWinner: Seat | null = score[0] >= GAME_TO ? 0 : score[1] >= GAME_TO ? 1 : null;
  return {
    ...state,
    phase: matchWinner === null ? 'handOver' : 'over',
    score,
    results: [...state.results, result],
    winner: matchWinner,
  };
}

/** Apply an action for the player whose turn it is. Throws on illegal actions. */
export function applyAction(state: SchnapsenState, action: Action): SchnapsenState {
  const seat = state.turn;
  const actions = [...state.actions, action];

  switch (state.phase) {
    case 'play': {
      if (action.type === 'exchangeTrump') {
        if (!canExchangeTrump(state, seat)) break;
        const jack = makeCard(11, state.trumpSuit);
        const hands = state.hands.map((h) => [...h]) as [Card[], Card[]];
        hands[seat] = sortHand([...hands[seat]!.filter((c) => c !== jack), state.trumpCard]);
        return { ...state, hands, trumpCard: jack, actions };
      }
      if (action.type === 'close') {
        if (!canClose(state, seat)) break;
        return { ...state, closed: true, closedBy: seat, actions };
      }
      if (action.type === 'play') {
        if (!legalCards(state, seat).includes(action.card)) break;
        let marriages = state.marriages;
        let points = state.points;
        if (action.marriage) {
          const rank = rankOf(action.card);
          const suit = suitOf(action.card);
          if ((rank !== 12 && rank !== 13) || !canDeclareMarriage(state, seat, suit)) break;
          const bonus = suit === state.trumpSuit ? 40 : 20;
          marriages = seat === 0 ? [[...marriages[0]!, suit], marriages[1]!] : [marriages[0]!, [...marriages[1]!, suit]];
          points = bump(points, seat, bonus);
        }
        const hands = state.hands.map((h) => [...h]) as [Card[], Card[]];
        hands[seat] = hands[seat]!.filter((c) => c !== action.card);

        if (state.trick.length === 0) {
          const s: SchnapsenState = { ...state, hands, trick: [action.card], marriages, points, turn: other(seat), actions };
          if (points[seat] >= POINTS_TO_WIN) return finishHand(s, seat);
          return s;
        }

        const leadCard = state.trick[0]!;
        const cards: [Card, Card] = [leadCard, action.card];
        const winnerSeat = trickWinner(leadCard, action.card, state.trumpSuit, state.leader);
        let trickPoints = cardPoints(leadCard) + cardPoints(action.card);

        let talon = state.talon;
        const trumpCard = state.trumpCard;
        let trumpDrawn = state.trumpDrawn;
        if (!state.closed) {
          for (const s of [winnerSeat, other(winnerSeat)]) {
            if (talon.length > 0) {
              hands[s] = sortHand([...hands[s]!, talon[0]!]);
              talon = talon.slice(1);
            } else if (!trumpDrawn) {
              hands[s] = sortHand([...hands[s]!, trumpCard]);
              trumpDrawn = true;
            }
          }
        }

        const lastTrick = hands[0]!.length === 0 && hands[1]!.length === 0;
        if (lastTrick) trickPoints += 10;
        points = bump(points, winnerSeat, trickPoints);
        const trick: Trick = { leader: state.leader, cards, winner: winnerSeat, points: trickPoints };
        const tricks = [...state.tricks, trick];
        const s: SchnapsenState = {
          ...state,
          hands,
          talon,
          trumpCard,
          trumpDrawn,
          trick: [],
          tricks,
          marriages,
          points,
          leader: winnerSeat,
          turn: winnerSeat,
          actions,
        };
        if (points[winnerSeat] >= POINTS_TO_WIN) return finishHand(s, winnerSeat);
        if (lastTrick) {
          // Nobody claimed 66. If the talon ran out on its own, the last-trick
          // bonus guarantees someone did anyway (see docs/rules-schnapsen.md).
          // If a player closed early, the pool in play can be smaller than
          // that, and the rule is not about points at all: the closer bet on
          // reaching 66 first and didn't, so their opponent wins the hand.
          const forced = state.closedBy !== null ? other(state.closedBy) : points[0] >= points[1] ? 0 : 1;
          return finishHand(s, forced);
        }
        return s;
      }
      break;
    }
    case 'handOver': {
      if (action.type === 'next') {
        return deal(state.seed, state.handIndex + 1, other(state.dealer), state.score, state.results, actions);
      }
      break;
    }
    case 'over':
      break;
  }
  throw new SchnapsenIllegalAction(`Illegal ${action.type} by seat ${seat} in phase ${state.phase}`);
}

export function replaySchnapsen(seed: number, dealer: Seat, actions: readonly Action[]): SchnapsenState {
  return actions.reduce((s, a) => applyAction(s, a), newSchnapsenGame(seed, dealer));
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface SchnapsenView {
  seat: Seat;
  phase: Phase;
  dealer: Seat;
  turn: Seat;
  hand: readonly Card[];
  opponentHandSize: number;
  talonSize: number;
  trumpCard: Card;
  trumpDrawn: boolean;
  trumpSuit: Suit;
  closed: boolean;
  closedBy: Seat | null;
  leader: Seat;
  trick: readonly Card[];
  tricks: readonly Trick[];
  points: readonly [number, number];
  marriages: readonly (readonly Suit[])[];
  score: readonly [number, number];
  /** Cards whose location this seat does not know: the opponent's hand and the undrawn talon. */
  unseen: readonly Card[];
  results: readonly HandResult[];
  winner: Seat | null;
}

export function schnapsenView(state: SchnapsenState, seat: Seat): SchnapsenView {
  const mine = new Set(state.hands[seat]);
  const played = new Set<Card>();
  for (const t of state.tricks) for (const c of t.cards) played.add(c);
  for (const c of state.trick) played.add(c);
  // The trump card was exposed before anyone drew it, so its identity is
  // always public even once it has been drawn or exchanged in.
  const known = new Set<Card>([...mine, ...played, state.trumpCard]);
  const unseen = SCHNAPSEN_DECK.filter((c) => !known.has(c));
  return {
    seat,
    phase: state.phase,
    dealer: state.dealer,
    turn: state.turn,
    hand: state.hands[seat],
    opponentHandSize: state.hands[other(seat)].length,
    talonSize: state.talon.length,
    trumpCard: state.trumpCard,
    trumpDrawn: state.trumpDrawn,
    trumpSuit: state.trumpSuit,
    closed: state.closed,
    closedBy: state.closedBy,
    leader: state.leader,
    trick: state.trick,
    tricks: state.tricks,
    points: state.points,
    marriages: state.marriages,
    score: state.score,
    unseen,
    results: state.results,
    winner: state.winner,
  };
}

export function legalCardsFromView(view: SchnapsenView): Card[] {
  if (view.phase !== 'play' || view.turn !== view.seat) return [];
  const led = view.trick[0];
  const isEndgame = view.closed || (view.talonSize === 0 && view.trumpDrawn);
  if (led === undefined || !isEndgame) return [...view.hand];
  const ledSuit = suitOf(led);
  const same = view.hand.filter((c) => suitOf(c) === ledSuit);
  if (same.length > 0) {
    const higher = same.filter((c) => rankOf(c) > rankOf(led));
    return higher.length > 0 ? higher : same;
  }
  const trumps = view.hand.filter((c) => suitOf(c) === view.trumpSuit);
  return trumps.length > 0 ? trumps : [...view.hand];
}

export function canDeclareMarriageFromView(view: SchnapsenView, suit: Suit): boolean {
  if (view.phase !== 'play' || view.turn !== view.seat || view.trick.length !== 0) return false;
  const hasKing = view.hand.some((c) => suitOf(c) === suit && rankOf(c) === 13);
  const hasQueen = view.hand.some((c) => suitOf(c) === suit && rankOf(c) === 12);
  return hasKing && hasQueen && !view.marriages[view.seat]!.includes(suit);
}

export function canExchangeTrumpFromView(view: SchnapsenView): boolean {
  if (view.phase !== 'play' || view.turn !== view.seat || view.trick.length !== 0) return false;
  if (view.closed || view.trumpDrawn) return false;
  return view.hand.some((c) => suitOf(c) === view.trumpSuit && rankOf(c) === 11);
}

export function canCloseFromView(view: SchnapsenView): boolean {
  if (view.phase !== 'play' || view.turn !== view.seat || view.trick.length !== 0) return false;
  if (view.closed) return false;
  return view.talonSize > 0 || !view.trumpDrawn;
}
