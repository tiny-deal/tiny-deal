// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the table is waiting for, read off any game's own state: whose move it is, which kind it is (pace.ts), and how
 * long the screen is busy before they can make it. In real seats, as the log is. The turn's clock (turnClock.ts) and the
 * pretend friend (friend.ts) both go by it.
 */
import { isRulesEntry } from '../engine/houseRules';
import type { HeartsState } from '../engine/hearts';
import type { NinetyNineState } from '../engine/ninetyNine';
import type { OceansState } from '../engine/oceans';
import { SPECS } from '../engine/specs';
import type { GameKey, LoggedAction, Owed } from '../rooms/protocol';

/** The deal thrown, the finished trick read and gathered, the finished hand: at the normal speed, the same for every screen. */
const AFTER_DEAL_MS = 3500;
const AFTER_TRICK_MS = 1500;
const AFTER_HAND_MS = 2500;

export interface Waiting {
  seat: number;
  owed: Owed;
  /** What the move shows before it can be answered. */
  settle: number;
  /** The game's first deal, which is told to the table and isn't an action. */
  firstDeal: boolean;
  /** A later hand's deal. */
  nextDeal: boolean;
  /** Set in a round everyone answers at once: it began `from` moves in, and which seats' answers the game has taken. */
  round: Round | null;
}

export interface Round {
  from: number;
  taken: readonly boolean[];
}

/** What every engine's state has, as far as this reads one. */
export interface AnyState {
  turn: number;
  phase: string;
  trick?: readonly unknown[];
}

/** The phases in which a card is played (drawing or folding in Ocean's Eleven is one), and those in which both only turn one up. */
const PLAYS: ReadonlySet<string> = new Set(['play', 'build', 'score']);
const FLIPS: ReadonlySet<string> = new Set(['handOver', 'flip']);

/**
 * The rounds a table shows as everyone's at once, though the engine takes the answers one seat at a time: which seats'
 * it has, by the state's own seats. Null in any other phase.
 */
const ROUNDS: Partial<Record<GameKey, (state: never) => readonly boolean[] | null>> = {
  hearts: (s: HeartsState) => (s.phase === 'pass' ? s.passing.map((p) => p !== null) : null),
  // The bids, and then the premium: nobody hears an answer to that until all are in.
  'ninety-nine': (s: NinetyNineState) =>
    s.phase === 'bid' ? s.bids.map((b) => b !== null) : s.phase === 'declare' ? s.bids.map((_, seat) => s.offers.some((o) => o.seat === seat)) : null,
  'oceans-eleven': (s: OceansState) => (s.phase === 'flip' || s.phase === 'handOver' ? s.ready : null),
};

/** The round being answered in `state`, `length` moves into the game; null when the table waits on one seat. */
export function roundOf(game: GameKey, state: AnyState, length: number): Round | null {
  const taken = ROUNDS[game]?.(state as never) ?? null;
  return taken && { from: length - taken.filter(Boolean).length, taken };
}

/** Null once the game is over. `dealt`: the table has been told of the first deal. */
export function waitingFor(game: GameKey, state: AnyState, log: readonly LoggedAction[], dealt: boolean): Waiting | null {
  if (state.phase === 'over') return null;
  const spec = SPECS[game];
  const opened = log.length > (isRulesEntry(log[0]?.action) ? 1 : 0);
  if (!dealt && !opened) return { seat: spec.dealer(state), owed: 'deal', settle: 0, firstDeal: true, nextDeal: false, round: null };
  const dealer = spec.nextDealer(state);
  if (dealer !== null) return { seat: dealer, owed: 'deal', settle: AFTER_HAND_MS, firstDeal: false, nextDeal: true, round: null };
  // A round's time runs from its start, whoever has answered since.
  const round = roundOf(game, state, log.length);
  const began = round?.from ?? log.length;
  const last = log[began - 1]?.action as { type?: string } | undefined;
  const settle = began === 0 || isRulesEntry(last) || last?.type === 'next' ? AFTER_DEAL_MS : state.trick?.length === 0 ? AFTER_TRICK_MS : 0;
  const owed = PLAYS.has(state.phase) ? 'play' : FLIPS.has(state.phase) ? 'deal' : 'choose';
  return { seat: state.turn, owed, settle, firstDeal: false, nextDeal: false, round };
}
