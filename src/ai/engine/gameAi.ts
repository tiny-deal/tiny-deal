// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A game's AI, as anything that plays the game from outside its table needs it: the worker (src/ui/aiGameWorker.ts),
 * the arena (src/cli/gameArena.ts), the league (src/league/standard.ts), the reference match and the generic tests
 * (src/testing/game.ts). Each game made by `npm run new-game` exports one from src/ai/<game>/index.ts, and those find
 * it there by the game's folder, so none of them keeps a list. The games before it wired each of these by hand.
 */
import type { Rng } from '../../engine/rng';
import type { TableSpec } from '../../engine/spec';
import type { AppLevel, GameKey } from '../../rooms/protocol';
import type { KnobFile, KnobValues } from './knobs';

export interface Player<View, Action> {
  readonly name: string;
  act(view: View, rng: Rng): Action;
}

export interface GameAi<State, View, Action, K extends KnobValues> {
  readonly key: GameKey;
  readonly spec: TableSpec<State, Action>;
  /** What a seat may see: the only thing a player is handed. */
  view(state: State, seat: number): View;
  /** Every action open to the view's seat now: Random's choice, and the first of them the worker's last resort. */
  legal(view: View): readonly Action[];
  readonly knobs: KnobFile<K>;
  player(name: string, knobs: K): Player<View, Action>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type AnyGameAi = GameAi<any, any, any, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export function randomPlayer<State, View, Action, K extends KnobValues>(ai: GameAi<State, View, Action, K>): Player<View, Action> {
  return {
    name: 'random',
    act: (view, rng) => {
      const legal = ai.legal(view);
      return legal[Math.floor(rng() * legal.length)]!;
    },
  };
}

/** A level's player with no clock, as the league and the tests play it. */
export const levelPlayer = <State, View, Action, K extends KnobValues>(ai: GameAi<State, View, Action, K>, level: AppLevel): Player<View, Action> => ai.player(level, ai.knobs.presets[level]!);
