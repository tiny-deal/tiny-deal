// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Spades's rules engine (docs/rules-spades.md). Same design as the other engines here: pure functions over immutable
 * state, deterministic from a seed plus a list of actions, and views that expose only what a seat is entitled to know.
 *
 * Seats 0 and 2 are partners against 1 and 3, so a seat's side is `seat % 2`. Everything that is scored (the score,
 * the bags, a hand's result) is kept a side; bids and tricks are kept a seat, since a nil is one player's own.
 *
 * Everything goes clockwise, to the left: the deal, the bidding and the play.
 */
import { FULL_DECK, rankOf, sortCards, suitOf, type Card, type Suit } from './cards';
import { withHouseRules, type HouseRules, type RuleSettings } from './houseRules';
import { mulberry32, shuffle } from './rng';
import { seatFrom, turn } from './rotate';
import { dealerAtStart, type TableSpec } from './spec';

export type Seat = 0 | 1 | 2 | 3;
type PerSeat<T> = readonly [T, T, T, T];
export const SEAT_COUNT = 4;
export const SEATS = Array.from({ length: SEAT_COUNT }, (_, s) => s) as readonly Seat[];

/** A side: 0 is seats 0 and 2, 1 is seats 1 and 3. */
export type Team = 0 | 1;
export type PerTeam<T> = readonly [T, T];
export const teamOf = (seat: number): Team => (seat % 2) as Team;
export const partnerOf = (seat: Seat): Seat => ((seat + 2) % SEAT_COUNT) as Seat;

export const PACK: readonly Card[] = FULL_DECK;
export const HAND_SIZE = PACK.length / SEAT_COUNT;
/** Trump, the same every hand. */
export const TRUMP: Suit = 'S';

/** What a nil is worth, made or broken. */
export const NIL_POINTS = 100;
/** Every this many bags cost a side `BAG_PENALTY`. */
export const BAG_LIMIT = 10;
export const BAG_PENALTY = 100;

/** What a table may play differently: the engine, the view and the AI read it off the state. */
export interface SpadesRules {
  /** Left out for 1, the rules it was first dealt by. */
  readonly version?: number;
  /** The first side to this many points wins, counted at a hand's end; one this far below nothing loses. */
  readonly to: number;
}
/** What a log that says nothing means: version 1, to 500. A new game is to 300 (`SPADES_HOUSE`). */
export const SPADES_RULES: SpadesRules = { to: 500 };
/**
 * The house rules, as data (houseRules.ts; docs/architecture.md, *House rules*): one entry each, its key a field of
 * the rules above. Try one at `/spades?rules=to:150`; the generic test plays every choice.
 */
export const SPADES_HOUSE: HouseRules = {
  versions: [1, 2],
  rules: [
    {
      key: 'to',
      label: 'Game to',
      choices: [150, 300, 500].map((n) => ({ value: n, label: String(n) })),
      retired: [{ value: 200, label: '200' }],
      default: SPADES_RULES.to,
      since: { version: 2, default: 300 },
    },
  ],
};

export type SpadesPhase = 'bid' | 'play' | 'handOver' | 'over';

export type Action =
  /** How many tricks this seat says it will take: 0 is nil. */
  | { type: 'bid'; bid: number }
  | { type: 'play'; card: Card }
  /** The Dealer deals the next hand. Every game has it, by this name. */
  | { type: 'next' };

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface SpadesTrick {
  leader: Seat;
  plays: readonly TrickPlay[];
  winner: Seat;
}

/** What a hand came to for one side. */
export interface TeamResult {
  /** The contract: both bids together, a nil adding nothing. */
  bid: number;
  /** The tricks that count towards it: all the side's, but a broken nil's. */
  tricks: number;
  /** Whether the contract was made. A side with none (both nil) has made it. */
  made: boolean;
  /** Tricks over the contract, a broken nil's among them. */
  bags: number;
  /** Nils made, less nils broken, in points. */
  nil: number;
  /** What a tenth bag cost, as points lost: 0, or a multiple of BAG_PENALTY. */
  penalty: number;
  /** All of it together. */
  points: number;
}

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  bids: PerSeat<number>;
  tricks: PerSeat<number>;
  teams: PerTeam<TeamResult>;
}

/** A field added here fails the game's test until `rotateSpades` says whether it carries a seat. */
export interface SpadesState {
  readonly rules: SpadesRules;
  readonly seed: number;
  readonly handIndex: number;
  readonly dealer: Seat;
  readonly phase: SpadesPhase;
  readonly hands: PerSeat<readonly Card[]>;
  /** Each seat's bid, 0 for nil; null until it is said. */
  readonly bids: PerSeat<number | null>;
  /** Whether a spade has been played this hand: until then none may be led. */
  readonly broken: boolean;
  readonly leader: Seat;
  readonly turn: Seat;
  readonly trick: readonly TrickPlay[];
  readonly tricks: readonly SpadesTrick[];
  readonly tricksWon: PerSeat<number>;
  readonly score: PerTeam<number>;
  /** Bags towards each side's next penalty: 0 to 9. */
  readonly bags: PerTeam<number>;
  readonly results: readonly HandResult[];
  readonly actions: readonly Action[];
  /** The winning side's two seats once the game is over; empty until then. */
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

/** One card at a time from the Dealer's left, who bids first and leads the first trick. */
function deal(seed: number, handIndex: number, dealer: Seat, score: PerTeam<number>, bags: PerTeam<number>, results: readonly HandResult[], rules: SpadesRules): SpadesState {
  const pack = shuffle(PACK, mulberry32((seed ^ (handIndex * 0x9e3779b1)) >>> 0));
  const hands: Card[][] = SEATS.map(() => []);
  pack.forEach((card, i) => hands[(dealer + 1 + i) % SEAT_COUNT]!.push(card));
  return {
    rules,
    seed,
    handIndex,
    dealer,
    phase: 'bid',
    hands: perSeat((s) => sortCards(hands[s]!)),
    bids: perSeat(() => null),
    broken: false,
    leader: next(dealer),
    turn: next(dealer),
    trick: [],
    tricks: [],
    tricksWon: perSeat(() => 0),
    score,
    bags,
    results,
    actions: [],
    winners: [],
  };
}

/** A new game. You deal last on the first hand of every game here (spec.ts, firstDealer). */
export const newSpadesGame = (seed: number, dealer: Seat = (SEAT_COUNT - 1) as Seat, rules: SpadesRules = SPADES_RULES): SpadesState =>
  deal(seed, 0, dealer, [0, 0], [0, 0], [], rules);

/** Follow suit if you can; if you cannot, any card. A lead may be anything but a spade, until they are broken or are all you hold. */
export function legalFrom(hand: readonly Card[], led: Suit | null, broken: boolean): Card[] {
  const fits = led === null ? (broken ? [] : hand.filter((c) => suitOf(c) !== TRUMP)) : hand.filter((c) => suitOf(c) === led);
  return fits.length > 0 ? fits : [...hand];
}

/** Every bid there is, nil first. */
export const BIDS: readonly number[] = Array.from({ length: HAND_SIZE + 1 }, (_, n) => n);

/** The bids `seat` may make right now. Empty unless it is theirs to bid. */
export const legalBids = (state: SpadesState, seat: Seat): readonly number[] => (state.phase === 'bid' && state.turn === seat ? BIDS : []);

/** Cards `seat` may play right now. Empty unless it is their turn. */
export function legalCards(state: SpadesState, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat) return [];
  return legalFrom(state.hands[seat], state.trick[0] ? suitOf(state.trick[0].card) : null, state.broken);
}

/** The tricks `team` still needs for its contract, below nothing once it is past it. A nil bidder's are no help to it. */
export function needed(team: Team, { bids, tricksWon }: Pick<SpadesState, 'bids' | 'tricksWon'>): number {
  let n = 0;
  for (const s of SEATS) if (teamOf(s) === team && bids[s]) n += bids[s]! - tricksWon[s];
  return n;
}

/** What a hand comes to for the side with these two bids and tricks, `held` bags behind it. */
export function teamResult(bids: readonly [number, number], tricks: readonly [number, number], held: number): TeamResult {
  const nils = bids.map((b) => b === 0);
  const bid = bids[0] + bids[1];
  const counted = tricks.reduce((n, t, i) => n + (nils[i] ? 0 : t), 0);
  const made = counted >= bid;
  const nil = tricks.reduce((n, t, i) => n + (nils[i] ? (t === 0 ? NIL_POINTS : -NIL_POINTS) : 0), 0);
  const bags = tricks[0] + tricks[1] - counted + Math.max(0, counted - bid);
  const penalty = Math.floor((held + bags) / BAG_LIMIT) * BAG_PENALTY;
  return { bid, tricks: counted, made, bags, nil, penalty, points: (made ? 10 : -10) * bid + bags + nil - penalty };
}

const perTeam = <T>(f: (team: Team) => T): PerTeam<T> => [f(0), f(1)];

/** The hand is played out. The game is over once a side is at the target, or that far below nothing, and they aren't level. */
function scoreHand(state: SpadesState): SpadesState {
  const bids = perSeat((s) => state.bids[s] ?? 0);
  const { tricksWon } = state;
  const teams = perTeam((t) => teamResult([bids[t], bids[(t + 2) as Seat]], [tricksWon[t], tricksWon[(t + 2) as Seat]], state.bags[t]));
  const score = perTeam((t) => state.score[t] + teams[t].points);
  const { to } = state.rules;
  const over = score[0] !== score[1] && score.some((x) => x >= to || x <= -to);
  const winner: Team = score[0] > score[1] ? 0 : 1;
  return {
    ...state,
    phase: over ? 'over' : 'handOver',
    score,
    bags: perTeam((t) => (state.bags[t] + teams[t].bags) % BAG_LIMIT),
    results: [...state.results, { handIndex: state.handIndex, dealer: state.dealer, bids, tricks: tricksWon, teams }],
    winners: over ? SEATS.filter((s) => teamOf(s) === winner) : [],
  };
}

/** One action. Throws if it is not legal. */
export function applyAction(state: SpadesState, action: Action): SpadesState {
  const actions = [...state.actions, action];
  switch (action.type) {
    case 'bid': {
      const seat = state.turn;
      if (!legalBids(state, seat).includes(action.bid)) throw new Error('illegal bid');
      const bids = perSeat((s) => (s === seat ? action.bid : state.bids[s]));
      // The Dealer bids last, and the turn is then back at their left, who leads.
      return { ...state, actions, bids, phase: seat === state.dealer ? 'play' : 'bid', turn: next(seat) };
    }
    case 'play': {
      const seat = state.turn;
      if (!legalCards(state, seat).includes(action.card)) throw new Error('illegal card');
      const hands = perSeat((s) => (s === seat ? state.hands[s].filter((c) => c !== action.card) : state.hands[s]));
      const trick = [...state.trick, { seat, card: action.card }];
      const broken = state.broken || suitOf(action.card) === TRUMP;
      if (trick.length < SEAT_COUNT) return { ...state, actions, hands, trick, broken, turn: next(seat) };
      const winner = winningPlay(trick).seat;
      const done: SpadesState = {
        ...state,
        actions,
        hands,
        broken,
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
      return { ...deal(state.seed, state.handIndex + 1, next(state.dealer), state.score, state.bags, state.results, state.rules), actions };
    }
  }
}

// ---------------------------------------------------------------------------
// The view: what one seat is entitled to know
// ---------------------------------------------------------------------------

export interface SpadesView {
  rules: SpadesRules;
  seat: Seat;
  phase: SpadesPhase;
  handIndex: number;
  hand: readonly Card[];
  bids: PerSeat<number | null>;
  broken: boolean;
  dealer: Seat;
  leader: Seat;
  turn: Seat;
  trick: readonly TrickPlay[];
  tricks: readonly SpadesTrick[];
  tricksWon: PerSeat<number>;
  handSizes: PerSeat<number>;
  /** Cards this seat has not seen: every one another seat still holds, and any that were never dealt. */
  unseen: readonly Card[];
  score: PerTeam<number>;
  bags: PerTeam<number>;
}

export function spadesView(state: SpadesState, seat: Seat): SpadesView {
  const seen = new Set<Card>([...state.hands[seat], ...[...state.tricks.flatMap((t) => t.plays), ...state.trick].map((p) => p.card)]);
  const { phase, handIndex, dealer, leader, trick, tricks, tricksWon, score, bids, broken, bags } = state;
  return {
    rules: state.rules,
    seat,
    phase,
    handIndex,
    hand: state.hands[seat],
    bids,
    broken,
    dealer,
    leader,
    turn: state.turn,
    trick,
    tricks,
    tricksWon,
    handSizes: perSeat((s) => state.hands[s].length),
    unseen: PACK.filter((c) => !seen.has(c)),
    score,
    bags,
  };
}

/** As much of a view as the next action depends on: an imagined hand is played out from this, thousands of times. */
export type Sight = Pick<SpadesView, 'phase' | 'seat' | 'turn' | 'hand' | 'trick' | 'broken' | 'bids' | 'tricksWon'>;

/** Every action open to the viewing seat, from its view alone: what the AI chooses among. */
export function legalActions(view: Sight): Action[] {
  if (view.turn !== view.seat) return [];
  if (view.phase === 'bid') return BIDS.map((bid) => ({ type: 'bid', bid }));
  if (view.phase !== 'play') return [];
  return legalFrom(view.hand, view.trick[0] ? suitOf(view.trick[0].card) : null, view.broken).map((card) => ({ type: 'play', card }));
}

/** The suits each seat is known to be out of: it did not follow when one was led. */
export function voids(view: SpadesView): PerSeat<ReadonlySet<Suit>> {
  const out = perSeat(() => new Set<Suit>());
  for (const plays of [...view.tricks.map((t) => t.plays), view.trick])
    for (const p of plays) if (suitOf(p.card) !== suitOf(plays[0]!.card)) out[p.seat].add(suitOf(plays[0]!.card));
  return out;
}

// ---------------------------------------------------------------------------
// The game behind the platform's shape (spec.ts), and seen from another chair (rotate.ts)
// ---------------------------------------------------------------------------

export const spadesSpec: TableSpec<SpadesState, Action> = withHouseRules(
  {
    seats: SEAT_COUNT,
    newGame: (seed, dealer) => newSpadesGame(seed, dealer as Seat),
    apply: applyAction,
    replay: ({ seed, dealer, actions }) => actions.reduce(applyAction, newSpadesGame(seed, dealer as Seat)),
    record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, SEAT_COUNT), actions: s.actions }),
    dealer: (s) => s.dealer,
    nextDealer: (s) => (s.phase === 'handOver' ? next(s.dealer) : null),
    winners: (s) => [...s.winners],
    scores: (s) => SEATS.map((seat) => s.score[teamOf(seat)]),
  },
  SPADES_HOUSE,
  (seed, dealer, settings) => newSpadesGame(seed, dealer as Seat, { ...SPADES_RULES, ...settings }),
  (s) => ({ ...s.rules }) as RuleSettings,
);

/** Seat `by` turned to 0: a room's player sits there. Every field is named, whether it carries a seat or not. */
export function rotateSpades(s: SpadesState, by: number): SpadesState {
  by = ((by % SEAT_COUNT) + SEAT_COUNT) % SEAT_COUNT;
  if (by === 0) return s;
  const at = (x: Seat) => seatFrom(x, by, SEAT_COUNT);
  // An odd turn swaps the sides.
  const sides = <T>(x: PerTeam<T>): PerTeam<T> => (by % 2 === 0 ? x : [x[1], x[0]]);
  const plays = (ps: readonly TrickPlay[]) => ps.map((p) => ({ ...p, seat: at(p.seat) }));
  return {
    rules: s.rules,
    seed: s.seed,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    hands: turn(s.hands, by),
    bids: turn(s.bids, by),
    broken: s.broken,
    leader: at(s.leader),
    turn: at(s.turn),
    trick: plays(s.trick),
    tricks: s.tricks.map((t) => ({ leader: at(t.leader), winner: at(t.winner), plays: plays(t.plays) })),
    tricksWon: turn(s.tricksWon, by),
    score: sides(s.score),
    bags: sides(s.bags),
    results: s.results.map((r) => ({ handIndex: r.handIndex, dealer: at(r.dealer), bids: turn(r.bids, by), tricks: turn(r.tricks, by), teams: sides(r.teams) })),
    actions: s.actions,
    winners: s.winners.map(at).sort((a, b) => a - b),
  };
}
