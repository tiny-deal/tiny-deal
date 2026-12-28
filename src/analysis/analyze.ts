// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Post-game analysis.
 *
 * In the scoring phase both hands are known, so every decision can be graded
 * exactly: for each legal card we ask the solver how many tricks the mover
 * could then force against perfect defence, and compare the played card with
 * the best. Marks follow the lichess convention:
 *
 *   blunder     the play turned a forced win into a forced loss
 *   mistake     dropped two or more forced tricks
 *   inaccuracy  dropped one forced trick
 *   best        nothing better existed
 *
 * The build phase is not graded here; it is an imperfect-information problem
 * that needs sampling (see docs/archive/ai-history.md, AI roadmap).
 */
import type { Card } from '../engine/cards';
import { Solver } from '../ai/solver';
import { explainMove, type Explanation } from './explain';
import { lineAfter, type Line } from './lines';
import {
  legalPlays,
  newGame,
  playCard,
  TRICKS_TO_WIN,
  type GameState,
  type PlayerId,
} from '../engine/germanWhist';

export type Mark = 'best' | 'inaccuracy' | 'mistake' | 'blunder';

export const MARK_GLYPH: Record<Mark, string> = { best: '', inaccuracy: '?!', mistake: '?', blunder: '??' };
export const MARK_LABEL: Record<Mark, string> = {
  best: 'Best',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

/** Final score [player 0, player 1] the deal reaches with best play by both. */
export type Final = [number, number];

export interface MoveAnalysis {
  /** Index into the game's move list. */
  moveIndex: number;
  /** Number of completed tricks when the card was played (0-based trick number). */
  trickIndex: number;
  player: PlayerId;
  played: Card;
  /** Where the deal ends, with best play by both, after the played card. */
  playedFinal: Final;
  /** Where it ends after the best card. */
  bestFinal: Final;
  /** Every card that is as good as the best (same final margin for the mover). */
  best: Card[];
  /** Final score after every legal card. */
  finals: Partial<Record<Card, Final>>;
  /** Tricks the mover can force from this trick on, for every legal card (the solver's raw number). */
  forced: Partial<Record<Card, number>>;
  mark: Mark;
  /** Why the play fell short, with both principal variations. Only for graded (non-best) moves. */
  explanation: Explanation | null;
}

export type MarkCounts = Record<Mark, number>;

export interface GameAnalysis {
  moves: MoveAnalysis[];
  summary: [MarkCounts, MarkCounts];
}

function emptyCounts(): MarkCounts {
  return { best: 0, inaccuracy: 0, mistake: 0, blunder: 0 };
}

/** The mover's margin at the end of the deal: positive means they win it. */
export function margin(final: Final, me: PlayerId): number {
  return final[me] - final[1 - me]!;
}

function classify(bestFinal: Final, playedFinal: Final, me: PlayerId): Mark {
  const drop = margin(bestFinal, me) - margin(playedFinal, me);
  if (drop <= 0) return 'best';
  const winningBefore = bestFinal[me] >= TRICKS_TO_WIN;
  const winningAfter = playedFinal[me] >= TRICKS_TO_WIN;
  if (winningBefore && !winningAfter) return 'blunder';
  return drop >= 2 ? 'mistake' : 'inaccuracy';
}

/**
 * Grade every scoring-phase decision of a finished (or in-progress) game.
 * Pure and deterministic; safe to run in a worker.
 */
export function analyzeGame(seed: number, firstLeader: PlayerId, moves: readonly Card[]): GameAnalysis {
  let state: GameState = newGame(seed, firstLeader);
  const solver = new Solver(state.trump, 20_000_000);
  const out: MoveAnalysis[] = [];
  const summary: [MarkCounts, MarkCounts] = [emptyCounts(), emptyCounts()];

  for (let i = 0; i < moves.length; i++) {
    const card = moves[i]!;
    if (state.phase === 'score') {
      const me = state.turn;
      const legal = legalPlays(state, me);
      const remaining = state.hands[me].length;
      const leading = state.trick.length === 0;
      const led = state.trick[0];
      const forced: Partial<Record<Card, number>> = {};
      const finals: Partial<Record<Card, Final>> = {};
      const lines = new Map<Card, Line>();
      let complete = true;
      for (const c of legal) {
        const v = leading
          ? solver.valueOfLead(state.hands, me, c, -1, remaining + 1)
          : solver.valueOfReply(state.hands, state.leader, led!, c, -1, remaining + 1);
        if (v === null) {
          complete = false;
          break;
        }
        forced[c] = v;
        const line = lineAfter(state, c, solver, v);
        lines.set(c, line);
        finals[c] = line.finalScore;
      }
      if (complete) {
        const bestMargin = Math.max(...legal.map((c) => margin(finals[c]!, me)));
        const best = legal.filter((c) => margin(finals[c]!, me) === bestMargin);
        const playedFinal = finals[card]!;
        const bestFinal = finals[best[0]!]!;
        const mark = classify(bestFinal, playedFinal, me);
        let explanation: Explanation | null = null;
        if (mark !== 'best') {
          explanation = explainMove(state, card, best, lines.get(card)!, lines.get(best[0]!)!);
        }
        out.push({
          moveIndex: i,
          trickIndex: state.tricks.length,
          player: me,
          played: card,
          playedFinal,
          bestFinal,
          best,
          finals,
          forced,
          mark,
          explanation,
        });
        summary[me][mark]++;
      }
    }
    state = playCard(state, card);
  }
  return { moves: out, summary };
}
