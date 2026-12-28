// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A reference match at one of its steps (docs/plans/21-reference-matches.md), for a game with nothing of its own to
 * stage: the table as it stands after that many actions, frozen. Seats are local: 0 is you. Trick games before
 * `npm run new-game` each keep a stage.ts that does this and more.
 */
import type { TableSpec } from '../engine/spec';
import type { TrickState } from './trickController';

/** What scripts/reference-match.mts writes to src/ui/<game>/reference.json. */
export interface Reference<Action> {
  seed: number;
  dealer: number;
  steps: number;
  kinds: { kind: string; step: number }[];
  crowded: number;
  actions: Action[];
}

export interface Scene<State, Trick> {
  game: State;
  /** A trick lying finished in the middle, as it does for a moment before it is swept. */
  shownTrick: Trick | null;
  /** The seat the table waits on to deal. */
  toDeal: number | null;
  /** The hand has just ended: the table waits on `toDeal` only once its cards have gathered. */
  gather: boolean;
  /** You may act. */
  yourTurn: boolean;
}

/** The names a replay draws round the table from your left, as the script's labels say them. */
export const REPLAY_NAMES = ['You', 'Leslie', 'Theresa', 'Bonnie', 'Brenda', 'Julie'] as const;
/** The longest a room allows (MAX_NAME_LENGTH, 24). */
export const LONG_NAMES = ['You', 'Christopher Featherstone', 'Maximiliana Wolfenbarger', 'Bartholomew Underwoodley', 'Alexandria Montgomeryson', 'Theodora Abernathy-Smith'] as const;

/** The reference match after `step` actions, as the table shows it then. */
export function replayScene<State extends TrickState<Trick> & { readonly trick: readonly unknown[] }, Action, Trick>(spec: TableSpec<State, Action>, ref: Reference<Action>, step: number): Scene<State, Trick> {
  const n = Math.max(0, Math.min(step, ref.actions.length));
  let before = spec.newGame(ref.seed, ref.dealer);
  let game = before;
  for (let i = 0; i < n; i++) {
    before = game;
    game = spec.apply(game, ref.actions[i]!);
  }
  const between = game.phase === 'handOver' || game.phase === 'over';
  const justDone = n > 0 && !between && game.trick.length === 0 && game.tricks.length > before.tricks.length;
  const shownTrick = justDone ? game.tricks[game.tricks.length - 1]! : null;
  return { game, shownTrick, toDeal: spec.nextDealer(game), gather: game.phase === 'handOver', yourTurn: !shownTrick && !between && game.turn === 0 };
}
