// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The worker of a game with a `GameAi` (src/ai/engine/gameAi.ts), whole: every level is the shared engine at its
 * preset, on the beat it is asked in (src/ai/engine/beat.ts). The game's own worker file is one call to this, because
 * a worker needs an entry of its own.
 */
import { onBeat } from '../ai/engine/beat';
import { randomPlayer, type GameAi } from '../ai/engine/gameAi';
import type { KnobValues } from '../ai/engine/knobs';
import type { Algorithm } from '../rooms/protocol';
import { runGameWorker } from './workerFactory';

export function runAiWorker<State, View extends { phase: string }, Action, K extends KnobValues & { thinkMs: number | null }>(ai: GameAi<State, View, Action, K>): void {
  const beat = onBeat(ai.knobs, ai.player);
  const random = randomPlayer(ai);
  runGameWorker<View, Algorithm, Action>({
    label: ai.key,
    act: (view, algorithm, rng, budgetMs, knobs) => {
      if (algorithm === 'tuned' && knobs) return beat.tuned(knobs, budgetMs).act(view, rng);
      if (algorithm === 'random') return random.act(view, rng);
      if (algorithm === 'easy' || algorithm === 'medium') return beat.level(algorithm, budgetMs).act(view, rng);
      // Chart, which no new game has, plays as Easy; a lab engine as Hard.
      return beat.level(algorithm === 'chart' ? 'easy' : 'hard', budgetMs).act(view, rng);
    },
    fallback: (view, rng) => beat.level('easy', null).act(view, rng),
    safe: (view) => ai.legal(view)[0]!,
  });
}
