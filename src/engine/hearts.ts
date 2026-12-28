// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts rules engine. Same design as the other engines here: pure functions
 * over immutable state, deterministic from a seed plus a list of actions, and
 * views that expose only what a seat is entitled to know.
 *
 * Two things shape this file and are worth knowing before reading it:
 *
 * 1. **The pass is simultaneous.** All four seats choose three cards without
 *    seeing anyone else's choice, so the state holds four separate selections
 *    and resolves them in one step once the last one is in. The turn order
 *    during the pass is a convenience for the table, not a rule: nobody learns
 *    anything by going later.
 * 2. **Every restriction is about what you may *not* do.** Following suit,
 *    the points ban on the first trick, and the hearts-lead ban all narrow the
 *    legal set, and each has an escape hatch for the hand that has nothing
 *    else. `legalCards` applies them in that order.
 *
 * See docs/rules-hearts.md for the rules this file implements.
 */

import { FULL_DECK, rankOf, sortCards, suitOf, type Card, type Suit } from './cards';
import type { HouseRules } from './houseRules';
import { mulberry32, shuffle } from './rng';

export type Seat = 0 | 1 | 2 | 3;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
export type HeartsPhase = 'pass' | 'play' | 'handOver' | 'over';

export const HAND_SIZE = 13;
export const PASS_CARDS = 3;
export const TRICKS = 13;

/** The card that always leads the first trick. */
export const OPENING_CARD: Card = '2C';

/** House rules, both the owner's, both isolated here. */
export const JACK_OF_DIAMONDS: Card = 'JD';
export const JACK_VALUE = -10;
/**
 * A game ends when a hand finishes with anyone at 50 or more; the lowest
 * total wins. **[house rule]** (the owner, 2026-10-03: *"we are now going to
 * play hearts to 50, not 4 rounds"*). The usual race to 100 ran far longer
 * than every other game here, and a fixed four hands was tried and dropped
 * the same day.
 */
export const GAME_TO = 50;

/**
 * The table's rules. The house plays with the jack and to 50; the standard game (no jack, to 100) is the variant
 * the outside players know, kept here for benchmarking against them (docs/notebook.md, entry 141) and, one day, for
 * tables that want it (the owner, 2026-10-14).
 */
export interface HeartsRules {
  /** Whether the J♦ pays its −10. */
  readonly jack: boolean;
  /** The total that ends the game once a hand finishes with anyone on it or above. */
  readonly to: number;
}
export const HOUSE_RULES: HeartsRules = { jack: true, to: GAME_TO };
/** What a table may choose (docs/rules-hearts.md): the J♦'s −10, on or off, and the total the game is played to. */
export const HEARTS_HOUSE: HouseRules = {
  versions: [1],
  rules: [
    {
      key: 'jack',
      label: 'J♦ bonus',
      choices: [
        { value: true, label: 'on' },
        { value: false, label: 'off' },
      ],
      default: true,
    },
    {
      key: 'to',
      label: 'Play to',
      choices: [27, 50, 100, 150, 200].map((n) => ({ value: n, label: String(n) })),
      default: GAME_TO,
    },
  ],
};

export const STANDARD_RULES: HeartsRules = { jack: false, to: 100 };

export const QUEEN_OF_SPADES: Card = 'QS';
/** All thirteen hearts and the queen: twenty-six points, and what shooting takes. */
export const MOON = 26;

export type PassDirection = 'left' | 'right' | 'across' | 'hold';
/** The rotation, by hand index: left, right, across, hold, left again. */
export const PASS_ROTATION: readonly PassDirection[] = ['left', 'right', 'across', 'hold'];

export type Action =
  /** Choose three cards to pass. All four seats do this before any resolve. */
  | { type: 'pass'; cards: readonly Card[] }
  | { type: 'play'; card: Card }
  | { type: 'next' };

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface HeartsTrick {
  leader: Seat;
  plays: readonly TrickPlay[];
  winner: Seat;
  /** Penalty points in this trick, the jack included, so the log can show them. */
  points: number;
}

export interface SeatResult {
  /** Hearts taken, 0–13. */
  hearts: number;
  queen: boolean;
  jack: boolean;
  shot: boolean;
  /** What this seat scored this deal: the sum of the three parts below. */
  points: number;
  fromHearts: number;
  fromQueen: number;
  fromJack: number;
}

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  direction: PassDirection;
  /** The seat that shot the moon, if any. */
  shooter: Seat | null;
  seats: readonly [SeatResult, SeatResult, SeatResult, SeatResult];
}

export interface HeartsState {
  readonly seed: number;
  readonly handIndex: number;
  readonly dealer: Seat;
  readonly phase: HeartsPhase;
  readonly direction: PassDirection;
  readonly hands: readonly [readonly Card[], readonly Card[], readonly Card[], readonly Card[]];
  /** Each seat's chosen three, null until they have chosen. Cleared on resolve. */
  readonly passing: readonly (readonly Card[] | null)[];
  /** What each seat received, once the pass has resolved. Empty on a hold hand. */
  readonly received: readonly (readonly Card[])[];
  readonly leader: Seat;
  readonly turn: Seat;
  readonly trick: readonly TrickPlay[];
  readonly tricks: readonly HeartsTrick[];
  /** Cards each seat has taken in tricks this deal, for scoring. */
  readonly taken: readonly (readonly Card[])[];
  readonly heartsBroken: boolean;
  readonly score: readonly [number, number, number, number];
  readonly results: readonly HandResult[];
  readonly actions: readonly Action[];
  readonly winner: Seat | null;
  /** House rules unless a game was started otherwise. */
  readonly rules: HeartsRules;
  /** The three each seat passed this hand, kept once the pass resolves (the passer knows where they went). */
  readonly sent: readonly (readonly Card[])[];
}

export function next(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

/** Where a seat's pass goes, given the direction. `hold` returns the seat itself. */
export function passTarget(seat: Seat, direction: PassDirection): Seat {
  switch (direction) {
    case 'left':
      return ((seat + 1) % 4) as Seat;
    case 'right':
      return ((seat + 3) % 4) as Seat;
    case 'across':
      return ((seat + 2) % 4) as Seat;
    case 'hold':
      return seat;
  }
}

export function directionFor(handIndex: number): PassDirection {
  return PASS_ROTATION[handIndex % PASS_ROTATION.length]!;
}

/** What a card costs whoever takes it. */
export function cardPoints(card: Card, rules: HeartsRules = HOUSE_RULES): number {
  if (card === JACK_OF_DIAMONDS) return rules.jack ? JACK_VALUE : 0;
  if (card === QUEEN_OF_SPADES) return 13;
  return suitOf(card) === 'H' ? 1 : 0;
}

export function pointsIn(cards: readonly Card[], rules: HeartsRules = HOUSE_RULES): number {
  return cards.reduce((n, c) => n + cardPoints(c, rules), 0);
}

/** No trump, so only the led suit can win. */
export function trickWinner(plays: readonly TrickPlay[]): Seat {
  const led = suitOf(plays[0]!.card);
  let best = plays[0]!;
  for (const p of plays.slice(1)) {
    if (suitOf(p.card) === led && rankOf(p.card) > rankOf(best.card)) best = p;
  }
  return best.seat;
}

function deal(seed: number, handIndex: number, dealer: Seat, results: readonly HandResult[], rules: HeartsRules): HeartsState {
  const rng = mulberry32((seed ^ (handIndex * 0x9e3779b1)) >>> 0);
  const pack = shuffle(FULL_DECK, rng);
  const hands = [
    sortCards(pack.slice(0, 13)),
    sortCards(pack.slice(13, 26)),
    sortCards(pack.slice(26, 39)),
    sortCards(pack.slice(39, 52)),
  ] as unknown as HeartsState['hands'];
  const direction = directionFor(handIndex);
  // A hold hand has nothing to pass, so it opens straight into play.
  const opener = SEATS.find((s) => hands[s].includes(OPENING_CARD))!;
  // Passing is simultaneous, so `turn` during it is only "who the table is
  // waiting on next" — it does not gate anyone's choice — but it still
  // reads as an order, so it starts to the dealer's left, same as any other
  // hand's first turn.
  const first: Seat = direction === 'hold' ? opener : next(dealer);
  return {
    seed,
    handIndex,
    dealer,
    phase: direction === 'hold' ? 'play' : 'pass',
    direction,
    hands,
    passing: [null, null, null, null],
    received: [[], [], [], []],
    leader: opener,
    turn: first,
    trick: [],
    tricks: [],
    taken: [[], [], [], []],
    heartsBroken: false,
    score: [0, 0, 0, 0],
    results,
    actions: [],
    winner: null,
    rules,
    sent: [[], [], [], []],
  };
}

export function newHeartsGame(seed: number, dealer: Seat = 3, rules: HeartsRules = HOUSE_RULES): HeartsState {
  return deal(seed, 0, dealer, [], rules);
}

/** Is this a legal set of three cards for `seat` to pass? */
export function isLegalPass(state: HeartsState, seat: Seat, cards: readonly Card[]): boolean {
  if (state.phase !== 'pass') return false;
  if (state.passing[seat] !== null) return false;
  if (cards.length !== PASS_CARDS) return false;
  if (new Set(cards).size !== PASS_CARDS) return false;
  return cards.every((c) => state.hands[seat].includes(c));
}

/**
 * Cards `seat` may legally play right now, empty unless it is their turn.
 *
 * The three restrictions, in the order they apply. Each one falls away if
 * obeying it would leave you nothing to play — which is the whole reason this
 * is not just a filter chain.
 */
export function legalCards(state: HeartsState, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat) return [];
  return legalFrom(state.hands[seat], {
    led: state.trick[0] ? suitOf(state.trick[0].card) : null,
    firstTrick: state.tricks.length === 0,
    opening: state.tricks.length === 0 && state.trick.length === 0,
    heartsBroken: state.heartsBroken,
  });
}

export interface LegalContext {
  /** The suit led, or null when this seat is on lead. */
  led: Suit | null;
  firstTrick: boolean;
  /** True only for the very first card of the hand, which must be the 2♣. */
  opening: boolean;
  heartsBroken: boolean;
}

/** The legality rules over a bare hand, so a view can apply them too. */
export function legalFrom(hand: readonly Card[], ctx: LegalContext): Card[] {
  if (ctx.opening) return hand.includes(OPENING_CARD) ? [OPENING_CARD] : [];

  let cards = [...hand];
  if (ctx.led !== null) {
    const following = cards.filter((c) => suitOf(c) === ctx.led);
    // Following suit outranks everything: a forced heart on the first trick is
    // legal, and so is a forced queen.
    if (following.length > 0) return following;
  } else if (!ctx.heartsBroken) {
    // Leading: hearts are barred until broken, unless hearts are all you hold.
    const other = cards.filter((c) => suitOf(c) !== 'H');
    if (other.length > 0) cards = other;
  }

  if (ctx.firstTrick) {
    // Discarding on the first trick: no points may be thrown away on it.
    const safe = cards.filter((c) => suitOf(c) !== 'H' && c !== QUEEN_OF_SPADES);
    if (safe.length > 0) cards = safe;
  }
  return cards;
}

function scoreHand(state: HeartsState): HeartsState {
  const raw = SEATS.map((s) => {
    const cards = state.taken[s]!;
    return {
      hearts: cards.filter((c) => suitOf(c) === 'H').length,
      queen: cards.includes(QUEEN_OF_SPADES),
      jack: cards.includes(JACK_OF_DIAMONDS),
    };
  });
  // Shooting the moon is the twenty-six penalty points and nothing else: the
  // jack is scored normally whoever took it, which is the owner's house rule.
  const shooter = SEATS.find((s) => raw[s]!.hearts === 13 && raw[s]!.queen) ?? null;

  const seats = SEATS.map((s) => {
    const r = raw[s]!;
    const fromJack = r.jack && state.rules.jack ? JACK_VALUE : 0;
    if (shooter !== null) {
      const penalty = s === shooter ? 0 : MOON;
      return { ...r, shot: s === shooter, fromHearts: penalty, fromQueen: 0, fromJack, points: penalty + fromJack };
    }
    const fromHearts = r.hearts;
    const fromQueen = r.queen ? 13 : 0;
    return { ...r, shot: false, fromHearts, fromQueen, fromJack, points: fromHearts + fromQueen + fromJack };
  }) as unknown as readonly [SeatResult, SeatResult, SeatResult, SeatResult];

  const result: HandResult = {
    handIndex: state.handIndex,
    dealer: state.dealer,
    direction: state.direction,
    shooter,
    seats,
  };
  const score = SEATS.map((s) => state.score[s] + seats[s]!.points) as unknown as readonly [number, number, number, number];
  const results = [...state.results, result];
  const over = Math.max(...score) >= state.rules.to;
  // Lowest score wins; the earliest seat takes a tie, and the table says so.
  const best = Math.min(...score);
  return {
    ...state,
    phase: over ? 'over' : 'handOver',
    score,
    results,
    winner: over ? (SEATS.find((s) => score[s] === best) ?? null) : null,
  };
}

/** The pass resolves in one step once every seat has chosen. */
function resolvePass(state: HeartsState): HeartsState {
  const chosen = state.passing as readonly (readonly Card[])[];
  const hands = SEATS.map((s) => state.hands[s]!.filter((c) => !chosen[s]!.includes(c))) as Card[][];
  const received = SEATS.map(() => [] as Card[]);
  for (const s of SEATS) {
    const to = passTarget(s, state.direction);
    hands[to]!.push(...chosen[s]!);
    received[to] = sortCards(chosen[s]!);
  }
  const sorted = hands.map(sortCards) as unknown as HeartsState['hands'];
  // Whoever now holds the 2♣ leads, which the pass may well have changed.
  const opener = SEATS.find((s) => sorted[s].includes(OPENING_CARD))!;
  return {
    ...state,
    phase: 'play',
    hands: sorted,
    passing: [null, null, null, null],
    received,
    sent: chosen.map((c) => sortCards(c)),
    leader: opener,
    turn: opener,
  };
}

export function applyAction(state: HeartsState, action: Action): HeartsState {
  const s = { ...state, actions: [...state.actions, action] };

  switch (action.type) {
    case 'pass': {
      // The turn marks whose choice the *table* is waiting on; any seat that
      // has not chosen may choose, since nobody can see the others.
      const seat = state.turn;
      if (!isLegalPass(state, seat, action.cards)) throw new Error('illegal pass');
      const passing = state.passing.map((p, i) => (i === seat ? sortCards(action.cards) : p));
      const waiting: Seat = SEATS.find((x) => passing[x] === null) ?? seat;
      const filled = { ...s, passing, turn: waiting };
      return passing.every((p) => p !== null) ? resolvePass(filled) : filled;
    }

    case 'play': {
      const seat = state.turn;
      if (!legalCards(state, seat).includes(action.card)) throw new Error('illegal card');
      const hands = state.hands.map((h, i) => (i === seat ? h.filter((c) => c !== action.card) : h)) as unknown as HeartsState['hands'];
      const trick = [...state.trick, { seat, card: action.card }];
      // Hearts break the moment one is played, led or discarded.
      const heartsBroken = state.heartsBroken || suitOf(action.card) === 'H';
      if (trick.length < 4) {
        return { ...s, hands, trick, heartsBroken, turn: next(seat) };
      }
      const winner = trickWinner(trick);
      const cards = trick.map((p) => p.card);
      const taken = state.taken.map((t, i) => (i === winner ? [...t, ...cards] : t));
      const done: HeartsState = {
        ...s,
        hands,
        trick: [],
        tricks: [...state.tricks, { leader: state.leader, plays: trick, winner, points: pointsIn(cards, state.rules) }],
        taken,
        heartsBroken,
        leader: winner,
        turn: winner,
      };
      return done.tricks.length === TRICKS ? scoreHand(done) : done;
    }

    case 'next': {
      if (state.phase !== 'handOver') throw new Error('hand is not over');
      const fresh = deal(state.seed, state.handIndex + 1, next(state.dealer), state.results, state.rules);
      return { ...fresh, score: state.score, actions: [...state.actions, action] };
    }
  }
}

export function replayHearts(seed: number, dealer: Seat, actions: readonly Action[], rules: HeartsRules = HOUSE_RULES): HeartsState {
  let state = newHeartsGame(seed, dealer, rules);
  for (const a of actions) state = applyAction(state, a);
  return state;
}

// ---------------------------------------------------------------------------
// Views: what one seat is entitled to know.
// ---------------------------------------------------------------------------

export interface HeartsView {
  seat: Seat;
  phase: HeartsPhase;
  hand: readonly Card[];
  direction: PassDirection;
  /** Your own three, once chosen, and the three you were given. */
  myPass: readonly Card[] | null;
  received: readonly Card[];
  /** Which seats have chosen: public, since the pass is simultaneous. */
  passed: readonly boolean[];
  dealer: Seat;
  leader: Seat;
  turn: Seat;
  trick: readonly TrickPlay[];
  tricks: readonly HeartsTrick[];
  /** What each seat has taken, which is face up on the table and public. */
  taken: readonly (readonly Card[])[];
  handSizes: readonly [number, number, number, number];
  heartsBroken: boolean;
  /** Cards this seat has not seen: not in its hand, not played, not taken. */
  unseen: readonly Card[];
  score: readonly [number, number, number, number];
  results: readonly HandResult[];
  rules: HeartsRules;
  /** The three this seat passed this hand, once the pass has resolved; empty before, and on a hold. */
  sent: readonly Card[];
}

export function heartsView(state: HeartsState, seat: Seat): HeartsView {
  const onTable = state.trick.map((p) => p.card);
  const seen = new Set<Card>([...state.hands[seat], ...state.taken.flat(), ...onTable]);
  // A card you passed is known to its recipient, not to you; a card you were
  // given you have already, so `hand` covers it.
  const unseen = FULL_DECK.filter((c) => !seen.has(c));
  return {
    seat,
    phase: state.phase,
    hand: state.hands[seat],
    direction: state.direction,
    myPass: state.passing[seat] ?? null,
    received: state.received[seat] ?? [],
    passed: SEATS.map((x) => state.passing[x] !== null),
    dealer: state.dealer,
    leader: state.leader,
    turn: state.turn,
    trick: state.trick,
    tricks: state.tricks,
    taken: state.taken,
    handSizes: [state.hands[0].length, state.hands[1].length, state.hands[2].length, state.hands[3].length],
    heartsBroken: state.heartsBroken,
    unseen,
    score: state.score,
    results: state.results,
    rules: state.rules,
    sent: state.sent[seat] ?? [],
  };
}

/** Cards the viewing seat may legally play, from a view alone. */
export function legalCardsFromView(view: HeartsView): Card[] {
  if (view.phase !== 'play' || view.turn !== view.seat) return [];
  return legalFrom(view.hand, {
    led: view.trick[0] ? suitOf(view.trick[0].card) : null,
    firstTrick: view.tricks.length === 0,
    opening: view.tricks.length === 0 && view.trick.length === 0,
    heartsBroken: view.heartsBroken,
  });
}
