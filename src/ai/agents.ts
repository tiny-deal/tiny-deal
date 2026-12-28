// SPDX-License-Identifier: AGPL-3.0-or-later
import { sortCards, type Card } from '../engine/cards';
import { legalPlaysFromView, other, TRICKS_TO_WIN, type PlayerView } from '../engine/germanWhist';
import { heuristicChoice, heuristicOrder } from './heuristic';
import { countChoice, COUNT, type CountOptions } from './countSearch';
import { ENDGAME, ENDGAME_RACE, endgameChoice, endOverride, type EndgameOptions } from './endgame';
import { HARD_TWO, samplingChoice, SETTLED, type SamplingOptions } from './sampling';
import { ISMCTS, ismctsChoice, type IsmctsOptions } from './ismcts';
import { Solver } from './solver';
import type { Agent, Assessment, Difficulty } from './types';
import { chartChoice } from './chartWhist';

/** Picks uniformly among legal cards. Useful as a baseline in the arena. */
export const randomAgent: Agent = {
  name: 'random',
  chooseCard(view, rng) {
    const legal = legalPlaysFromView(view);
    return legal[Math.floor(rng() * legal.length)]!;
  },
};

/** Pure heuristics, no search. */
export const heuristicAgent: Agent = {
  name: 'heuristic',
  chooseCard(view) {
    return heuristicChoice(view);
  },
};

/** Heuristics, but with probability `blunderRate` plays a random legal card instead. */
export function blunderingAgent(blunderRate: number): Agent {
  return {
    name: `heuristic(blunder=${blunderRate})`,
    chooseCard(view, rng) {
      if (rng() < blunderRate) return randomAgent.chooseCard(view, rng);
      return heuristicChoice(view);
    },
  };
}

/**
 * Exact play in the scoring phase. Reconstructs the opponent's hand from the
 * view (legitimately: every card is accounted for once the stock is empty),
 * then searches for a move that guarantees reaching 7 tricks. If none exists,
 * plays the move that maximises tricks against best defence.
 */
export function solverChoice(view: PlayerView, budget = 2_000_000, deadline = Infinity): Card | null {
  if (view.phase !== 'score' || view.turn !== view.player) return null;
  const legal = legalPlaysFromView(view);
  if (legal.length === 1) return legal[0]!;

  const me = view.player;
  const opp = other(me);
  const oppHand = sortCards([...view.opponentKnown, ...view.unseen]);
  const hands: [readonly Card[], readonly Card[]] = me === 0 ? [view.hand, oppHand] : [oppHand, view.hand];
  const needed = TRICKS_TO_WIN - view.score[me];
  const remaining = view.hand.length;

  const solver = new Solver(view.trump, budget, deadline);
  const ordered = heuristicOrder(view, legal);
  const leading = view.trick.length === 0;
  const led = view.trick[0];

  const valueOf = (card: Card, alpha: number, beta: number): number | null =>
    leading
      ? solver.valueOfLead(hands, me, card, alpha, beta)
      : solver.valueOfReply(hands, opp, led!, card, alpha, beta);

  // Pass 1: while the deal is undecided, a null-window search for any move that
  // provably reaches `needed` is cheap and plays the natural winning card.
  if (needed > 0 && needed <= remaining) {
    for (const card of ordered) {
      const v = valueOf(card, needed - 1, needed);
      if (v === null) return null;
      if (v >= needed) return card;
    }
  }

  // Pass 2: no forced win (or the deal is already decided): maximise tricks.
  let best: Card | null = null;
  let bestValue = -1;
  for (const card of ordered) {
    const v = valueOf(card, bestValue, remaining + 1);
    if (v === null) return best;
    if (v > bestValue) {
      bestValue = v;
      best = card;
    }
  }
  return best;
}

/**
 * Every card's exact worth in the scoring phase (the lab's units): the
 * scoring tricks this seat ends with if it plays that card and both sides
 * play perfectly after. Null for a card whose search ran out.
 */
export function solverValues(view: PlayerView, budget = 2_000_000): { card: Card; value: number | null }[] | null {
  if (view.phase !== 'score' || view.turn !== view.player) return null;
  const legal = legalPlaysFromView(view);
  const me = view.player;
  const opp = other(me);
  const oppHand = sortCards([...view.opponentKnown, ...view.unseen]);
  const hands: [readonly Card[], readonly Card[]] = me === 0 ? [view.hand, oppHand] : [oppHand, view.hand];
  const remaining = view.hand.length;
  const solver = new Solver(view.trump, budget);
  const led = view.trick[0];
  return legal.map((card) => {
    const v = led === undefined ? solver.valueOfLead(hands, me, card, -1, remaining + 1) : solver.valueOfReply(hands, opp, led, card, -1, remaining + 1);
    return { card, value: v === null ? null : view.score[me] + v };
  });
}

/** What a German Whist level would play, and (Hard, scoring) each card's exact worth. Medium plays by rule and weighs nothing. */
export function assessWhist(difficulty: Difficulty, view: PlayerView, rng: () => number): Assessment<Card> {
  const pick = agentFor(difficulty).chooseCard(view, rng);
  const values = difficulty === 'hard' ? solverValues(view) : null;
  return { pick, scores: values && values.length > 1 ? values.map((v) => ({ action: v.card, value: v.value })) : null };
}

/** Hard v1 (the league's frozen `hard@1`, and the app's Hard until 2026-10-07): Medium's building, the exact solver once the stock is gone. */
export const solverAgent: Agent = {
  name: 'heuristic+solver',
  chooseCard(view) {
    return solverChoice(view) ?? heuristicChoice(view);
  },
};

/** Hard v2 with exact endings: the last `end.depth` building tricks searched in every deal (endgame.ts). */
export function hardTwoEndAgent(opt: SamplingOptions, end: EndgameOptions): Agent {
  return {
    name: `hard2+end${end.depth}`,
    chooseCard(view, rng) {
      if (view.phase === 'build') return endgameChoice(view, rng, opt, end);
      return solverChoice(view) ?? heuristicChoice(view);
    },
  };
}

/**
 * Hard v3 (docs/notebook.md, entry 56): the settled Hard v2, searching the
 * last three building tricks exactly in every deal they could be. The
 * teacher for what comes next; ~5 s a decision late in building, too slow
 * for the app's own Hard.
 */
export function hardThreeAgent(): Agent {
  return { ...hardTwoEndAgent(SETTLED, { ...ENDGAME, depth: 3 }), name: 'hard3' };
}

/**
 * Hard v2 (docs/league.md): builds by simulation (sampling.ts), imagining
 * the deals its seat could be in and playing each card out; scores like
 * Hard v1. Settled, it is the app's Hard (docs/notebook.md, entry 61).
 */
/**
 * PIMC by the card count (countSearch.ts; the owner's candidate for Hard
 * v4): building by the count over imagined deals, then, with `end`, the
 * exact end search for the last tricks; the solver in the scoring phase.
 */
/**
 * One player for moves 1 to `from` − 1 (building tricks, counted from 1), another from move `from` on and in the
 * scoring phase: the hybrids of docs/notebook.md, entry 85.
 */
export function byMove(early: Agent, late: Agent, from: number): Agent {
  return {
    name: `${early.name}→${late.name}@${from}`,
    chooseCard(view, rng) {
      const move = view.tricks.length + 1;
      return (view.phase === 'build' && move < from ? early : late).chooseCard(view, rng);
    },
  };
}

/** ISMCTS on the card count while building (ismcts.ts), optionally with the exact end search; the solver after. */
export function ismctsAgent(opt: IsmctsOptions = ISMCTS, end?: EndgameOptions): Agent {
  return {
    name: `ismcts${end ? `+end${end.depth}` : ''}`,
    chooseCard(view, rng) {
      if (view.phase === 'build') {
        const pick = ismctsChoice(view, rng, opt);
        return end ? endOverride(view, rng, pick, end) : pick;
      }
      return solverChoice(view) ?? heuristicChoice(view);
    },
  };
}

export function countAgent(opt: CountOptions = COUNT, end?: EndgameOptions): Agent {
  return {
    name: `count${end ? `+end${end.depth}` : ''}`,
    chooseCard(view, rng) {
      if (view.phase === 'build') {
        const pick = countChoice(view, rng, opt);
        return end ? endOverride(view, rng, pick, end) : pick;
      }
      return solverChoice(view) ?? heuristicChoice(view);
    },
  };
}

export function hardTwoAgent(opt: SamplingOptions = HARD_TWO): Agent {
  return {
    name: `hard2(worlds=${opt.worlds})`,
    chooseCard(view, rng) {
      if (view.phase === 'build') return samplingChoice(view, rng, opt);
      return solverChoice(view) ?? heuristicChoice(view);
    },
  };
}

/**
 * Chart's German Whist (src/ai/chart.ts): while building, a trick is worth
 * winning only for a court card or a trump on offer; while scoring, every
 * trick is.
 */
export const chartAgent: Agent = { name: 'chart', chooseCard: (view) => chartChoice(view) };

/**
 * Hard v4, the league's frozen `hard@4` (docs/notebook.md, entries 92–94):
 * PIMC(32, Count) for the first eleven moves, then PIMC(16, Solve), the exact
 * end search over at most 16 deals, for moves 12 and 13.
 */
export function hardFourAgent(end: Partial<EndgameOptions> = {}): Agent {
  return { ...countAgent(COUNT, { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 2, ...end }), name: 'hard4' };
}

/**
 * Hard v6, the lightweight champion (docs/notebook.md, entries 129–131): PIMC(32, SolveNow2), each imagined deal's
 * scoring phase solved as if building ended after the trick, the tricks made a chance and averaged, then Hard v4's
 * end search for moves 12 and 13. The league's frozen `solvenow@2/hard4`; given `limitMs`, both searches stop on
 * that clock (at least 8 deals judged, at least 4 deals searched).
 */
export function hardSixAgent(limitMs?: number): Agent {
  const clock = limitMs === undefined ? {} : { timeLimitMs: limitMs };
  return { ...countAgent({ ...COUNT, solveNow: true, solveNowChance: true, ...clock }, { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 2, ...clock }), name: 'hard6' };
}

/**
 * The app's Hard: Hard v6, each search given 1.5 s to think. A laptop rarely reaches the limit, so it plays as
 * the league's `solvenow@2/hard4`; on a phone at 4× throttle it averages 339 ms a decision and never passed 2.8 s,
 * under the worker's 4 s watchdog (notebook 129). Hard v4 was the app's Hard before it (entry 94), Hard v2
 * before that (entry 61).
 */
const HARD: Agent = hardSixAgent(1500);

export function agentFor(difficulty: Difficulty): Agent {
  switch (difficulty) {
    case 'easy':
      return blunderingAgent(0.3);
    case 'medium':
      return heuristicAgent;
    case 'hard':
      return HARD;
    case 'random':
      return randomAgent;
    case 'chart':
      return chartAgent;
  }
}

/** Every agent the arena can pit against each other. */
export const ARENA_AGENTS: Record<string, Agent> = {
  random: randomAgent,
  easy: agentFor('easy'),
  medium: agentFor('medium'),
  hard: agentFor('hard'),
  chart: chartAgent,
};
