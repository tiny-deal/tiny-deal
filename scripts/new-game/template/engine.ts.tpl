/**
 * __Label__'s rules engine. Same design as the other engines here: pure functions over immutable state,
 * deterministic from a seed plus a list of actions, and views that expose only what a seat is entitled to know.
 *
 * This is where `npm run new-game` starts a game: whist with spades always trump, a point a trick. Change the rules
 * here first (docs/rules-__key__.md, then this file and its test): the AI plays whatever `applyAction` and
 * `legalActions` say, and the table shows it.
 *
 * Everything goes clockwise, to the left: the deal and the play.
 */
import { FULL_DECK, rankOf, sortCards, suitOf, type Card, type Rank, type Suit } from './cards';
import { withHouseRules, type HouseRules, type RuleSettings } from './houseRules';
import { mulberry32, shuffle } from './rng';
import { seatFrom, turn } from './rotate';
import { dealerAtStart, type TableSpec } from './spec';

//#seats 2
export type Seat = 0 | 1;
type PerSeat<T> = readonly [T, T];
//#end
//#seats 3
export type Seat = 0 | 1 | 2;
type PerSeat<T> = readonly [T, T, T];
//#end
//#seats 4
export type Seat = 0 | 1 | 2 | 3;
type PerSeat<T> = readonly [T, T, T, T];
//#end
export const SEAT_COUNT = __SEATS__;
export const SEATS = Array.from({ length: SEAT_COUNT }, (_, s) => s) as readonly Seat[];

/** The pack: every card from this rank up, dealt out whole. */
const LOWEST: Rank = __LOWEST__;
export const PACK: readonly Card[] = FULL_DECK.filter((c) => rankOf(c) >= LOWEST);
export const HAND_SIZE = PACK.length / SEAT_COUNT;
/** Trump, the same every hand; null for a game with none. */
export const TRUMP: Suit | null = 'S';

/** What a table may play differently: the engine, the view and the AI read it off the state. */
export interface __Name__Rules {
  /** The first to this many points wins, counted at a hand's end. */
  readonly to: number;
}
/** The rules as they stand, and what every log that says nothing means. */
export const __CONST___RULES: __Name__Rules = { to: __GAME_TO__ };
/**
 * The house rules, as data (houseRules.ts; docs/architecture.md, *House rules*): one entry each, its key a field of
 * the rules above. Try one at `/__key__?rules=to:5`; the generic test plays every choice.
 */
export const __CONST___HOUSE: HouseRules = {
  versions: [1],
  rules: [
    {
      key: 'to',
      label: 'Game to',
      choices: [5, __GAME_TO__, __GAME_TO_LONG__].map((n) => ({ value: n, label: String(n) })),
      default: __CONST___RULES.to,
    },
  ],
};

export type __Name__Phase = 'play' | 'handOver' | 'over';

export type Action =
  | { type: 'play'; card: Card }
  /** The Dealer deals the next hand. Every game has it, by this name. */
  | { type: 'next' };

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface __Name__Trick {
  leader: Seat;
  plays: readonly TrickPlay[];
  winner: Seat;
}

export interface SeatResult {
  tricks: number;
  points: number;
}

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  seats: PerSeat<SeatResult>;
}

/** A field added here fails the game's test until `rotate__Name__` says whether it carries a seat. */
export interface __Name__State {
  readonly rules: __Name__Rules;
  readonly seed: number;
  readonly handIndex: number;
  readonly dealer: Seat;
  readonly phase: __Name__Phase;
  readonly hands: PerSeat<readonly Card[]>;
  readonly leader: Seat;
  readonly turn: Seat;
  readonly trick: readonly TrickPlay[];
  readonly tricks: readonly __Name__Trick[];
  readonly tricksWon: PerSeat<number>;
  readonly score: PerSeat<number>;
  readonly results: readonly HandResult[];
  readonly actions: readonly Action[];
  /** The seats with the best total once the game is over (more than one is a shared win); empty until then. */
  readonly winners: readonly Seat[];
}

const perSeat = <T>(f: (seat: Seat) => T) => SEATS.map(f) as unknown as PerSeat<T>;

export const next = (seat: Seat): Seat => ((seat + 1) % SEAT_COUNT) as Seat;

/** How high a card stands in a trick: trump over the led suit over a throw-off. */
export function power(card: Card, led: Suit): number {
  const s = suitOf(card);
  if (s === TRUMP) return 100 + rankOf(card);
  return s === led ? rankOf(card) : -1;
}

/** The play that is winning so far. */
export function winningPlay(plays: readonly TrickPlay[]): TrickPlay {
  const led = suitOf(plays[0]!.card);
  return plays.reduce((best, p) => (power(p.card, led) > power(best.card, led) ? p : best));
}

/** One card at a time from the Dealer's left, who leads the first trick. */
function deal(seed: number, handIndex: number, dealer: Seat, score: PerSeat<number>, results: readonly HandResult[], rules: __Name__Rules): __Name__State {
  const pack = shuffle(PACK, mulberry32((seed ^ (handIndex * 0x9e3779b1)) >>> 0));
  const hands: Card[][] = SEATS.map(() => []);
  pack.forEach((card, i) => hands[(dealer + 1 + i) % SEAT_COUNT]!.push(card));
  return {
    rules,
    seed,
    handIndex,
    dealer,
    phase: 'play',
    hands: perSeat((s) => sortCards(hands[s]!)),
    leader: next(dealer),
    turn: next(dealer),
    trick: [],
    tricks: [],
    tricksWon: perSeat(() => 0),
    score,
    results,
    actions: [],
    winners: [],
  };
}

/** A new game. You deal last on the first hand of every game here (spec.ts, firstDealer). */
export const new__Name__Game = (seed: number, dealer: Seat = (SEAT_COUNT - 1) as Seat, rules: __Name__Rules = __CONST___RULES): __Name__State =>
  deal(seed, 0, dealer, perSeat(() => 0), [], rules);

/** Follow suit if you can; if you cannot, any card. */
export function legalFrom(hand: readonly Card[], led: Suit | null): Card[] {
  const following = led === null ? [] : hand.filter((c) => suitOf(c) === led);
  return following.length > 0 ? following : [...hand];
}

/** Cards `seat` may play right now. Empty unless it is their turn. */
export function legalCards(state: __Name__State, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat) return [];
  return legalFrom(state.hands[seat], state.trick[0] ? suitOf(state.trick[0].card) : null);
}

/** The hand is played out: a point a trick, and the game is over once someone reaches the target. */
function scoreHand(state: __Name__State): __Name__State {
  const seats = perSeat((s) => ({ tricks: state.tricksWon[s], points: state.tricksWon[s] }));
  const score = perSeat((s) => state.score[s] + seats[s].points);
  const top = Math.max(...score);
  const over = top >= state.rules.to;
  return {
    ...state,
    phase: over ? 'over' : 'handOver',
    score,
    results: [...state.results, { handIndex: state.handIndex, dealer: state.dealer, seats }],
    winners: over ? SEATS.filter((s) => score[s] === top) : [],
  };
}

/** One action. Throws if it is not legal. */
export function applyAction(state: __Name__State, action: Action): __Name__State {
  const actions = [...state.actions, action];
  switch (action.type) {
    case 'play': {
      const seat = state.turn;
      if (!legalCards(state, seat).includes(action.card)) throw new Error('illegal card');
      const hands = perSeat((s) => (s === seat ? state.hands[s].filter((c) => c !== action.card) : state.hands[s]));
      const trick = [...state.trick, { seat, card: action.card }];
      if (trick.length < SEAT_COUNT) return { ...state, actions, hands, trick, turn: next(seat) };
      const winner = winningPlay(trick).seat;
      const done: __Name__State = {
        ...state,
        actions,
        hands,
        trick: [],
        tricks: [...state.tricks, { leader: state.leader, plays: trick, winner }],
        tricksWon: perSeat((s) => state.tricksWon[s] + (s === winner ? 1 : 0)),
        leader: winner,
        turn: winner,
      };
      return hands[winner].length === 0 ? scoreHand(done) : done;
    }
    case 'next': {
      if (state.phase !== 'handOver') throw new Error('hand is not over');
      return { ...deal(state.seed, state.handIndex + 1, next(state.dealer), state.score, state.results, state.rules), actions };
    }
  }
}

// ---------------------------------------------------------------------------
// The view: what one seat is entitled to know
// ---------------------------------------------------------------------------

export interface __Name__View {
  rules: __Name__Rules;
  seat: Seat;
  phase: __Name__Phase;
  handIndex: number;
  hand: readonly Card[];
  dealer: Seat;
  leader: Seat;
  turn: Seat;
  trick: readonly TrickPlay[];
  tricks: readonly __Name__Trick[];
  tricksWon: PerSeat<number>;
  handSizes: PerSeat<number>;
  /** Cards this seat has not seen: every one another seat still holds, and any that were never dealt. */
  unseen: readonly Card[];
  score: PerSeat<number>;
}

export function __name__View(state: __Name__State, seat: Seat): __Name__View {
  const seen = new Set<Card>([...state.hands[seat], ...[...state.tricks.flatMap((t) => t.plays), ...state.trick].map((p) => p.card)]);
  const { phase, handIndex, dealer, leader, trick, tricks, tricksWon, score } = state;
  return {
    rules: state.rules,
    seat,
    phase,
    handIndex,
    hand: state.hands[seat],
    dealer,
    leader,
    turn: state.turn,
    trick,
    tricks,
    tricksWon,
    handSizes: perSeat((s) => state.hands[s].length),
    unseen: PACK.filter((c) => !seen.has(c)),
    score,
  };
}

/** As much of a view as the next action depends on: an imagined hand is played out from this, thousands of times. */
export type Sight = Pick<__Name__View, 'phase' | 'seat' | 'turn' | 'hand' | 'trick'>;

/** Every action open to the viewing seat, from its view alone: what the AI chooses among. */
export function legalActions(view: Sight): Action[] {
  if (view.phase !== 'play' || view.turn !== view.seat) return [];
  return legalFrom(view.hand, view.trick[0] ? suitOf(view.trick[0].card) : null).map((card) => ({ type: 'play', card }));
}

/** The suits each seat is known to be out of: it did not follow when one was led. */
export function voids(view: __Name__View): PerSeat<ReadonlySet<Suit>> {
  const out = perSeat(() => new Set<Suit>());
  for (const plays of [...view.tricks.map((t) => t.plays), view.trick])
    for (const p of plays) if (suitOf(p.card) !== suitOf(plays[0]!.card)) out[p.seat].add(suitOf(plays[0]!.card));
  return out;
}

// ---------------------------------------------------------------------------
// The game behind the platform's shape (spec.ts), and seen from another chair (rotate.ts)
// ---------------------------------------------------------------------------

export const __name__Spec: TableSpec<__Name__State, Action> = withHouseRules(
  {
    seats: SEAT_COUNT,
    newGame: (seed, dealer) => new__Name__Game(seed, dealer as Seat),
    apply: applyAction,
    replay: ({ seed, dealer, actions }) => actions.reduce(applyAction, new__Name__Game(seed, dealer as Seat)),
    record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, SEAT_COUNT), actions: s.actions }),
    dealer: (s) => s.dealer,
    nextDealer: (s) => (s.phase === 'handOver' ? next(s.dealer) : null),
    winners: (s) => [...s.winners],
    scores: (s) => [...s.score],
  },
  __CONST___HOUSE,
  (seed, dealer, settings) => new__Name__Game(seed, dealer as Seat, { ...__CONST___RULES, ...settings }),
  (s) => ({ ...s.rules }) as RuleSettings,
);

/** Seat `by` turned to 0: a room's player sits there. Every field is named, whether it carries a seat or not. */
export function rotate__Name__(s: __Name__State, by: number): __Name__State {
  by = ((by % SEAT_COUNT) + SEAT_COUNT) % SEAT_COUNT;
  if (by === 0) return s;
  const at = (x: Seat) => seatFrom(x, by, SEAT_COUNT);
  const plays = (ps: readonly TrickPlay[]) => ps.map((p) => ({ ...p, seat: at(p.seat) }));
  return {
    rules: s.rules,
    seed: s.seed,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    hands: turn(s.hands, by),
    leader: at(s.leader),
    turn: at(s.turn),
    trick: plays(s.trick),
    tricks: s.tricks.map((t) => ({ leader: at(t.leader), winner: at(t.winner), plays: plays(t.plays) })),
    tricksWon: turn(s.tricksWon, by),
    score: turn(s.score, by),
    results: s.results.map((r) => ({ ...r, dealer: at(r.dealer), seats: turn(r.seats, by) })),
    actions: s.actions,
    winners: s.winners.map(at).sort((a, b) => a - b),
  };
}
