// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Picks Euchre's action off the main thread. A level plays as itself. Hard is the shared engine at Euchre's Hard
 * preset, thinking within the beat it is asked in (src/ai/onBeat.ts; docs/backlog.md, phase A). The network Hard the
 * app played until then (euchre-lab's network, the league's hard@2; docs/notebook.md, entry 136) is a lab engine now.
 */
import { easyAgent, euchreAgentFor } from '../../ai/euchre/agent';
import { euchreHardTwo } from '../../ai/euchre/elAgent';
import { elNetInBrowser, winTable } from '../../ai/euchre/elnetBrowser';
import { hardOnBeat, levelOnBeat, tunedOnBeat } from '../../ai/onBeat';
import { legalCardsFromView, type Action, type EuchreView } from '../../engine/euchre';
import { isEuchreLabKey, isLabKey, type Algorithm } from '../../rooms/protocol';
import { runGameWorker, type WorkerRequest, type WorkerResponse } from '../workerFactory';

export type EuchreRequest = WorkerRequest<EuchreView, Algorithm>;
export type EuchreResponse = WorkerResponse<Action>;

// The network is fetched on its first decision. A decision that would wait for it more than 2.5 s plays as the
// engine Hard instead, and a later one tries again.
const NET_WAIT_MS = 2500;

runGameWorker<EuchreView, Algorithm, Action>({
  label: 'euchre',
  act: async (view, algorithm, rng, budgetMs, knobs) => {
    if (algorithm === 'tuned' && knobs) return tunedOnBeat.euchre(knobs, budgetMs).act(view, rng);
    if (isEuchreLabKey(algorithm)) {
      const net = await elNetInBrowser(NET_WAIT_MS);
      if (net) return euchreHardTwo(() => net, () => winTable).act(view, rng);
    }
    // Another game's lab key never reaches here; if one did, it would play as Hard.
    if (algorithm === 'easy' || algorithm === 'medium') return levelOnBeat.euchre(algorithm, budgetMs).act(view, rng);
    if (algorithm === 'hard' || isLabKey(algorithm)) return hardOnBeat.euchre(budgetMs).act(view, rng);
    return euchreAgentFor(algorithm).act(view, rng);
  },
  fallback: (view, rng) => easyAgent.act(view, rng),
  safe: (view) => {
    if (view.phase === 'play') return { type: 'play', card: legalCardsFromView(view)[0]! };
    if (view.phase === 'discard') return { type: 'discard', card: view.hand[0]! };
    return { type: 'pass' };
  },
});
