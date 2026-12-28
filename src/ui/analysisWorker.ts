// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Runs the parked post-game analysis off the main thread. Each game's AI has
 * its own worker; this one only grades a finished German Whist deal.
 */
import { analyzeGame, type GameAnalysis } from '../analysis/analyze';
import type { Card } from '../engine/cards';
import type { PlayerId } from '../engine/germanWhist';

export interface AnalyzeRequest {
  type: 'analyze';
  id: number;
  seed: number;
  firstLeader: PlayerId;
  moves: Card[];
}

export interface AnalyzeResponse {
  type: 'analyze';
  id: number;
  analysis: GameAnalysis;
}

self.onmessage = (e: MessageEvent<AnalyzeRequest>) => {
  const req = e.data;
  self.postMessage({ type: 'analyze', id: req.id, analysis: analyzeGame(req.seed, req.firstLeader, req.moves) } satisfies AnalyzeResponse);
};
