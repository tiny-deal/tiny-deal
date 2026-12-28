// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Picks Oh Sh*t's action off the main thread. Every level is the shared engine at its preset (src/ai/ohSht/knobs.ts),
 * thinking within the beat it is asked in (src/ai/onBeat.ts; docs/backlog.md, phase A). Oh Sh*t has no lab engines:
 * any lab key plays as Hard.
 */
import { ohShtAgentFor, ohShtLevel } from '../../ai/ohSht/agent';
import { hardOnBeat, levelOnBeat, tunedOnBeat } from '../../ai/onBeat';
import { legalBidsFromView, legalCardsFromView, type Action, type OhShtView } from '../../engine/ohSht';
import { isLabKey, type Algorithm } from '../../rooms/protocol';
import { runGameWorker, type WorkerRequest, type WorkerResponse } from '../workerFactory';

export type OhShtRequest = WorkerRequest<OhShtView, Algorithm>;
export type OhShtResponse = WorkerResponse<Action>;

const easy = ohShtLevel('easy');

runGameWorker<OhShtView, Algorithm, Action>({
  label: 'oh-sht',
  act: async (view, algorithm, rng, budgetMs, knobs) => {
    if (algorithm === 'tuned' && knobs) return tunedOnBeat.ohSht(knobs, budgetMs).act(view, rng);
    if (algorithm === 'hard' || isLabKey(algorithm)) return hardOnBeat.ohSht(budgetMs).act(view, rng);
    if (algorithm === 'easy' || algorithm === 'medium') return levelOnBeat.ohSht(algorithm, budgetMs).act(view, rng);
    return ohShtAgentFor(algorithm).act(view, rng);
  },
  fallback: (view, rng) => easy.act(view, rng),
  safe: (view) => {
    if (view.phase === 'bid') return { type: 'bid', bid: legalBidsFromView(view)[0]! };
    if (view.phase === 'play') return { type: 'play', card: legalCardsFromView(view)[0]! };
    return { type: 'next' };
  },
});
