// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Picks Hearts' action off the main thread, within the beat it is asked in (src/ai/onBeat.ts). Every level is Hearts'
 * own engine (src/ai/hearts/engine.ts; docs/decisions/0016) at that level's knobs. Until the engine has arrived, on a
 * decision that would wait for it more than 2.5 s, or in a browser that cannot run it, the heuristic player before it
 * at the same level (src/ai/hearts/player.ts), also on the beat.
 */
import { easyHearts, heartsAgentFor, type HeartsAgent, type HeartsDifficulty } from '../../ai/hearts/agent';
import { heartsBrain } from '../../ai/hearts/brain';
import type { HeartsEngine } from '../../ai/hearts/engine';
import { heartsEngineInBrowser } from '../../ai/hearts/engineBrowser';
import { HEARTS, type HeartsKnobs } from '../../ai/hearts/knobs';
import { onBeat, type OnBeat } from '../../ai/engine/beat';
import { levelOnBeat } from '../../ai/onBeat';
import { isLabKey, type Algorithm } from '../../rooms/protocol';
import { legalCardsFromView, type Action, type HeartsView } from '../../engine/hearts';
import { runGameWorker, type WorkerRequest, type WorkerResponse } from '../workerFactory';

export type HeartsRequest = WorkerRequest<HeartsView, Algorithm>;
export type HeartsResponse = WorkerResponse<Action>;

const ENGINE_WAIT_MS = 2500;
let players: OnBeat<HeartsAgent> | null = null;
const playersOn = (engine: HeartsEngine) => (players ??= onBeat<HeartsKnobs, HeartsAgent>(HEARTS, (name, knobs) => heartsBrain(name, () => engine, knobs)));

runGameWorker<HeartsView, Algorithm, Action>({
  label: 'hearts',
  act: async (view, difficulty, rng, budgetMs, knobs) => {
    const level = difficulty === 'tuned' || isLabKey(difficulty) ? 'hard' : difficulty;
    if (level !== 'easy' && level !== 'medium' && level !== 'hard') return heartsAgentFor(level as HeartsDifficulty).act(view, rng);
    const engine = await heartsEngineInBrowser(ENGINE_WAIT_MS);
    if (!engine) return levelOnBeat.hearts(level, budgetMs).act(view, rng);
    const on = playersOn(engine);
    return (difficulty === 'tuned' && knobs ? on.tuned(knobs, budgetMs) : on.level(level, budgetMs)).act(view, rng);
  },
  fallback: (view, rng) => easyHearts.act(view, rng),
  safe: (view) => {
    if (view.phase === 'pass') return { type: 'pass', cards: view.hand.slice(0, 3) };
    if (view.phase === 'play') return { type: 'play', card: legalCardsFromView(view)[0]! };
    return { type: 'next' };
  },
});
