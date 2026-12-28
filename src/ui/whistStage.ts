// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's reference match, replayed (docs/plans/21-reference-matches.md; src/ui/stage.ts): the real table at
 * any step of a deal chosen by scripts/reference-match.mts, frozen. You are player 0.
 */
import { applyAction, newGame, type Action, type GameState, type PlayerId, type Trick } from '../engine/germanWhist';
import reference from './whistReference.json';

export interface WhistScene {
  game: GameState;
  /** A trick lying finished in the middle, as it does for a moment before it is swept. */
  shownTrick: Trick | null;
  /** The stock has run out and your build tricks wait to be turned over. */
  holdPile: boolean;
  /** You may play. */
  yourTurn: boolean;
}

export const WHIST_REFERENCE = reference as { seed: number; dealer: PlayerId; steps: number; kinds: { kind: string; step: number }[]; crowded: number; actions: Action[] };

/** The reference deal after `step` cards, as the table shows it then. */
export function whistReplay(step: number): WhistScene {
  const { seed, dealer, actions } = WHIST_REFERENCE;
  const n = Math.max(0, Math.min(step, actions.length));
  let before = newGame(seed, dealer);
  let game = before;
  for (let i = 0; i < n; i++) {
    before = game;
    game = applyAction(game, actions[i]!);
  }
  const holdPile = game.phase === 'score' && game.tricks.length === 13;
  const justDone = n > 0 && game.phase !== 'over' && !holdPile && game.trick.length === 0 && game.tricks.length > before.tricks.length;
  const shownTrick = justDone ? game.tricks[game.tricks.length - 1]! : null;
  return { game, shownTrick, holdPile, yourTurn: !shownTrick && !holdPile && game.phase !== 'over' && game.turn === 0 };
}
