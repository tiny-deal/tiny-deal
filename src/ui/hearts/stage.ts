// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' reference match, replayed (docs/plans/21-reference-matches.md; src/ui/stage.ts): the real table at any step
 * of a match chosen by scripts/reference-match.mts, frozen. Seats are local: 0 is you.
 */
import { applyAction, newHeartsGame, next, type Action, type HeartsState, type HeartsTrick, type Seat } from '../../engine/hearts';
import reference from './reference.json';

const YOU: Seat = 0;

export interface HeartsScene {
  game: HeartsState;
  /** A trick lying finished in the middle, as it does for a moment before it is swept. */
  shownTrick: HeartsTrick | null;
  /** The seat the table waits on to deal. */
  toDeal: Seat | null;
  /** The hand has just ended: the table waits on `toDeal` only once its cards have gathered. */
  gather?: boolean;
  /** You may act: choose your three, or play. */
  yourTurn: boolean;
  names?: Partial<Record<Seat, string>>;
  people?: readonly Seat[];
}

/** The names the script's labels use (scripts/reference-match.mts, HEARTS_NAMES). */
const AI_NAMES: Partial<Record<Seat, string>> = { 1: 'Leslie', 2: 'Theresa', 3: 'Bonnie' };
/** The longest name a room allows (MAX_NAME_LENGTH, 24). */
const LONG_NAMES: Partial<Record<Seat, string>> = { 1: 'Christopher Featherstone', 2: 'Maximiliana Wolfenbarger', 3: 'Bartholomew Underwoodley' };

export const HEARTS_REFERENCE = reference as { seed: number; dealer: Seat; steps: number; kinds: { kind: string; step: number }[]; crowded: number; actions: Action[] };

/** The reference match after `step` actions, as the table shows it then. */
export function heartsReplay(step: number, long: boolean): HeartsScene {
  const { seed, dealer, actions } = HEARTS_REFERENCE;
  const n = Math.max(0, Math.min(step, actions.length));
  let before = newHeartsGame(seed, dealer);
  let game = before;
  for (let i = 0; i < n; i++) {
    before = game;
    game = applyAction(game, actions[i]!);
  }
  const named = long ? { names: LONG_NAMES, people: [1, 2, 3] as Seat[] } : { names: AI_NAMES };
  if (game.phase === 'handOver') return { game, shownTrick: null, toDeal: next(game.dealer), gather: true, yourTurn: false, ...named };
  const justDone = n > 0 && game.phase === 'play' && game.trick.length === 0 && game.tricks.length > before.tricks.length;
  const shownTrick = justDone ? game.tricks[game.tricks.length - 1]! : null;
  const yourTurn = !shownTrick && ((game.phase === 'pass' && game.passing[YOU] === null) || (game.phase === 'play' && game.turn === YOU));
  return { game, shownTrick, toDeal: null, yourTurn, ...named };
}
