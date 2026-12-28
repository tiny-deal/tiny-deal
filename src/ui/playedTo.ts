// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A game played up to a step by the app's Easy in every seat, for `?seed=<n>&from=<step>` (storage.ts): the same seed is
 * always the same game, so an address can open on whatever happens in it.
 */
import { mulberry32 } from '../engine/rng';
import { specOfLog } from '../engine/specs';
import type { GameKey } from '../rooms/protocol';
import { brainFor } from './friend/brain';

/** The deal's first `step` actions, going on from those it has (its rules' entry), or its whole game if that is shorter. */
export async function playedTo(game: GameKey, deal: { seed: number; dealer: number; actions: readonly unknown[] }, step: number): Promise<unknown[]> {
  const actions = [...deal.actions];
  const spec = specOfLog(game, actions);
  const brain = await brainFor(game);
  let state = spec.replay({ ...deal, actions: actions as never[] });
  while (actions.length < step && spec.winners(state).length === 0) {
    const action = spec.nextDealer(state) !== null ? { type: 'next' } : brain(state, mulberry32((deal.seed ^ (actions.length * 2654435761)) >>> 0));
    state = spec.apply(state, action as never);
    actions.push(action);
  }
  return actions;
}
