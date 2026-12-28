// SPDX-License-Identifier: AGPL-3.0-or-later
import { easySchnapsen, schnapsenAgentFor, type SchnapsenDifficulty } from '../../ai/schnapsen/agent';
import { hardOnBeat, levelOnBeat, tunedOnBeat } from '../../ai/onBeat';
import { isLabKey, type Algorithm } from '../../rooms/protocol';
import { legalCardsFromView, type Action, type SchnapsenView } from '../../engine/schnapsen';
import { runGameWorker, type WorkerRequest, type WorkerResponse } from '../workerFactory';

export type SchnapsenRequest = WorkerRequest<SchnapsenView, Algorithm>;
export type SchnapsenResponse = WorkerResponse<Action>;

runGameWorker<SchnapsenView, Algorithm, Action>({
  label: 'schnapsen',
  // Every level is the shared engine at Schnapsen's preset for it, thinking within the beat it is asked in (src/ai/onBeat.ts).
  act: (view, difficulty, rng, budgetMs, knobs) =>
    (difficulty === 'tuned' && knobs
      ? tunedOnBeat.schnapsen(knobs, budgetMs)
      : difficulty === 'hard' || isLabKey(difficulty)
        ? hardOnBeat.schnapsen(budgetMs)
        : difficulty === 'easy' || difficulty === 'medium'
          ? levelOnBeat.schnapsen(difficulty, budgetMs)
          : schnapsenAgentFor(difficulty as SchnapsenDifficulty)
    ).act(view, rng),
  fallback: (view, rng) => easySchnapsen.act(view, rng),
  safe: (view) => (view.phase === 'play' ? { type: 'play', card: legalCardsFromView(view)[0]! } : { type: 'next' }),
});
