// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t rules engine (the exact-bidding game, Oh Hell! in the books), under the owner's house rules. Same design
 * as the other engines here: pure functions over immutable state, deterministic from a seed plus a list of actions,
 * and views that expose only what a seat is entitled to know.
 *
 * Two things shape this file:
 *
 * 1. **The hand size changes every hand**, from three cards up to the most the pack deals evenly: thirteen for four,
 *    ten for five, eight for six (`handSizes`, one place for the sequence, and for the one it replaced). A hand deals
 *    only `size` cards each, so most of the pack can sit out of play: the view's `unseen` holds the cards nobody has
 *    shown, dealt or not. Four hands of thirteen are the whole pack: no card is left to turn, and that hand has no trump.
 * 2. **The Dealer is stuck**: bidding goes round from the Dealer's left, and the Dealer, last, may not bid the number
 *    that would make the bids add up to the hand's size. `forbiddenBid` is that number, when there is one.
 *
 * Four, five or six play (`state.rules.seats`, a Table Rule; five unless the table says so). Nothing here counts seats
 * any other way: every per-seat list is as long as the table.
 *
 * Everything goes clockwise, to the left: the deal, the bidding and the play. See docs/rules-oh-sht.md.
 */

import { FULL_DECK, rankOf, sortCards, suitOf, type Card, type Suit } from './cards';
import type { HouseRules } from './houseRules';
import { mulberry32, shuffle } from './rng';

export type Seat = 0 | 1 | 2 | 3 | 4 | 5;
/** How many a table seats unless it says otherwise, and what a log that doesn't say means. For good (houseRules.ts). */
export const SEAT_COUNT = 5;

/** The rules a table may choose (docs/decisions/0008, 0010). */
export interface OhShtRules {
  /** Left out for 1, the rules it was first released with: hands from one card, never past ten (`handSizes`). */
  readonly version?: number;
  readonly seats: number;
  /** Standard: a made bid scores 10 plus the bid, a missed one nothing. Alternate, which is Matt Glassman's and goes by his name in the log: every trick scores a point, made or missed, and a made bid its bonus (`handPoints`). */
  readonly scoring: 'standard' | 'glassman';
  /** The room seats this many, and the game's log hasn't said so yet: nothing is dealt (spec.ts, `at`). */
  readonly unsaid?: true;
}
/** What a log that says nothing means: version 1. A new game is dealt by version 2 (`OH_SHT_HOUSE`). */
export const OH_SHT_RULES: OhShtRules = { seats: SEAT_COUNT, scoring: 'standard' };
/** Today's rules at their defaults: what a new game of five is played by. */
export const OH_SHT_NOW: OhShtRules = { ...OH_SHT_RULES, version: 2 };
/** `seats` is the one key a rooms server reads too: it seats the table by it (rooms/protocol.ts, SEATS_RULE). */
export const OH_SHT_HOUSE: HouseRules = {
  versions: [1, 2],
  rules: [
    { key: 'seats', label: 'Seats', choices: [4, 5, 6].map((n) => ({ value: n, label: String(n) })), default: SEAT_COUNT },
    {
      key: 'scoring',
      label: 'Scoring',
      choices: [
        { value: 'standard', label: 'Standard' },
        { value: 'glassman', label: 'Alternate' },
      ],
      default: 'standard',
      note: 'Alternate is by Matt Glassman: every trick scores 1, and a made bid 10 more, or for a made zero, 5 plus the cards dealt.',
    },
  ],
};

/** Every seat at a table of `count`, in order. */
export const seatsAt = (count: number): readonly Seat[] => Array.from({ length: count }, (_, s) => s as Seat);
export type OhShtPhase = 'bid' | 'play' | 'handOver' | 'over';

const PACK = FULL_DECK.length;
/** The first hand's cards. */
const FIRST_HAND = 3;
const upTo = (first: number, last: number): readonly number[] => Array.from({ length: last - first + 1 }, (_, i) => first + i);

/**
 * The hands, by hand index: three cards each, then one more each hand until the pack deals no more evenly. **[house
 * rule]** (the owner, 2027-01-01). Version 1's went from one card up to ten, or eight when six play, and a game begun
 * by it is finished by it. This is the whole of it.
 */
export const handSizes = ({ seats, version = 1 }: Pick<OhShtRules, 'seats' | 'version'>): readonly number[] =>
  version === 1 ? upTo(1, Math.min(10, Math.floor(PACK / seats))) : upTo(FIRST_HAND, Math.floor(PACK / seats));

/** A made bid scores this plus the bid; a missed one, nothing. **[house rule]** */
export const MADE_BONUS = 10;
/** By the Alternate scoring the bonus for a made zero is this plus the cards dealt each (docs/rules-oh-sht.md). */
export const ZERO_BONUS = 5;

export type Action =
  /** A bid: the number of tricks, from 0 to the hand's size. */
  | { type: 'bid'; bid: number }
  | { type: 'play'; card: Card }
  | { type: 'next' };

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface OhShtTrick {
  leader: Seat;
  plays: readonly TrickPlay[];
  winner: Seat;
}

export interface SeatResult {
  bid: number;
  tricks: number;
  made: boolean;
  /** What this seat scored this hand (`handPoints`). */
  points: number;
}

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  /** Cards dealt to each seat this hand. */
  size: number;
  /** Null for a hand that dealt the whole pack: no trump. */
  trumpCard: Card | null;
  seats: PerSeat<SeatResult>;
}

/** One of something for each seat at the table: as long as the table, whatever its size. */
type PerSeat<T> = readonly T[] & Readonly<Record<Seat, T>>;
export const perSeat = <T>(list: readonly T[]): PerSeat<T> => list as PerSeat<T>;

export interface OhShtState {
  readonly seed: number;
  /** The rules this game is played by; its seats are how many are at the table. */
  readonly rules: OhShtRules;
  readonly handIndex: number;
  readonly dealer: Seat;
  readonly phase: OhShtPhase;
  /** Cards dealt to each seat this hand (`handSizes`). */
  readonly size: number;
  readonly hands: PerSeat<readonly Card[]>;
  /** The card turned from the top of the pack after the deal; its suit is trump. Null when the deal took the whole pack: no trump. */
  readonly trumpCard: Card | null;
  readonly bids: PerSeat<number | null>;
  readonly leader: Seat;
  readonly turn: Seat;
  readonly trick: readonly TrickPlay[];
  readonly tricks: readonly OhShtTrick[];
  readonly tricksWon: PerSeat<number>;
  readonly score: PerSeat<number>;
  readonly results: readonly HandResult[];
  readonly actions: readonly Action[];
  /** The seats with the highest total once the game is over (more than one is a shared win); empty until then. */
  readonly winners: readonly Seat[];
}

/** The seat to `seat`'s left, at a table of `seats`. */
export function next(seat: Seat, seats: number): Seat {
  return ((seat + 1) % seats) as Seat;
}

/** The player to the Dealer's left: bids first and leads the first trick. */
export function eldest(dealer: Seat, seats: number): Seat {
  return next(dealer, seats);
}

export const trumpOf = (state: { readonly trumpCard: Card | null }): Suit | null => state.trumpCard && suitOf(state.trumpCard);

export function power(card: Card, led: Suit, trump: Suit | null): number {
  const s = suitOf(card);
  if (s === trump) return 100 + rankOf(card);
  return s === led ? rankOf(card) : -1;
}

export function trickWinner(plays: readonly TrickPlay[], trump: Suit | null): Seat {
  const led = suitOf(plays[0]!.card);
  let best = plays[0]!;
  for (const p of plays.slice(1)) if (power(p.card, led, trump) > power(best.card, led, trump)) best = p;
  return best.seat;
}

/** The cards are dealt one at a time from the Dealer's left; the next card off the pack, if there is one, is turned for trump. */
function deal(seed: number, handIndex: number, dealer: Seat, score: PerSeat<number>, results: readonly HandResult[], rules: OhShtRules): OhShtState {
  const n = rules.seats;
  const size = handSizes(rules)[handIndex]!;
  const rng = mulberry32((seed ^ (handIndex * 0x9e3779b1)) >>> 0);
  const pack = shuffle(FULL_DECK, rng);
  const hands: Card[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < size * n; i++) hands[(dealer + 1 + i) % n]!.push(pack[i]!);
  return {
    seed,
    rules,
    handIndex,
    dealer,
    phase: 'bid',
    size,
    hands: perSeat(hands.map(sortCards)),
    trumpCard: pack[size * n] ?? null,
    bids: perSeat(hands.map(() => null)),
    leader: eldest(dealer, n),
    turn: eldest(dealer, n),
    trick: [],
    tricks: [],
    tricksWon: perSeat(hands.map(() => 0)),
    score,
    results,
    actions: [],
    winners: [],
  };
}

/** A new game. You deal last on the first hand of every game here (spec.ts, firstDealer): the last seat by default. */
export function newOhShtGame(seed: number, dealer?: Seat, rules: OhShtRules = OH_SHT_RULES): OhShtState {
  return deal(seed, 0, dealer ?? ((rules.seats - 1) as Seat), perSeat(seatsAt(rules.seats).map(() => 0)), [], rules);
}

/**
 * The bid the Dealer may not make: the one that would make every bid add up to the hand's size. Null for anyone but
 * the Dealer, and for the Dealer when the others' bids already add up past the hand's size.
 */
export function forbiddenFor(size: number, bids: readonly (number | null)[], seat: Seat, dealer: Seat): number | null {
  if (seat !== dealer) return null;
  const others = bids.reduce<number>((t, b, s) => (s === seat ? t : t + (b ?? 0)), 0);
  const left = size - others;
  return left >= 0 && left <= size ? left : null;
}

export function forbiddenBid(state: OhShtState): number | null {
  if (state.phase !== 'bid') return null;
  return forbiddenFor(state.size, state.bids, state.turn, state.dealer);
}

/** The bids `seat` may make right now: 0 to the hand's size, the Dealer's forbidden number left out. Empty unless it is their bid. */
export function legalBids(state: OhShtState, seat: Seat): number[] {
  if (state.phase !== 'bid' || state.turn !== seat) return [];
  const no = forbiddenBid(state);
  return Array.from({ length: state.size + 1 }, (_, b) => b).filter((b) => b !== no);
}

/** Follow suit if you can; if you cannot, any card. */
export function legalFrom(hand: readonly Card[], led: Suit | null): Card[] {
  if (led === null) return [...hand];
  const following = hand.filter((c) => suitOf(c) === led);
  return following.length > 0 ? following : [...hand];
}

/** Cards `seat` may legally play right now. Empty unless it is their turn. */
export function legalCards(state: OhShtState, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat) return [];
  return legalFrom(state.hands[seat], state.trick[0] ? suitOf(state.trick[0].card) : null);
}

/** Whether a trick is worth a point to a seat whose bid is already missed: by the Alternate scoring it is, so that seat still wants them all. */
export const tricksAlwaysPay = (rules: OhShtRules): boolean => rules.scoring === 'glassman';

/** What a seat scores for a hand of `size` cards: the bonus for a made bid, and a point a trick, which Standard pays only with it. */
export function handPoints(bid: number, tricks: number, size: number, rules: OhShtRules): number {
  const bonus = bid !== tricks ? 0 : bid === 0 && rules.scoring === 'glassman' ? ZERO_BONUS + size : MADE_BONUS;
  return bonus > 0 || tricksAlwaysPay(rules) ? bonus + tricks : 0;
}

function scoreHand(state: OhShtState): OhShtState {
  const all = seatsAt(state.rules.seats);
  const seats = perSeat(all.map((s): SeatResult => {
    const bid = state.bids[s] ?? 0;
    const tricks = state.tricksWon[s];
    return { bid, tricks, made: bid === tricks, points: handPoints(bid, tricks, state.size, state.rules) };
  }));
  const score = perSeat(all.map((s) => state.score[s] + seats[s].points));
  const results = [...state.results, { handIndex: state.handIndex, dealer: state.dealer, size: state.size, trumpCard: state.trumpCard, seats }];
  const over = state.handIndex === handSizes(state.rules).length - 1;
  const top = Math.max(...score);
  return {
    ...state,
    phase: over ? 'over' : 'handOver',
    score,
    results,
    winners: over ? all.filter((s) => score[s] === top) : [],
  };
}

export function applyAction(state: OhShtState, action: Action): OhShtState {
  const s = { ...state, actions: [...state.actions, action] };
  const n = state.rules.seats;
  switch (action.type) {
    case 'bid': {
      const seat = state.turn;
      if (!legalBids(state, seat).includes(action.bid)) throw new Error('illegal bid');
      const bids = perSeat(state.bids.map((b, i) => (i === seat ? action.bid : b)));
      // The Dealer bids last; then the player to the Dealer's left leads.
      if (seat === state.dealer) return { ...s, bids, phase: 'play', leader: eldest(state.dealer, n), turn: eldest(state.dealer, n) };
      return { ...s, bids, turn: next(seat, n) };
    }
    case 'play': {
      const seat = state.turn;
      if (!legalCards(state, seat).includes(action.card)) throw new Error('illegal card');
      const hands = perSeat(state.hands.map((h, i) => (i === seat ? h.filter((c) => c !== action.card) : h)));
      const trick = [...state.trick, { seat, card: action.card }];
      if (trick.length < n) return { ...s, hands, trick, turn: next(seat, n) };
      const winner = trickWinner(trick, trumpOf(state));
      const done: OhShtState = {
        ...s,
        hands,
        trick: [],
        tricks: [...state.tricks, { leader: state.leader, plays: trick, winner }],
        tricksWon: perSeat(state.tricksWon.map((won, i) => (i === winner ? won + 1 : won))),
        leader: winner,
        turn: winner,
      };
      return done.tricks.length === state.size ? scoreHand(done) : done;
    }
    case 'next': {
      if (state.phase !== 'handOver') throw new Error('hand is not over');
      return { ...deal(state.seed, state.handIndex + 1, next(state.dealer, n), state.score, state.results, state.rules), actions: s.actions };
    }
  }
}

export function replayOhSht(seed: number, dealer: Seat, actions: readonly Action[], rules: OhShtRules = OH_SHT_RULES): OhShtState {
  let state = newOhShtGame(seed, dealer, rules);
  for (const a of actions) state = applyAction(state, a);
  return state;
}

// ---------------------------------------------------------------------------
// Views: what one seat is entitled to know. Bids are open, so everything but the other hands and the pack is public.
// ---------------------------------------------------------------------------

export interface OhShtView {
  seat: Seat;
  phase: OhShtPhase;
  handIndex: number;
  size: number;
  hand: readonly Card[];
  trumpCard: Card | null;
  trump: Suit | null;
  dealer: Seat;
  bids: PerSeat<number | null>;
  leader: Seat;
  turn: Seat;
  trick: readonly TrickPlay[];
  tricks: readonly OhShtTrick[];
  tricksWon: PerSeat<number>;
  handSizes: PerSeat<number>;
  /** Cards this seat has not seen: not in its hand, not played, not the turned trump. Dealt or not. */
  unseen: readonly Card[];
  score: PerSeat<number>;
  results: readonly HandResult[];
  winners: readonly Seat[];
  /** The rules of the game, as everyone at the table knows them; its seats are how many are playing. */
  rules: OhShtRules;
}

export function ohShtView(state: OhShtState, seat: Seat): OhShtView {
  const seen = new Set<Card>([...state.hands[seat], ...(state.trumpCard ? [state.trumpCard] : []), ...state.trick.map((p) => p.card), ...state.tricks.flatMap((t) => t.plays.map((p) => p.card))]);
  return {
    seat,
    phase: state.phase,
    handIndex: state.handIndex,
    size: state.size,
    hand: state.hands[seat],
    trumpCard: state.trumpCard,
    trump: trumpOf(state),
    dealer: state.dealer,
    bids: state.bids,
    leader: state.leader,
    turn: state.turn,
    trick: state.trick,
    tricks: state.tricks,
    tricksWon: state.tricksWon,
    handSizes: perSeat(state.hands.map((h) => h.length)),
    unseen: FULL_DECK.filter((c) => !seen.has(c)),
    score: state.score,
    results: state.results,
    winners: state.winners,
    rules: state.rules,
  };
}

/** Cards the viewing seat may legally play, from a view alone. */
export function legalCardsFromView(view: OhShtView): Card[] {
  if (view.phase !== 'play' || view.turn !== view.seat) return [];
  return legalFrom(view.hand, view.trick[0] ? suitOf(view.trick[0].card) : null);
}

/** The bids the viewing seat may make, from a view alone. */
export function legalBidsFromView(view: OhShtView): number[] {
  if (view.phase !== 'bid' || view.turn !== view.seat) return [];
  const no = forbiddenFor(view.size, view.bids, view.seat, view.dealer);
  return Array.from({ length: view.size + 1 }, (_, b) => b).filter((b) => b !== no);
}

/** The suits each seat of `seats` is known to be out of: it did not follow when one was led. */
export function voidsFromTricks(tricks: readonly OhShtTrick[], trick: readonly TrickPlay[], seats: number): PerSeat<Set<Suit>> {
  const out = perSeat(seatsAt(seats).map(() => new Set<Suit>()));
  for (const plays of [...tricks.map((t) => t.plays), trick]) {
    if (plays.length === 0) continue;
    const led = suitOf(plays[0]!.card);
    for (const p of plays.slice(1)) if (suitOf(p.card) !== led) out[p.seat].add(led);
  }
  return out;
}
