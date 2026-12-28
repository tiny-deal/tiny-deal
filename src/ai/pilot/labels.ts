// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The teacher's labels for one building position (docs/notebook.md, entry
 * 59): every legal card's win share under Hard v2's simulation, and in the
 * last three building tricks the end search's forcing counts. Hard v3's own
 * choice follows from the two, so the network can learn either.
 */
import { FULL_DECK, rankOf, suitOf, type Card } from '../../engine/cards';
import { legalPlaysFromView, type PlayerView } from '../../engine/germanWhist';
import type { Rng } from '../../engine/rng';
import { ENDGAME, endWorlds, forcingCounts } from '../endgame';
import { rateBuilding, SETTLED, type SamplingOptions } from '../sampling';

/** Hard v2's settled simulation, at twice the worlds and every card tried in all of them. */
export const LABEL_OPTIONS: SamplingOptions = { ...SETTLED, worlds: 64, prune: false, margin: false };
/** Hard v3 searches exactly from this many building tricks left. */
export const LABEL_DEPTH = 3;

export interface PositionLabels {
  /** Each legal card: deals won (a coin flip where the solver ran out) and deals tried. */
  shares: Partial<Record<Card, [number, number]>>;
  /** Each legal card: deals in which it forces a won scoring phase, and how many deals; late building only. */
  forcing?: { counts: Partial<Record<Card, number>>; worlds: number };
}

/**
 * The legal cards in runs: two cards of a suit with no card still out
 * between them (in a hand, the stock or on the table) lead to the same
 * futures, so a run is rated once, by its lowest card.
 */
export function runs(view: PlayerView, legal: readonly Card[]): Card[][] {
  const gone = new Set<Card>(view.played);
  for (const c of view.trick) gone.delete(c);
  const out: Card[][] = [];
  for (const suit of new Set(legal.map(suitOf))) {
    const still = FULL_DECK.filter((c) => suitOf(c) === suit && !gone.has(c)).sort((a, b) => rankOf(b) - rankOf(a));
    let run: Card[] = [];
    for (const c of still) {
      if (legal.includes(c)) run.push(c);
      else if (run.length > 0) {
        out.push(run);
        run = [];
      }
    }
    if (run.length > 0) out.push(run);
  }
  return out;
}

/** The labels for the seat to move in `view`, a building position with a choice to make. */
export function labelPosition(view: PlayerView, rng: Rng, opt: SamplingOptions = LABEL_OPTIONS): PositionLabels {
  const legal = legalPlaysFromView(view);
  const groups = runs(view, legal);
  const rated = rateBuilding(
    view,
    rng,
    opt,
    groups.map((g) => g[g.length - 1]!),
  );
  const shares: PositionLabels['shares'] = {};
  for (const g of groups) {
    const t = rated.get(g[g.length - 1]!);
    if (t) for (const c of g) shares[c] = [t.wins, t.tried];
  }
  if (view.stockCount / 2 > LABEL_DEPTH) return { shares };
  const worlds = endWorlds(view, rng, ENDGAME);
  const counts = forcingCounts(view, rng, ENDGAME, legal, worlds);
  return { shares, forcing: { counts: Object.fromEntries(counts), worlds: worlds.length } };
}
