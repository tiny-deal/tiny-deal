// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven rules engine. Same design as every other engine here: pure functions over immutable state,
 * deterministic from a seed plus a list of actions, and a view that shows a seat only what it may know.
 *
 * Each seat has its own 52-card pack, shuffled by the seed. A hand: both turn up a card; whoever's row is behind as a
 * poker hand (poker.ts) deals another or concedes; equal rows both deal. First to six hands. See
 * docs/rules-oceans-eleven.md.
 *
 * Nothing in the game is hidden but the order of each deck: every card that leaves a deck is face up, so what is left
 * in each is known to both seats (the view's `left`).
 */
import { FULL_DECK, sortCards, type Card } from './cards';
import type { HouseRules } from './houseRules';
import { compareRows, type Wild } from './poker';
import { mulberry32, shuffle } from './rng';

export type Seat = 0 | 1;
/**
 * - `handOver`: between hands (and before the first). The last hand's rows are still on the table; both seats must
 *   say they are ready before the next hand's first cards turn up.
 * - `flip`: the rows are equal, so both owe a card; both must say they are ready first.
 * - `play`: the seat that is behind draws or folds.
 */
export type Phase = 'handOver' | 'flip' | 'play' | 'over';

/** Hands needed to win the game: the best of eleven. */
export const HANDS_TO_WIN = 6;

export interface OceansRules {
  /** Which cards are wild (poker.ts). */
  readonly wild: Wild;
}

/** The rules of every game that doesn't say otherwise. */
export const OCEANS_RULES: OceansRules = { wild: 'twos' };

/** What a table may choose (docs/rules-oceans-eleven.md, variants). */
export const OCEANS_HOUSE: HouseRules = {
  versions: [1],
  rules: [
    {
      key: 'wild',
      label: 'Wild cards',
      choices: [
        { value: 'twos', label: 'twos' },
        { value: 'none', label: 'none' },
      ],
      default: 'twos',
    },
  ],
};

export function other(seat: Seat): Seat {
  return seat === 0 ? 1 : 0;
}

/**
 * The seat that is behind deals another card (Draw) or concedes (Fold). When both owe a card (a new hand, or equal
 * rows), each seat says `flip` when it is ready, and the cards turn up once both have.
 */
export type Action = { type: 'deal' } | { type: 'concede' } | { type: 'flip' };

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  /** Null only when both decks ran out on equal rows: nobody wins it. */
  winner: Seat | null;
  /** Each seat's row as the hand ended. */
  rows: readonly [readonly Card[], readonly Card[]];
  /** Conceded by choice; given up for want of a card to deal; or both out of cards. */
  end: 'conceded' | 'out' | 'bothOut';
}

export interface OceansState {
  readonly seed: number;
  readonly handIndex: number;
  /** Alternates each hand, for the log; it deals nobody anything and decides nothing. */
  readonly dealer: Seat;
  readonly phase: Phase;
  /** Each seat's deck, top card first. */
  readonly decks: readonly [readonly Card[], readonly Card[]];
  /** Each seat's face-up row this hand, in the order turned up. Kept on the table once the hand is over, until the next. */
  readonly rows: readonly [readonly Card[], readonly Card[]];
  /** In play, the seat that is behind and must deal or concede; when both owe a card, the first not yet ready. */
  readonly turn: Seat;
  /** When both owe a card: who has said they are ready. Both false otherwise. */
  readonly ready: readonly [boolean, boolean];
  /** Hands won. */
  readonly score: readonly [number, number];
  readonly results: readonly HandResult[];
  /** Set once the game is over, unless it is a draw. */
  readonly winner: Seat | null;
  readonly rules: OceansRules;
  readonly actions: readonly Action[];
}

function deckSeed(seed: number, seat: Seat): number {
  return (Math.imul(seed ^ 0x2545f491, 1_000_003) + (seat + 1) * 104_729) >>> 0;
}

/** Seat `seat`'s deck in a game dealt from `seed`. */
export function deckOf(seed: number, seat: Seat): Card[] {
  return shuffle(FULL_DECK, mulberry32(deckSeed(seed, seat)));
}

type Pair<T> = readonly [T, T];
const pair = <T>(a: T, b: T): Pair<T> => [a, b];

const NOT_READY: Pair<boolean> = pair(false, false);

/** The hand is over: score it, and end the game if it is decided. */
function endHand(s: OceansState, winner: Seat | null, end: HandResult['end']): OceansState {
  const score: Pair<number> = winner === null ? s.score : winner === 0 ? pair(s.score[0] + 1, s.score[1]) : pair(s.score[0], s.score[1] + 1);
  const results = [...s.results, { handIndex: s.handIndex, dealer: s.dealer, winner, rows: s.rows, end }];
  const base: OceansState = { ...s, score, results, turn: 0, ready: NOT_READY };
  if (winner !== null && score[winner] >= HANDS_TO_WIN) return { ...base, phase: 'over', winner };
  const out0 = s.decks[0].length === 0;
  const out1 = s.decks[1].length === 0;
  if (out0 && out1) {
    const decided: Seat | null = score[0] > score[1] ? 0 : score[1] > score[0] ? 1 : null;
    return { ...base, phase: 'over', winner: decided };
  }
  // One deck is out: nobody has a choice left, so every hand still to play is decided at once, each by a single
  // card from the other deck, until the game is won or that deck runs out too (docs/rules-oceans-eleven.md).
  if (out0 || out1) {
    const next = { ...base, handIndex: s.handIndex + 1, dealer: other(s.dealer), rows: pair<readonly Card[]>([], []) };
    const left: Seat = out0 ? 1 : 0;
    return endHand(flip(next, [left]), left, 'out');
  }
  return { ...base, phase: 'handOver' };
}

function flip(s: OceansState, seats: readonly Seat[]): OceansState {
  const decks = [...s.decks] as Card[][];
  const rows = [...s.rows] as Card[][];
  for (const seat of seats) {
    rows[seat] = [...rows[seat]!, decks[seat]![0]!];
    decks[seat] = decks[seat]!.slice(1);
  }
  return { ...s, decks: pair(decks[0]!, decks[1]!), rows: pair(rows[0]!, rows[1]!) };
}

/** Compare: someone draws or folds, both owe a card, or the hand is over for want of one. */
function settle(s: OceansState): OceansState {
  const cmp = compareRows(s.rows[0], s.rows[1], s.rules.wild);
  const out0 = s.decks[0].length === 0;
  const out1 = s.decks[1].length === 0;
  if (cmp === 0) {
    // Equal rows: both owe a card, once both are ready. Whoever cannot deal gives the hand up.
    if (out0 && out1) return endHand(s, null, 'bothOut');
    if (out0) return endHand(s, 1, 'out');
    if (out1) return endHand(s, 0, 'out');
    return { ...s, phase: 'flip', turn: 0, ready: NOT_READY };
  }
  const behind: Seat = cmp < 0 ? 0 : 1;
  if (behind === 0 ? out0 : out1) return endHand(s, other(behind), 'out');
  return { ...s, phase: 'play', turn: behind, ready: NOT_READY };
}

/** A new hand: both turn up a card. (A deck that is out never gets here: endHand decides the rest at once.) */
function startHand(s: OceansState): OceansState {
  const first = s.results.length === 0;
  const fresh: OceansState = {
    ...s,
    handIndex: first ? s.handIndex : s.handIndex + 1,
    dealer: first ? s.dealer : other(s.dealer),
    rows: pair<readonly Card[]>([], []),
    phase: 'play',
  };
  return settle(flip(fresh, [0, 1]));
}

/** A new game: nothing turned up yet, waiting on both seats to be ready for the first hand. */
export function newOceansGame(seed: number, dealer: Seat = 1, rules: OceansRules = OCEANS_RULES): OceansState {
  return {
    seed,
    handIndex: 0,
    dealer,
    phase: 'handOver',
    decks: pair(deckOf(seed, 0), deckOf(seed, 1)),
    rows: pair<readonly Card[]>([], []),
    turn: 0,
    ready: NOT_READY,
    score: pair(0, 0),
    results: [],
    winner: null,
    rules,
    actions: [],
  };
}

export class OceansIllegalAction extends Error {}

/** The seat that is behind may concede, unless the other has five hands already: then it must deal. */
export function mayConcede(state: Pick<OceansState, 'phase' | 'turn' | 'score'>): boolean {
  return state.phase === 'play' && state.score[other(state.turn)] < HANDS_TO_WIN - 1;
}

/** Both seats owe a card: a new hand, or equal rows. */
export function bothOwe(phase: Phase): boolean {
  return phase === 'handOver' || phase === 'flip';
}

/**
 * What `seat` may do now: deal or concede when it is behind in play; say it is ready when both owe a card and the
 * engine is taking that seat's word next (it takes them one seat at a time, as Hearts takes passes, so a table lets
 * either player tap first and sends the second tap once the first has gone in).
 */
export function legalActions(state: Pick<OceansState, 'phase' | 'turn' | 'score'>, seat: Seat): Action['type'][] {
  if (state.turn !== seat) return [];
  if (bothOwe(state.phase)) return ['flip'];
  if (state.phase !== 'play') return [];
  return mayConcede(state) ? ['deal', 'concede'] : ['deal'];
}

/** Apply an action for the seat whose turn it is. Throws on an illegal one. */
export function applyAction(state: OceansState, action: Action): OceansState {
  const seat = state.turn;
  const actions = [...state.actions, action];
  if (!legalActions(state, seat).includes(action.type)) {
    throw new OceansIllegalAction(`Illegal ${action.type} by seat ${seat} in phase ${state.phase}`);
  }
  switch (action.type) {
    case 'deal':
      return { ...settle(flip(state, [seat])), actions };
    case 'concede':
      return { ...endHand(state, other(seat), 'conceded'), actions };
    case 'flip': {
      const ready: Pair<boolean> = seat === 0 ? pair(true, state.ready[1]) : pair(state.ready[0], true);
      if (!ready[0] || !ready[1]) return { ...state, ready, turn: ready[0] ? 1 : 0, actions };
      const go = { ...state, ready: NOT_READY };
      return { ...(state.phase === 'handOver' ? startHand(go) : settle(flip(go, [0, 1]))), actions };
    }
  }
}

export function replayOceans(seed: number, dealer: Seat, actions: readonly Action[], rules: OceansRules = OCEANS_RULES): OceansState {
  return actions.reduce((s, a) => applyAction(s, a), newOceansGame(seed, dealer, rules));
}

/** The cards still in `seat`'s deck, which both seats know (every other card of the pack has been face up). */
export function cardsLeft(state: Pick<OceansState, 'decks'>, seat: Seat): Card[] {
  return sortCards(state.decks[seat]);
}

// ---------------------------------------------------------------------------
// The view
// ---------------------------------------------------------------------------

export interface OceansView {
  seat: Seat;
  phase: Phase;
  handIndex: number;
  dealer: Seat;
  turn: Seat;
  ready: readonly [boolean, boolean];
  rows: readonly [readonly Card[], readonly Card[]];
  /** What is left in each deck, in no particular order: everything but the order is known. */
  left: readonly [readonly Card[], readonly Card[]];
  score: readonly [number, number];
  results: readonly HandResult[];
  winner: Seat | null;
  rules: OceansRules;
}

export function oceansView(state: OceansState, seat: Seat): OceansView {
  return {
    seat,
    phase: state.phase,
    handIndex: state.handIndex,
    dealer: state.dealer,
    turn: state.turn,
    ready: state.ready,
    rows: state.rows,
    left: pair(cardsLeft(state, 0), cardsLeft(state, 1)),
    score: state.score,
    results: state.results,
    winner: state.winner,
    rules: state.rules,
  };
}

export function legalFromView(view: OceansView): Action['type'][] {
  return legalActions(view, view.seat);
}
