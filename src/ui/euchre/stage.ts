// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre's reference match, replayed (docs/plans/21-reference-matches.md; src/ui/stage.ts): the real table at any step
 * of a match chosen by scripts/reference-match.mts, frozen. Seats are local: 0 is you, 2 your partner.
 */
import { applyAction, newEuchreGame, next, type Action, type EuchreState, type EuchreTrick, type Seat } from '../../engine/euchre';
import reference from './reference.json';

const YOU: Seat = 0;

export interface EuchreScene {
  game: EuchreState;
  /** A trick lying finished in the middle, as it does for a moment before it is swept. */
  shownTrick: EuchreTrick | null;
  /** The seat the table waits on to deal. */
  toDeal: Seat | null;
  /** The hand has just ended: the table waits on `toDeal` only once its cards have gathered. */
  gather?: boolean;
  /** You may act: bid, discard or play. */
  yourTurn: boolean;
  names?: Partial<Record<Seat, string>>;
  people?: readonly Seat[];
}

/** The names the script's labels use (scripts/reference-match.mts, EUCHRE_NAMES). */
const AI_NAMES: Partial<Record<Seat, string>> = { 1: 'Leslie', 2: 'Theresa', 3: 'Bonnie' };
/** The longest name a room allows (MAX_NAME_LENGTH, 24). */
const LONG_NAMES: Partial<Record<Seat, string>> = { 1: 'Christopher Featherstone', 2: 'Maximiliana Wolfenbarger', 3: 'Bartholomew Underwoodley' };

export const EUCHRE_REFERENCE = reference as { seed: number; dealer: Seat; steps: number; kinds: { kind: string; step: number }[]; crowded: number; actions: Action[] };

/** The reference match after `step` actions, as the table shows it then. */
export function euchreReplay(step: number, long: boolean): EuchreScene {
  const { seed, dealer, actions } = EUCHRE_REFERENCE;
  const n = Math.max(0, Math.min(step, actions.length));
  let before = newEuchreGame(seed, dealer);
  let game = before;
  for (let i = 0; i < n; i++) {
    before = game;
    game = applyAction(game, actions[i]!);
  }
  const named = long ? { names: LONG_NAMES, people: [1, 2, 3] as Seat[] } : { names: AI_NAMES };
  if (game.phase === 'handOver') return { game, shownTrick: null, toDeal: next(game.dealer), gather: true, yourTurn: false, ...named };
  const justDone = n > 0 && game.phase === 'play' && game.trick.length === 0 && game.tricks.length > before.tricks.length;
  const shownTrick = justDone ? game.tricks[game.tricks.length - 1]! : null;
  const yourTurn = !shownTrick && game.turn === YOU && ['bid1', 'bid2', 'discard', 'play'].includes(game.phase);
  return { game, shownTrick, toDeal: null, yourTurn, ...named };
}
