// SPDX-License-Identifier: AGPL-3.0-or-later
import { easyNinetyNine, hardTwoNinetyNine, ninetyNineAgentFor, type NinetyNineAgent } from '../../ai/ninetyNine/agent';
import type { NNet } from '../../ai/ninetyNine/nnet';
import { valueNetInBrowser } from '../../ai/ninetyNine/nnetBrowser';
import { hardThreeOptions, searchAgent } from '../../ai/ninetyNine/search';
import { legalCardsFromView, type Action, type NinetyNineView } from '../../engine/ninetyNine';
import { isLabKey, isNinetyNineLabKey, type Algorithm } from '../../rooms/protocol';
import { hardOnBeat, levelOnBeat, tunedOnBeat } from '../../ai/onBeat';
import { runGameWorker, type WorkerRequest, type WorkerResponse } from '../workerFactory';

export type NinetyNineRequest = WorkerRequest<NinetyNineView, Algorithm>;
export type NinetyNineResponse = WorkerResponse<Action>;

// A level plays as itself. Hard is the shared engine at Ninety-Nine's Hard preset (Hard v2's settings), thinking
// within the beat it is asked in (src/ai/onBeat.ts; docs/backlog.md, phase A). A lab engine plays as itself, named
// apart in the records: hard@2 (Hard v2) or hard@3 (Hard v3, the app's Hard from 2026-10-16 until phase A, with the
// value network; notebook 173–174). Any other lab key (German Whist's, which never reaches here) plays as Hard.
//
// Hard v3 fetches the network on its first decision (233 KB). A decision that would wait for it more than 2.5 s plays
// as Hard v2 instead, and a later one tries again.
const NET_WAIT_MS = 2500;
let hardThree: { net: NNet; agent: NinetyNineAgent } | null = null;

async function agentFor(algorithm: Algorithm, budgetMs: number | null): Promise<NinetyNineAgent> {
  if (algorithm === 'hard') return hardOnBeat.ninetyNine(budgetMs);
  if (algorithm === 'easy' || algorithm === 'medium') return levelOnBeat.ninetyNine(algorithm, budgetMs);
  if (algorithm === 'hard@3') {
    const net = await valueNetInBrowser(NET_WAIT_MS);
    if (!net) return hardTwoNinetyNine;
    if (hardThree?.net !== net) hardThree = { net, agent: searchAgent('hard@3', hardThreeOptions(() => net)) };
    return hardThree.agent;
  }
  if (isNinetyNineLabKey(algorithm)) return hardTwoNinetyNine;
  return isLabKey(algorithm) ? hardOnBeat.ninetyNine(budgetMs) : ninetyNineAgentFor(algorithm);
}

runGameWorker<NinetyNineView, Algorithm, Action>({
  label: 'ninety-nine',
  act: async (view, algorithm, rng, budgetMs, knobs) => (algorithm === 'tuned' && knobs ? tunedOnBeat.ninetyNine(knobs, budgetMs) : await agentFor(algorithm, budgetMs)).act(view, rng),
  fallback: (view, rng) => easyNinetyNine.act(view, rng),
  safe: (view) => {
    if (view.phase === 'bid') return { type: 'bid', cards: view.hand.slice(0, 3) };
    if (view.phase === 'declare') return { type: 'decline' };
    if (view.phase === 'play') return { type: 'play', card: legalCardsFromView(view)[0]! };
    return { type: 'next' };
  },
});
