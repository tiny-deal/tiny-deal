// SPDX-License-Identifier: AGPL-3.0-or-later
import { easyOceans, oceansAgentFor, type OceansDifficulty } from '../../ai/oceans/agent';
import { hardOnBeat, levelOnBeat, tunedOnBeat } from '../../ai/onBeat';
import { isLabKey, type Algorithm } from '../../rooms/protocol';
import { legalFromView, type Action, type OceansView } from '../../engine/oceans';
import { runGameWorker, type WorkerRequest, type WorkerResponse } from '../workerFactory';

export type OceansRequest = WorkerRequest<OceansView, Algorithm>;
export type OceansResponse = WorkerResponse<Action>;

runGameWorker<OceansView, Algorithm, Action>({
  label: 'oceans-eleven',
  // Every level is the shared engine at Ocean's Eleven's preset for it, thinking within the beat it is asked in (src/ai/onBeat.ts).
  act: (view, difficulty, rng, budgetMs, knobs) =>
    (difficulty === 'tuned' && knobs
      ? tunedOnBeat.oceans(knobs, budgetMs)
      : difficulty === 'hard' || isLabKey(difficulty)
        ? hardOnBeat.oceans(budgetMs)
        : difficulty === 'easy' || difficulty === 'medium'
          ? levelOnBeat.oceans(difficulty, budgetMs)
          : oceansAgentFor(difficulty as OceansDifficulty)
    ).act(view, rng),
  fallback: (view, rng) => easyOceans.act(view, rng),
  safe: (view) => (view.phase === 'play' ? { type: legalFromView(view)[0] ?? 'deal' } as Action : { type: 'flip' }),
});
