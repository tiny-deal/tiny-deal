// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * SolveNow (docs/notebook.md, entry 115; the owner's idea, 2026-10-12): judge a
 * building position by solving the scoring phase as if building ended now.
 * Both hands hold 13 cards at the start of every building trick, so this is
 * a full 13-trick scoring solve of the hands as they stand, by the exact
 * solver, the stock and every exchange still to come assumed away. On an
 * imagined deal it is what bridge PIMC does (solve the deal as if its cards
 * were known), with German Whist's stock left out.
 *
 * A position, not a decision: the trick must be complete (no card led), as at
 * the start of a trick or the end of building. At the end of building it is
 * the truth, Solve itself.
 */
import { TRICKS_TO_WIN, type GameState, type PlayerId } from '../../engine/germanWhist';
import { FastSolver } from '../fastSolver';

/** The solver's node budget per solve: as the engines' scoring phase (SETTLED's). */
export const SOLVE_NOW_BUDGET = 400_000;

const check = (s: GameState) => {
  if (s.trick.length !== 0) throw new Error('SolveNow judges a complete trick: no card led');
};

/** Whether `me` would win the scoring phase if it began at `s`; null if the solver ran out of budget. One solver a trump can serve many questions. */
export function solveNowWins(s: GameState, me: PlayerId, solver: FastSolver = new FastSolver(s.trump, SOLVE_NOW_BUDGET)): boolean | null {
  check(s);
  const leaderMakes = solver.canForce(s.hands, s.leader, TRICKS_TO_WIN);
  if (leaderMakes === null) return null;
  return s.leader === me ? leaderMakes : !leaderMakes;
}

/** The scoring tricks `me` would take, under perfect play by both, if the scoring phase began at `s`; null over budget. */
export function solveNowTricks(s: GameState, me: PlayerId, solver: FastSolver = new FastSolver(s.trump, SOLVE_NOW_BUDGET)): number | null {
  check(s);
  const n = s.hands[s.leader].length;
  const t = solver.solve(s.hands, s.leader);
  if (t === null) return null;
  return s.leader === me ? t : n - t;
}

/**
 * SolveNow's scoring tricks as a chance (notebook 122): for building trick k (1 to 13, the trick about to begin),
 * the [intercept, slope] of a logistic fit of winning on SolveNow's tricks with the true hands, on the search ×
 * evaluation tournament's positions (scripts/lab/solvenow-chance.mts). One trick more near seven is worth about
 * 0.14 of a chance at the deal and 0.46 at the last trick, where tricks out of 13 are always worth 0.077.
 */
export const SOLVE_NOW_CHANCE: readonly (readonly [number, number])[] = [
  [-3.7625, 0.5788], [-3.6239, 0.5575], [-4.1163, 0.6333], [-4.4922, 0.6911], [-4.8071, 0.7395], [-5.1782, 0.7967], [-5.466, 0.8409],
  [-6.0207, 0.9263], [-6.7073, 1.0319], [-7.4225, 1.1419], [-8.2889, 1.2752], [-10.2512, 1.5771], [-12.8551, 1.9777],
];

/** SolveNow's `tricks` at a position starting building trick `k` (14: building is over) as a chance of winning. */
export function solveNowChance(tricks: number, k: number): number {
  if (k > 13) return tricks >= TRICKS_TO_WIN ? 1 : 0;
  const [a, b] = SOLVE_NOW_CHANCE[Math.max(1, k) - 1]!;
  return 1 / (1 + Math.exp(-(a + b * tricks)));
}
