// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * PIMC by the card count (docs/notebook.md, entries 67–72; the owner's
 * candidate for Hard v4): Hard v2's guessing, but each candidate card is
 * judged by finishing *this trick* in each imagined deal, the opponent
 * replying with the card worst for us (they know their own hand), then
 * scoring both hands with the card count (eval/model.ts). No playout, and
 * nothing that plays like Medium.
 *
 * With `depth` above one (Entry 82), the imagined deal is played on for
 * that many tricks in all, both sides choosing by the count's own one-trick
 * rule (seeing the whole imagined deal), before the count scores it; a
 * deal whose building ends on the way is judged by the exact solver, as in
 * Hard v2. Depth Infinity is Hard v2 with the count in Medium's place.
 */
import { report, trace, tracing } from './probe';
import type { Card } from '../engine/cards';
import { legalPlays, legalPlaysFromView, other, playCard, viewFor, type GameState, type PlayerId, type PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { blindChance, blindOf } from './eval/blind';
import { COUNT_WEIGHTS, countChance, type Weights } from './eval/model';
import { SOLVE_NOW_BUDGET, solveNowChance, solveNowTricks } from './eval/solveNow';
import { FastSolver } from './fastSolver';
import { heuristicChoice } from './heuristic';
import { distinctCards, imagine, SETTLED, voidCaps, winsScoring } from './sampling';

export interface CountOptions {
  /** Deals imagined per decision. */
  worlds: number;
  /** The card count's weights (eval/model.ts). */
  weights?: Weights;
  /** Tricks played in each imagined deal before the count scores it: 1 (the default) finishes this trick only. */
  depth?: number;
  /**
   * Price each finished trick by BlindCount (eval/blind.ts) from this player's own view of the imagined deal, not
   * by the count with both hands seen (notebook 105): PIMC(n, BlindCount). Depth 1 only.
   */
  blind?: boolean;
  /**
   * Judge each finished trick by SolveNow (eval/solveNow.ts; notebook 115): the scoring tricks I would take, out of
   * 13, if building ended there, solved exactly on the imagined deal. PIMC(n, SolveNow); depth 1 only.
   */
  solveNow?: boolean;
  /**
   * With `solveNow`: SolveNow's tricks made a chance of winning by the fit for the trick about to begin
   * (solveNowChance; notebook 122), so the deals are averaged as chances, not as tricks: PIMC(n, SolveNow2).
   */
  solveNowChance?: boolean;
  /**
   * On a slow device (the app; the league never sets it, notebook 129): stop after this long once `MIN_DEALS`
   * deals are judged, every card judged on the same deals. The deals are imagined all the same, so the random
   * stream is spent as without the limit.
   */
  timeLimitMs?: number;
}

/** The fewest deals a time-limited search chooses from. */
const MIN_DEALS = 8;
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

export const COUNT: CountOptions = { worlds: 32 };

/** My chance by the card count once a trick is complete (the stock still to share is live, not anyone's). */
function after(s: GameState, me: PlayerId, weights: Weights): number {
  return countChance({ hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: s.leader, others: s.stock }, me, weights);
}

/** My chance by BlindCount once a trick is complete: priced from what I would know there, the opponent's hidden cards by expectation. */
function blindAfter(s: GameState, me: PlayerId, weights: Weights): number {
  return blindChance(blindOf(viewFor(s, me)), weights);
}

/** The card the count's one-trick rule picks for whoever is to play in a fully known deal: as `rateByCount` judges, for one deal. */
export function greedyCard(s: GameState, weights: Weights): Card {
  const p = s.turn;
  let best: Card | null = null;
  let bestV = -Infinity;
  for (const c of new Set(legalPlays(s, p))) {
    const s1 = playCard(s, c);
    let v: number;
    if (s1.trick.length === 0) v = after(s1, p, weights);
    else {
      v = Infinity;
      for (const r of legalPlays(s1, other(p))) v = Math.min(v, after(playCard(s1, r), p, weights));
    }
    if (v > bestV) [best, bestV] = [c, v];
  }
  return best!;
}

/** My chance from `s`, a trick just finished: `more` tricks played on by the count's rule, then the count, or the solver once building is over. */
function rollout(s: GameState, me: PlayerId, more: number, weights: Weights): number {
  let t = s;
  for (let k = 0; t.phase === 'build' && k < 2 * more; k++) t = playCard(t, greedyCard(t, weights));
  if (t.phase === 'build') return after(t, me, weights);
  const win = winsScoring(t, me, SETTLED.budget);
  return win === null ? after(t, me, weights) : win ? 1 : 0;
}

/** Each candidate's mean chance over the imagined deals, the opponent answering each lead as badly for us as they can. */
export function rateByCount(view: PlayerView, rng: Rng, opt: CountOptions, candidates: readonly Card[]): Map<Card, number> {
  const me = view.player;
  const weights = opt.weights ?? COUNT_WEIGHTS;
  const more = (opt.depth ?? 1) - 1;
  // SolveNow: one solver for the decision (its table holds for any question with this trump), and each finished
  // trick's hands asked once.
  let solver: FastSolver | null = null;
  const known = new Map<string, number>();
  const nowAfter = (s: GameState, p: PlayerId): number => {
    const key = `${s.hands[0].join('')}|${s.hands[1].join('')}|${s.leader}`;
    let v = known.get(key);
    if (v === undefined) {
      solver ??= new FastSolver(s.trump, SOLVE_NOW_BUDGET);
      const t = solveNowTricks(s, p, solver);
      v = t === null ? after(s, p, weights) : opt.solveNowChance ? solveNowChance(t, s.phase === 'build' ? s.tricks.length + 1 : 14) : t / 13;
      known.set(key, v);
    }
    return v;
  };
  const judge = opt.solveNow ? nowAfter : opt.blind ? blindAfter : after;
  const caps = voidCaps(view);
  const worlds: GameState[] = [];
  for (let w = 0; w < opt.worlds; w++) {
    const world = imagine(view, rng, caps);
    if (world) worlds.push(world);
  }
  const total = new Map<Card, number>(candidates.map((c) => [c, 0]));
  if (worlds.length === 0) return new Map();
  // For a game book (probe.ts): each deal's value of each card, and the reply that made it.
  const cells: number[][] | null = tracing() ? [] : null;
  const replies: (Card | null)[][] | null = tracing() ? [] : null;
  const deadline = opt.timeLimitMs === undefined ? Infinity : now() + opt.timeLimitMs;
  let judged = 0;
  for (const w of worlds) {
    if (judged >= MIN_DEALS && now() > deadline) break;
    judged++;
    cells?.push([]);
    replies?.push([]);
    for (const c of candidates) {
      const s1 = playCard(w, c);
      let v: number;
      let reply: Card | null = null;
      if (more <= 0) {
        if (s1.trick.length === 0) v = judge(s1, me, weights);
        else {
          v = Infinity;
          for (const r of legalPlays(s1, other(me))) {
            const x = judge(playCard(s1, r), me, weights);
            if (x < v) {
              v = x;
              reply = r;
            }
          }
        }
      } else {
        // Deeper: the opponent replies by the same rule, then the deal is played on.
        const s2 = s1.trick.length === 0 ? s1 : playCard(s1, greedyCard(s1, weights));
        v = rollout(s2, me, more, weights);
      }
      total.set(c, total.get(c)! + v / worlds.length);
      cells?.at(-1)!.push(v);
      replies?.at(-1)!.push(reply);
    }
  }
  // Cut short by the clock: each card's mean over the deals judged (the sum was divided by every deal's count).
  if (judged < worlds.length) for (const c of candidates) total.set(c, (total.get(c)! * worlds.length) / judged);
  trace('pimc', () => ({ judge: opt.solveNow ? 'solvenow' : opt.blind ? 'blindcount' : 'count', candidates, worlds: worlds.map((w) => ({ theirs: w.hands[other(me)], stock: w.stock })), cells, replies }));
  return total;
}

/** The building card the count likes best; Medium's choice where it ties for best. */
export function countChoice(view: PlayerView, rng: Rng, opt: CountOptions = COUNT): Card {
  const legal = legalPlaysFromView(view);
  const rules = heuristicChoice(view);
  if (legal.length === 1 || view.phase !== 'build') return rules;
  const candidates = distinctCards(view, legal, rules);
  if (candidates.length === 1) return candidates[0]!;
  const rated = rateByCount(view, rng, opt, candidates);
  report('count', () => [...rated].map(([card, value]) => ({ card, value: Number(value.toFixed(4)) })));
  if (rated.size === 0) return rules;
  const best = Math.max(...rated.values());
  const tied = candidates.filter((c) => rated.get(c)! >= best - 1e-12);
  return tied.includes(rules) ? rules : tied[0]!;
}
