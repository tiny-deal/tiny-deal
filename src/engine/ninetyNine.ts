// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine rules engine. Same design as the other engines here: pure
 * functions over immutable state, deterministic from a seed plus a list of
 * actions, and views that expose only what a seat is entitled to know.
 *
 * The information rule that shapes everything: a bid is three cards set aside
 * face down, so nobody knows anyone else's contract unless they declare. The
 * view keeps that honest, which is what makes the AI's job interesting.
 *
 * See docs/rules-ninety-nine.md for the rules this file implements.
 */

import { makeCard, rankOf, sortCards, suitOf, SUITS, type Card, type Rank, type Suit } from './cards';
import type { HouseRules } from './houseRules';
import { mulberry32, shuffle } from './rng';

export type Seat = 0 | 1 | 2;
export const SEATS: readonly Seat[] = [0, 1, 2];
export type NinetyNinePhase = 'bid' | 'declare' | 'play' | 'handOver' | 'over';

/** Ace down to six: thirty-six cards, the whole pack dealt to three players. */
export const NN_RANKS: readonly Rank[] = [6, 7, 8, 9, 10, 11, 12, 13, 14];
export const NN_DECK: readonly Card[] = SUITS.flatMap((s) => NN_RANKS.map((r) => makeCard(r, s)));

export const HAND_SIZE = 12;
export const BID_CARDS = 3;
export const TRICKS = 9;
export const GAME_TO = 100;

/** What each suit is worth when set aside as part of a bid. */
export const BID_VALUE: Record<Suit, number> = { D: 0, S: 1, H: 2, C: 3 };

/**
 * Trump for a deal follows how many players made their bid in the one before,
 * on the same ladder as the bid values. The first deal of a game has no trump.
 */
export const TRUMP_FOR_MADE: readonly Suit[] = ['D', 'S', 'H', 'C'];

/** How much a declaration is worth, to the declarer or to each opponent. */
export const PREMIUM = { declare: 30, reveal: 60 } as const;

export type Declaration = 'declare' | 'reveal';

/** What a table may choose (docs/rules-ninety-nine.md, *Table rules*). */
export interface NinetyNineRules {
  /** Premium bids: none at all, as Parlett's trump rule has them (the deal's trump stands), or the one that stands names trump. */
  readonly premium: 'off' | 'on' | 'calls';
}
export const NN_RULES: NinetyNineRules = { premium: 'on' };
export const NN_HOUSE: HouseRules = {
  versions: [1],
  rules: [
    {
      key: 'premium',
      label: 'Premium Bids',
      choices: [
        { value: 'off', label: 'Off' },
        { value: 'on', label: 'On' },
        { value: 'calls', label: 'Call Trump' },
      ],
      default: 'on',
    },
  ],
};

export type Action =
  /** Set three cards aside, face down: the suits are the bid. */
  | { type: 'bid'; cards: readonly Card[] }
  /**
   * Offer to declare or reveal; or decline. The deal's trump stands (the owner, 2026-10-24), unless the table's
   * premium bids call trump: then every offer names `trump`, and the one that stands sets it. An offer that names one
   * under the usual rules sets it too, as every offer did before then, so old records replay exactly.
   */
  | { type: 'offer'; declaration: Declaration; trump?: Suit }
  | { type: 'decline' }
  | { type: 'play'; card: Card }
  | { type: 'next' };

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface NinetyNineTrick {
  leader: Seat;
  plays: readonly TrickPlay[];
  winner: Seat;
}

export interface SeatResult {
  bid: number;
  tricks: number;
  made: boolean;
  /** Points this seat scored this deal, and where they came from. */
  points: number;
  fromTricks: number;
  fromBonus: number;
  fromPremium: number;
}

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  trump: Suit | null;
  declarer: Seat | null;
  declaration: Declaration | null;
  /** The three cards each seat set aside, revealed at scoring. */
  bidCards: readonly (readonly Card[])[];
  seats: readonly [SeatResult, SeatResult, SeatResult];
  /** How many seats made their bid; sets the next deal's trump. */
  made: number;
}

export interface NinetyNineState {
  readonly seed: number;
  readonly handIndex: number;
  readonly dealer: Seat;
  readonly phase: NinetyNinePhase;
  /** Twelve cards until the bid is set aside, then the nine that get played. */
  readonly hands: readonly [readonly Card[], readonly Card[], readonly Card[]];
  /** The three cards each seat set aside; empty until they have bid. */
  readonly bidCards: readonly [readonly Card[], readonly Card[], readonly Card[]];
  readonly bids: readonly [number | null, number | null, number | null];
  readonly trump: Suit | null;
  readonly declarer: Seat | null;
  readonly declaration: Declaration | null;
  /** Seats that have already answered the declaration round, in order. */
  readonly offers: readonly { seat: Seat; declaration: Declaration | null; trump?: Suit }[];
  readonly leader: Seat;
  readonly turn: Seat;
  readonly trick: readonly TrickPlay[];
  readonly tricks: readonly NinetyNineTrick[];
  readonly tricksWon: readonly [number, number, number];
  readonly score: readonly [number, number, number];
  readonly results: readonly HandResult[];
  readonly actions: readonly Action[];
  readonly winner: Seat | null;
  /** The table's rules; the usual ones unless the game was dealt by others. */
  readonly rules: NinetyNineRules;
}

export function next(seat: Seat): Seat {
  return ((seat + 1) % 3) as Seat;
}

/** Eldest hand: the player to the dealer's left, who bids and leads first. */
export function eldest(dealer: Seat): Seat {
  return next(dealer);
}

export function bidOf(cards: readonly Card[]): number {
  return cards.reduce((n, c) => n + BID_VALUE[suitOf(c)], 0);
}

/** Every bid reachable with three of these cards, cheapest suits first. */
export function bidIsReachable(bid: number): boolean {
  return Number.isInteger(bid) && bid >= 0 && bid <= 9;
}

export function power(card: Card, ledSuit: Suit, trump: Suit | null): number {
  const s = suitOf(card);
  if (trump !== null && s === trump) return 100 + rankOf(card);
  return s === ledSuit ? rankOf(card) : -1;
}

export function trickWinner(plays: readonly TrickPlay[], trump: Suit | null): Seat {
  const led = suitOf(plays[0]!.card);
  let best = plays[0]!;
  for (const p of plays.slice(1)) {
    if (power(p.card, led, trump) > power(best.card, led, trump)) best = p;
  }
  return best.seat;
}

/** The trump a fresh deal starts with, before any declaration. */
function defaultTrump(results: readonly HandResult[]): Suit | null {
  const last = results[results.length - 1];
  return last === undefined ? null : (TRUMP_FOR_MADE[last.made] ?? null);
}

function deal(seed: number, handIndex: number, dealer: Seat, results: readonly HandResult[], rules: NinetyNineRules): NinetyNineState {
  const rng = mulberry32((seed ^ (handIndex * 0x9e3779b1)) >>> 0);
  const pack = shuffle(NN_DECK, rng);
  const hands = [sortCards(pack.slice(0, 12)), sortCards(pack.slice(12, 24)), sortCards(pack.slice(24, 36))] as const;
  return {
    seed,
    handIndex,
    dealer,
    phase: 'bid',
    hands: hands as NinetyNineState['hands'],
    bidCards: [[], [], []],
    bids: [null, null, null],
    trump: defaultTrump(results),
    declarer: null,
    declaration: null,
    offers: [],
    leader: eldest(dealer),
    turn: eldest(dealer),
    trick: [],
    tricks: [],
    tricksWon: [0, 0, 0],
    score: [0, 0, 0],
    results,
    actions: [],
    winner: null,
    rules,
  };
}

export function newNinetyNineGame(seed: number, dealer: Seat = 2, rules: NinetyNineRules = NN_RULES): NinetyNineState {
  return deal(seed, 0, dealer, [], rules);
}

/** Cards `seat` may legally play right now. Empty unless it is their turn. */
export function legalCards(state: NinetyNineState, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat) return [];
  const hand = state.hands[seat];
  const led = state.trick[0];
  if (!led) return [...hand];
  const ledSuit = suitOf(led.card);
  const following = hand.filter((c) => suitOf(c) === ledSuit);
  return following.length > 0 ? following : [...hand];
}

/** Is this a legal set of three cards for `seat` to set aside? */
export function isLegalBid(state: NinetyNineState, seat: Seat, cards: readonly Card[]): boolean {
  if (state.phase !== 'bid' || state.turn !== seat) return false;
  if (cards.length !== BID_CARDS) return false;
  if (new Set(cards).size !== BID_CARDS) return false;
  return cards.every((c) => state.hands[seat].includes(c));
}

/** The premium on offer to `seat` right now, or null once the round is past them. */
export function canOffer(state: NinetyNineState, seat: Seat): boolean {
  return state.phase === 'declare' && state.turn === seat;
}

function scoreHand(state: NinetyNineState): NinetyNineState {
  const bids = state.bids.map((b) => b ?? 0) as [number, number, number];
  const madeSeats = SEATS.filter((s) => state.tricksWon[s] === bids[s]);
  const bonus = madeSeats.length === 1 ? 30 : madeSeats.length === 2 ? 20 : madeSeats.length === 3 ? 10 : 0;
  const premium = state.declaration === null ? 0 : PREMIUM[state.declaration];
  const declarerMade = state.declarer !== null && madeSeats.includes(state.declarer);

  const seats = SEATS.map((s) => {
    const fromTricks = state.tricksWon[s];
    const made = madeSeats.includes(s);
    const fromBonus = made ? bonus : 0;
    // A declaration pays the declarer for success, or both opponents for failure.
    let fromPremium = 0;
    if (state.declarer !== null) {
      if (declarerMade && s === state.declarer) fromPremium = premium;
      else if (!declarerMade && s !== state.declarer) fromPremium = premium;
    }
    return { bid: bids[s], tricks: fromTricks, made, fromTricks, fromBonus, fromPremium, points: fromTricks + fromBonus + fromPremium };
  }) as unknown as readonly [SeatResult, SeatResult, SeatResult];

  const result: HandResult = {
    handIndex: state.handIndex,
    dealer: state.dealer,
    trump: state.trump,
    declarer: state.declarer,
    declaration: state.declaration,
    bidCards: state.bidCards.map((c) => [...c]),
    seats,
    made: madeSeats.length,
  };
  const score = SEATS.map((s) => state.score[s] + seats[s].points) as unknown as readonly [number, number, number];
  const best = Math.max(...score);
  const winner = best >= GAME_TO ? (SEATS.find((s) => score[s] === best) ?? null) : null;
  return {
    ...state,
    phase: winner === null ? 'handOver' : 'over',
    score,
    results: [...state.results, result],
    winner,
  };
}

export function applyAction(state: NinetyNineState, action: Action): NinetyNineState {
  const s = { ...state, actions: [...state.actions, action] };

  switch (action.type) {
    case 'bid': {
      const seat = state.turn;
      if (!isLegalBid(state, seat, action.cards)) throw new Error('illegal bid');
      const set = new Set(action.cards);
      const hands = state.hands.map((h, i) => (i === seat ? h.filter((c) => !set.has(c)) : h)) as unknown as NinetyNineState['hands'];
      const bidCards = state.bidCards.map((c, i) => (i === seat ? sortCards(action.cards) : c)) as unknown as NinetyNineState['bidCards'];
      const bids = [...state.bids] as [number | null, number | null, number | null];
      bids[seat] = bidOf(action.cards);
      const everyoneBid = bids.every((b) => b !== null);
      return {
        ...s,
        hands,
        bidCards,
        bids,
        // Bidding runs from eldest round the table, then the declaration round
        // starts from eldest again, if the table plays with premium bids.
        phase: !everyoneBid ? 'bid' : state.rules.premium === 'off' ? 'play' : 'declare',
        turn: everyoneBid ? eldest(state.dealer) : next(seat),
      };
    }

    case 'offer':
    case 'decline': {
      const seat = state.turn;
      if (!canOffer(state, seat)) throw new Error('not offering');
      if (action.type === 'offer' && state.rules.premium === 'calls' && !SUITS.includes(action.trump!)) throw new Error('an offer names trump');
      const declaration = action.type === 'offer' ? action.declaration : null;
      const offers = [...state.offers, action.type === 'offer' && action.trump !== undefined ? { seat, declaration, trump: action.trump } : { seat, declaration }];
      // Everyone answers without seeing the others' answers (views hide them until the round closes), so taking
      // them in turn order is the same as taking them at once. Then the precedence: a revelation beats a
      // declaration wherever it sits, and among equal offers the seat nearest the dealer's left stands.
      const best = offers.reduce<{ seat: Seat; declaration: Declaration; trump?: Suit } | null>((acc, o) => {
        if (o.declaration === null) return acc;
        const rank = o.declaration === 'reveal' ? 2 : 1;
        const accRank = acc === null ? 0 : acc.declaration === 'reveal' ? 2 : 1;
        return rank > accRank ? { seat: o.seat, declaration: o.declaration, trump: o.trump } : acc;
      }, null);
      const done = offers.length === 3;
      return {
        ...s,
        offers,
        phase: done ? 'play' : 'declare',
        turn: done ? eldest(state.dealer) : next(seat),
        declarer: done ? (best?.seat ?? null) : null,
        declaration: done ? (best?.declaration ?? null) : null,
        trump: done && best?.trump !== undefined ? best.trump : state.trump,
      };
    }

    case 'play': {
      const seat = state.turn;
      if (!legalCards(state, seat).includes(action.card)) throw new Error('illegal card');
      const hands = state.hands.map((h, i) => (i === seat ? h.filter((c) => c !== action.card) : h)) as unknown as NinetyNineState['hands'];
      const trick = [...state.trick, { seat, card: action.card }];
      if (trick.length < 3) {
        return { ...s, hands, trick, turn: next(seat) };
      }
      const winner = trickWinner(trick, state.trump);
      const tricksWon = [...state.tricksWon] as [number, number, number];
      tricksWon[winner] += 1;
      const done: NinetyNineState = {
        ...s,
        hands,
        trick: [],
        tricks: [...state.tricks, { leader: state.leader, plays: trick, winner }],
        tricksWon,
        leader: winner,
        turn: winner,
      };
      return done.tricks.length === TRICKS ? scoreHand(done) : done;
    }

    case 'next': {
      if (state.phase !== 'handOver') throw new Error('hand is not over');
      const dealer = next(state.dealer);
      const fresh = deal(state.seed, state.handIndex + 1, dealer, state.results, state.rules);
      return { ...fresh, score: state.score, actions: [...state.actions, action] };
    }
  }
}

export function replayNinetyNine(seed: number, dealer: Seat, actions: readonly Action[]): NinetyNineState {
  let state = newNinetyNineGame(seed, dealer);
  for (const a of actions) state = applyAction(state, a);
  return state;
}

// ---------------------------------------------------------------------------
// Views: what one seat is entitled to know.
// ---------------------------------------------------------------------------

export interface NinetyNineView {
  seat: Seat;
  phase: NinetyNinePhase;
  /** Your cards: twelve while bidding, then the nine you play. */
  hand: readonly Card[];
  /** Your own three set-aside cards, and your own bid. */
  myBidCards: readonly Card[];
  myBid: number | null;
  trump: Suit | null;
  dealer: Seat;
  leader: Seat;
  turn: Seat;
  trick: readonly TrickPlay[];
  /** Completed tricks of this deal, as everyone saw them. */
  tricks: readonly NinetyNineTrick[];
  tricksWon: readonly [number, number, number];
  /** How many cards each seat still holds. */
  handSizes: readonly [number, number, number];
  /** A seat's bid, but only if they declared it. */
  knownBids: readonly (number | null)[];
  declarer: Seat | null;
  declaration: Declaration | null;
  /** A revealed hand is public; otherwise null. */
  revealedHand: readonly Card[] | null;
  /**
   * The declaration round's answers. They are given all at once (the owner's ruling, 2026-10-16): while the round
   * is open a seat sees only its own; once it closes, everyone's, and the precedence has settled who stands.
   */
  offers: NinetyNineState['offers'];
  /** Cards nobody can see yet, from this seat's point of view. */
  unseen: readonly Card[];
  score: readonly [number, number, number];
  /** Trump the next deal would use, which is public: it follows this deal. */
  results: readonly HandResult[];
  rules: NinetyNineRules;
}

export function ninetyNineView(state: NinetyNineState, seat: Seat): NinetyNineView {
  const played = state.tricks.flatMap((t) => t.plays.map((p) => p.card));
  const onTable = state.trick.map((p) => p.card);
  const revealedSeat = state.declaration === 'reveal' ? state.declarer : null;
  const revealedHand = revealedSeat !== null && revealedSeat !== seat ? state.hands[revealedSeat] : null;

  // What this seat cannot see: every card except its own, the ones already
  // played, a revealed hand, and any declared bid cards.
  const seen = new Set<Card>([...state.hands[seat], ...state.bidCards[seat], ...played, ...onTable]);
  if (revealedHand) for (const c of revealedHand) seen.add(c);
  if (state.declarer !== null) for (const c of state.bidCards[state.declarer]) seen.add(c);
  const unseen = NN_DECK.filter((c) => !seen.has(c));

  const knownBids = SEATS.map((x) => {
    if (x === seat) return state.bids[x];
    return state.declarer === x ? state.bids[x] : null;
  });

  return {
    seat,
    phase: state.phase,
    hand: state.hands[seat],
    myBidCards: state.bidCards[seat],
    myBid: state.bids[seat],
    trump: state.trump,
    dealer: state.dealer,
    leader: state.leader,
    turn: state.turn,
    trick: state.trick,
    tricks: state.tricks,
    tricksWon: state.tricksWon,
    handSizes: [state.hands[0].length, state.hands[1].length, state.hands[2].length],
    knownBids,
    declarer: state.declarer,
    declaration: state.declaration,
    revealedHand,
    offers: state.phase === 'declare' ? state.offers.filter((o) => o.seat === seat) : state.offers,
    unseen,
    score: state.score,
    results: state.results,
    rules: state.rules,
  };
}

/** The trumps an offer may name, or the deal's own where it names none. */
export function offerTrumps(view: NinetyNineView): readonly (Suit | null)[] {
  return view.rules.premium === 'calls' ? SUITS : [view.trump];
}

/** An offer as the table's rules want it said: naming `trump` only where premium bids call it. */
export function offerOf(view: NinetyNineView, declaration: Declaration, trump: Suit | null): Action {
  return view.rules.premium === 'calls' && trump !== null ? { type: 'offer', declaration, trump } : { type: 'offer', declaration };
}

/** Cards the viewing seat may legally play, from a view alone. */
export function legalCardsFromView(view: NinetyNineView): Card[] {
  if (view.phase !== 'play' || view.turn !== view.seat) return [];
  const led = view.trick[0];
  if (!led) return [...view.hand];
  const ledSuit = suitOf(led.card);
  const following = view.hand.filter((c) => suitOf(c) === ledSuit);
  return following.length > 0 ? following : [...view.hand];
}
