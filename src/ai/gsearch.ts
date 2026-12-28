// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hard v6's search with German Whist's own network playing out the building (docs/notebook.md, entry 147): for each
 * candidate card, in each imagined deal (voids kept, as Hard v6 imagines them), the network plays the rest of the
 * building for both sides, each from its own view of that deal, and the scoring phase that follows is solved
 * exactly: the one place in German Whist where both sides really do know every card. A deal counts 1 if it is won,
 * 0 if lost. The moves Hard v6 judges by SolveNow (the scoring phase solved as if building stopped now, both hands
 * face up) are judged here by finishing the building as players would.
 *
 * Hard v2 was this shape with Medium's rules playing out the building (notebook 61); Hard v4 and v6 beat it by
 * judging sooner. This is the Hearts lesson (entries 142–146) brought back: the playouts were the ceiling.
 */
import type { Card } from '../engine/cards';
import { legalPlays, legalPlaysFromView, playCard, viewFor, type GameState, type PlayerId, type PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { solverChoice } from './agents';
import { ENDGAME_RACE, endOverride, type EndgameOptions } from './endgame';
import { SOLVE_NOW_BUDGET, solveNowChance, solveNowTricks, solveNowWins } from './eval/solveNow';
import { FastSolver } from './fastSolver';
import { gBest, type GNet } from './gnet';
import { heuristicChoice } from './heuristic';
import { distinctCards, imagine, voidCaps } from './sampling';
import type { Agent } from './types';

export interface GSearchOptions {
  /** Deals imagined per decision. */
  worlds: number;
  /** On a slow device: stop after this long once 8 deals are judged. */
  timeLimitMs?: number;
  /**
   * Building tricks the network plays out after the candidate's own before SolveNow2 judges the deal (its chance of
   * winning by the fit for that trick, as Hard v6 judges): a short playout. Unset, the whole building is played out
   * and the scoring phase solved.
   */
  depth?: number;
  /**
   * The opponent's reply to the candidate: the network's (the default), or `worst`, Hard v6's, the card worst for
   * us seen face up, after which the network plays on (notebook 149: the face-up reply is what protects Hard v6).
   */
  reply?: 'network' | 'worst';
}

const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());
const MIN_DEALS = 8;

/**
 * `me`'s chance of winning from `s`: the network building for both sides, then the scoring phase solved; or, with
 * `depth`, after that many more completed tricks, SolveNow2's chance (Hard v6's judgement) on the deal as it stands.
 */
function playout(net: GNet, s: GameState, me: PlayerId, solver: FastSolver, depth?: number): number {
  let t = s;
  const stop = depth === undefined ? Infinity : t.tricks.length + depth + (t.trick.length === 0 ? 0 : 1);
  while (t.phase === 'build' && (t.tricks.length < stop || t.trick.length !== 0)) t = playCard(t, gBest(net, viewFor(t, t.turn)));
  if (t.trick.length !== 0) return 0.5;
  if (t.phase === 'build') {
    const k = solveNowTricks(t, me, solver);
    return k === null ? 0.5 : solveNowChance(k, t.tricks.length + 1);
  }
  if (t.phase !== 'score') return 0.5;
  const won = solveNowWins(t, me, solver);
  return won === null ? 0.5 : won ? 1 : 0;
}

/** Each candidate's chance of winning over the imagined deals (the teacher's values, when this search teaches). */
export function rateByPlayout(view: PlayerView, rng: Rng, net: GNet, opt: GSearchOptions, candidates: readonly Card[]): Map<Card, number> {
  const me = view.player;
  const caps = voidCaps(view);
  const worlds: GameState[] = [];
  for (let w = 0; w < opt.worlds; w++) {
    const world = imagine(view, rng, caps);
    if (world) worlds.push(world);
  }
  const total = new Map<Card, number>(candidates.map((c) => [c, 0]));
  if (worlds.length === 0) return new Map();
  const solver = new FastSolver(view.trump, SOLVE_NOW_BUDGET);
  const deadline = opt.timeLimitMs === undefined ? Infinity : now() + opt.timeLimitMs;
  let judged = 0;
  for (const w of worlds) {
    if (judged >= MIN_DEALS && now() > deadline) break;
    judged++;
    for (const c of candidates) {
      const s1 = playCard(w, c);
      let v: number;
      if (opt.reply === 'worst' && s1.trick.length !== 0) {
        v = Infinity;
        for (const r of legalPlays(s1, s1.turn)) v = Math.min(v, playout(net, playCard(s1, r), me, solver, opt.depth));
      } else v = playout(net, s1, me, solver, opt.depth);
      total.set(c, total.get(c)! + v);
    }
  }
  for (const c of candidates) total.set(c, total.get(c)! / judged);
  return total;
}

/** The search's building card: the best chance, Medium's choice where it ties for best. */
export function gsearchChoice(view: PlayerView, rng: Rng, net: GNet, opt: GSearchOptions): Card {
  const legal = legalPlaysFromView(view);
  const rules = heuristicChoice(view);
  if (legal.length === 1 || view.phase !== 'build') return rules;
  const candidates = distinctCards(view, legal, rules);
  if (candidates.length === 1) return candidates[0]!;
  const rated = rateByPlayout(view, rng, net, opt, candidates);
  if (rated.size === 0) return rules;
  const best = Math.max(...rated.values());
  const tied = candidates.filter((c) => rated.get(c)! >= best - 1e-12);
  return tied.includes(rules) ? rules : tied[0]!;
}

/** Building by the search (then, near the end, Hard v6's end search, as Hard v6 does); scoring by the exact solver. */
export function gsearchAgent(name: string, net: () => GNet, opt: GSearchOptions, scoring: (view: PlayerView) => Card, end?: EndgameOptions): Agent {
  return {
    name,
    chooseCard(view, rng) {
      if (view.phase !== 'build') return scoring(view);
      const pick = gsearchChoice(view, rng, net(), opt);
      return end ? endOverride(view, rng, pick, end) : pick;
    },
  };
}

/**
 * gsearch@2XL+d1 as the app would play it (notebook 153): 32 imagined deals, the network replying and playing one
 * more building trick before SolveNow2 judges, Hard v6's end search for moves 12 and 13, the scoring phase solved.
 * Given `limitMs`, both searches stop on that clock (at least 8 deals judged). Without it, the league's agent.
 */
export function netSearchAgent(net: () => GNet, limitMs?: number): Agent {
  const clock = limitMs === undefined ? {} : { timeLimitMs: limitMs };
  const scoring = (v: PlayerView) => solverChoice(v) ?? heuristicChoice(v);
  return gsearchAgent('hard7', net, { worlds: 32, depth: 1, ...clock }, scoring, { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 2, ...clock });
}
