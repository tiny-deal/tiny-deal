// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hard v2 with exact endings (docs/notebook.md, entries 42–47): once `depth`
 * or fewer building tricks remain, every candidate card is tried against
 * every deal it could be (or 32 of them, when there are too many), and in
 * each the exact end search (endSearch.ts) asks whether it forces a won
 * scoring phase. The card that forces in the most deals is played; Hard v2's
 * own choice stands when it forces as often as any, and when no card forces
 * anywhere (a position lost to perfect defence is not lost to every player).
 *
 * This is bridge's PIMC (Ginsberg's GIB): each deal searched as if it were
 * known. Its strategy fusion costs least here, where little is hidden.
 */
import type { Card } from '../engine/cards';
import { legalPlaysFromView, other, type GameState, type PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { EndSearch } from './endSearch';
import { trace, tracing } from './probe';
import { FastSolver } from './fastSolver';
import { everyWorld, imagine, samplingChoice, voidCaps, type SamplingOptions } from './sampling';

export interface EndgameOptions {
  /** Search exactly once this many building tricks remain, or fewer. */
  depth: number;
  /** Deals to try when there are too many to try them all. */
  worlds: number;
  /** Try every deal when there are at most this many (64 unless told). */
  exhaustive?: number;
  /** Building positions each deal's search may visit. */
  budget: number;
  /**
   * Stop searching a card once it can no longer be chosen: when even forcing in every deal still to come would
   * leave it short of the leader (notebook 89). The choice cannot change; each deal's search just asks fewer
   * questions. Off for the frozen Hard v3, whose budgets are spent on every question as they always were.
   */
  race?: boolean;
  /**
   * On a slow device (the app; the league never sets it): stop racing after this long, choosing from the deals
   * finished, every card judged on the same ones; a deal cut off by the clock is dropped whole. With fewer than
   * `MIN_DEALS` finished, the player's own card stands (notebook 93).
   */
  timeLimitMs?: number;
}

/** The fewest finished deals a time-limited end search will choose from. */
const MIN_DEALS = 4;

export const ENDGAME: Omit<EndgameOptions, 'depth'> = { worlds: 32, budget: 50_000 };
/** ENDGAME for live players: the same search, racing the cards (`race`). */
export const ENDGAME_RACE: Omit<EndgameOptions, 'depth'> = { ...ENDGAME, race: true };

/** The deals the end search tries from `view`: every one when there are `opt.exhaustive` (64) or fewer, else `opt.worlds` sampled. */
export function endWorlds(view: PlayerView, rng: Rng, opt: Omit<EndgameOptions, 'depth'>): GameState[] {
  const caps = voidCaps(view);
  let worlds = everyWorld(view, caps, opt.exhaustive ?? 64);
  if (worlds === null) {
    worlds = [];
    for (let k = 0; k < opt.worlds * 3 && worlds.length < opt.worlds; k++) {
      const w = imagine(view, rng, caps);
      if (w) worlds.push(w);
    }
  }
  return worlds;
}

/** The end search's deals and verdicts, for a game book (probe.ts). */
const endTrace = (view: PlayerView, candidates: readonly Card[], worlds: readonly GameState[], cells: (number | null)[][]) => ({
  candidates,
  worlds: worlds.map((w) => ({ theirs: w.hands[other(view.player)], stock: w.stock })),
  cells,
});

/** For each candidate, in how many of the deals it forces a won scoring phase. */
export function forcingCounts(
  view: PlayerView,
  rng: Rng,
  opt: Omit<EndgameOptions, 'depth'>,
  candidates: readonly Card[],
  worlds: readonly GameState[] = endWorlds(view, rng, opt),
): Map<Card, number> {
  const counts = new Map<Card, number>(candidates.map((c) => [c, 0]));
  // One solver for every deal of the decision, so the scoring phases they reach share its table.
  const solver = worlds.length ? new FastSolver(worlds[0]!.trump, 400_000) : undefined;
  const cells: (number | null)[][] | null = tracing() ? [] : null;
  for (const w of worlds) {
    const search = new EndSearch(view.player, opt.budget, 400_000, solver);
    cells?.push([]);
    for (const c of candidates) {
      const f = search.forces(w, c);
      if (f) counts.set(c, counts.get(c)! + 1);
      cells?.at(-1)!.push(f ? 1 : 0);
    }
  }
  if (cells) trace('forcing', () => endTrace(view, candidates, worlds, cells));
  return counts;
}

/**
 * `forcingCounts` for choosing only: deal by deal, a card is dropped once its count plus the deals still to come
 * is below the best count so far (the final best is at least that, so the dropped card cannot be the strictly
 * best, nor tie for it). Dropped cards keep the count they had, below the winner's.
 */
function raceCounts(view: PlayerView, rng: Rng, opt: Omit<EndgameOptions, 'depth'>, candidates: readonly Card[]): Map<Card, number> | null {
  const worlds = endWorlds(view, rng, opt);
  const counts = new Map<Card, number>(candidates.map((c) => [c, 0]));
  let alive = [...candidates];
  // For a game book: each deal's verdict on each card still racing (null once a card is out of the race).
  const cells: (number | null)[][] | null = tracing() ? [] : null;
  if (cells) trace('forcing', () => endTrace(view, candidates, worlds, cells));
  const limit = opt.timeLimitMs ?? Infinity;
  const deadline = performance.now() + limit;
  const solver = worlds.length ? new FastSolver(worlds[0]!.trump, 400_000, limit) : undefined;
  const ends = new Map<string, boolean>();
  for (let k = 0; k < worlds.length; k++) {
    const search = new EndSearch(view.player, opt.budget, 400_000, solver, ends, deadline);
    const forced = alive.filter((c) => search.forces(worlds[k]!, c));
    // A deal the clock cut into is dropped whole, so every card is judged on the same deals.
    if (performance.now() > deadline) return k >= MIN_DEALS ? counts : null;
    for (const c of forced) counts.set(c, counts.get(c)! + 1);
    cells?.push(candidates.map((c) => (alive.includes(c) ? (forced.includes(c) ? 1 : 0) : null)));
    const left = worlds.length - k - 1;
    const lead = Math.max(...alive.map((c) => counts.get(c)!));
    alive = alive.filter((c) => counts.get(c)! + left >= lead);
  }
  return counts;
}

/** Hard v2's choice while building, overruled at the end by the exact search where it finds better. */
export function endgameChoice(view: PlayerView, rng: Rng, hard: SamplingOptions, opt: EndgameOptions): Card {
  return endOverride(view, rng, samplingChoice(view, rng, hard), opt);
}

/**
 * Any player's building choice `pick`, overruled once `opt.depth` or fewer
 * building tricks remain by a card that forces a won scoring phase in
 * strictly more of the deals it could be.
 */
export function endOverride(view: PlayerView, rng: Rng, pick: Card, opt: EndgameOptions): Card {
  if (view.phase !== 'build' || view.stockCount / 2 > opt.depth) return pick;
  const legal = legalPlaysFromView(view);
  if (legal.length === 1) return pick;
  const counts = opt.race ? raceCounts(view, rng, opt, legal) : forcingCounts(view, rng, opt, legal);
  if (!counts) return pick;
  let best = pick;
  for (const c of legal) if (counts.get(c)! > counts.get(best)!) best = c;
  return best;
}
