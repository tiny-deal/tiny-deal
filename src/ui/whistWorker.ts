// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Picks German Whist's card off the main thread, so a slow solve never
 * freezes the table. The AI plays at its level, or as one of the lab's
 * engines when the table has them on (src/ai/lab.ts).
 */
import { agentFor, heuristicAgent } from '../ai/agents';
import { hardOnBeat, levelOnBeat, tunedOnBeat } from '../ai/onBeat';
import type { GNet } from '../ai/gnet';
import { gnetInBrowser } from '../ai/gnetBrowser';
import { netSearchAgent } from '../ai/gsearch';
import { labAgent } from '../ai/lab';
import type { Card } from '../engine/cards';
import { legalPlaysFromView, type PlayerView } from '../engine/germanWhist';
import { isLabKey, isWhistLabKey, type Algorithm } from '../rooms/protocol';
import { runGameWorker, type WorkerRequest, type WorkerResponse } from './workerFactory';

export type WhistRequest = WorkerRequest<PlayerView, Algorithm>;
export type WhistResponse = WorkerResponse<Card>;

// Hard is the shared engine at German Whist's Hard preset, thinking within the beat it is asked in (src/ai/onBeat.ts;
// docs/backlog.md, phase A). Hard v7, the network Hard the app played until then (notebook 147–158), is a lab engine
// now (gsearch@2XL+d1): fetched on its first decision (1.2 MB), played as the engine Hard while a fetch would take
// more than 2.5 s, each search on a 1.5 s clock.
const NET_WAIT_MS = 2500;
let hardSeven: { net: GNet; agent: ReturnType<typeof netSearchAgent> } | null = null;

runGameWorker<PlayerView, Algorithm, Card>({
  label: 'whist',
  act: async (view, algorithm, rng, budgetMs, knobs) => {
    if (algorithm === 'tuned' && knobs) return tunedOnBeat.germanWhist(knobs, budgetMs).chooseCard(view, rng);
    if (algorithm === 'gsearch@2XL+d1') {
      const net = await gnetInBrowser(NET_WAIT_MS);
      if (net) {
        if (hardSeven?.net !== net) hardSeven = { net, agent: netSearchAgent(() => net, 1500) };
        return hardSeven.agent.chooseCard(view, rng);
      }
    }
    if (isWhistLabKey(algorithm) && algorithm !== 'gsearch@2XL+d1') return labAgent(algorithm).chooseCard(view, rng);
    // Another game's lab key never reaches here; if one did, it would play as Hard.
    if (algorithm === 'easy' || algorithm === 'medium') return levelOnBeat.germanWhist(algorithm, budgetMs).chooseCard(view, rng);
    if (algorithm === 'hard' || isLabKey(algorithm)) return hardOnBeat.germanWhist(budgetMs).chooseCard(view, rng);
    return agentFor(algorithm).chooseCard(view, rng);
  },
  fallback: (view, rng) => heuristicAgent.chooseCard(view, rng),
  safe: (view) => legalPlaysFromView(view)[0]!,
});
