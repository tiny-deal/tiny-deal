// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The owner's Mecha (docs/notebook.md, entry 123): MOISMCTS whose first layer is seeded, before any pass, by a
 * cheap pricing of the root player's cards (ismcts.ts, `prior`). The owner's reasoning: a tree spends many of
 * its passes finding where to start (the obvious cards); given that cheaply, it can spend them on what a search
 * is for, the refutations, the defence and the opportunities, and where the pricing is already right it has
 * little to add.
 *
 * The pricings, each a chance of winning, the unit of the trees' rewards:
 * - BlindCount (Bare-BlindCount-1's own pricing, eval/blind.ts by way of rateBlind): no imagined deals, a
 *   fraction of a millisecond.
 * - Count2 (PIMC-Count2-1's: 32 imagined deals, each card's trick finished by the reply worst for it, the
 *   refitted count after it): about two milliseconds.
 * - SolveNow2 (PIMC-SolveNow2-1's: the same deals and replies, each finished trick solved as if building ended
 *   there, the tricks made a chance): about a hundred milliseconds.
 */
import type { Card } from '../engine/cards';
import type { PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { rateBlind } from './blindPlayer';
import { COUNT, rateByCount } from './countSearch';
import { COUNT2_WEIGHTS, COUNT_WEIGHTS } from './eval/model';

/** Bare-BlindCount-1's price of each card, as a chance (its values are log-odds). */
export function blindPrices(view: PlayerView, candidates: readonly Card[]): Map<Card, number> {
  const rated = rateBlind(view, candidates, COUNT_WEIGHTS);
  return new Map([...rated].map(([c, v]) => [c, 1 / (1 + Math.exp(-v))]));
}

/** PIMC-Count2-1's price of each card: its mean chance over 32 imagined deals. */
export function count2Prices(view: PlayerView, candidates: readonly Card[], rng: Rng): Map<Card, number> {
  return rateByCount(view, rng, { ...COUNT, weights: COUNT2_WEIGHTS }, candidates);
}

/** PIMC-SolveNow2-1's price of each card: its mean chance over 32 imagined deals, each solved as if building ended (notebook 128); on a clock if given. */
export function solveNow2Prices(view: PlayerView, candidates: readonly Card[], rng: Rng, timeLimitMs?: number): Map<Card, number> {
  return rateByCount(view, rng, { ...COUNT, solveNow: true, solveNowChance: true, ...(timeLimitMs === undefined ? {} : { timeLimitMs }) }, candidates);
}
