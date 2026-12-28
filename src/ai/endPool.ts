// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The end search on several cores (docs/notebook.md, entry 90). The deals the
 * end search tries are independent, so they can be split between web workers,
 * each counting the deals in its share in which each card forces a won scoring
 * phase, and the counts added. The choice is the one `endOverride` makes from
 * the same counts; nothing about it depends on how the deals were split.
 *
 * `endShare` is the work one worker does (endWorker.ts runs it); `EndPool`
 * hands the shares out. Kept free of the DOM so it can be tested in Node with
 * a pool that runs the shares in-process.
 */
import type { Card } from '../engine/cards';
import { legalPlaysFromView, type GameState, type PlayerId, type PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { COUNT, countChoice, type CountOptions } from './countSearch';
import { endWorlds, type EndgameOptions } from './endgame';
import { EndSearch } from './endSearch';
import { FastSolver } from './fastSolver';

export interface EndShare {
  me: PlayerId;
  worlds: GameState[];
  candidates: Card[];
  budget: number;
}

/** For each candidate, in how many of `worlds` it forces a won scoring phase: what `forcingCounts` counts, for a share of the deals. */
export function endShare({ me, worlds, candidates, budget }: EndShare): number[] {
  const counts = candidates.map(() => 0);
  if (!worlds.length) return counts;
  const solver = new FastSolver(worlds[0]!.trump, 400_000);
  const ends = new Map<string, boolean>();
  for (const w of worlds) {
    const search = new EndSearch(me, budget, 400_000, solver, ends);
    candidates.forEach((c, k) => {
      if (search.forces(w, c)) counts[k]!++;
    });
  }
  return counts;
}

/** Something that runs shares, in parallel or not. */
export interface ShareRunner {
  /** How many shares to split the deals into. */
  size: number;
  run(share: EndShare): Promise<number[]>;
}

/**
 * count+end3's building choice, with the end search's deals spread over `runner`: the count's card, overruled
 * in the last `end.depth` building tricks by the card that forces a win in strictly more deals. The same rng
 * calls in the same order as `countAgent(opt, end)`, so the same deals are tried.
 */
export async function countEndChoice(view: PlayerView, rng: Rng, runner: ShareRunner, end: EndgameOptions, opt: CountOptions = COUNT): Promise<Card> {
  const pick = countChoice(view, rng, opt);
  if (view.phase !== 'build' || view.stockCount / 2 > end.depth) return pick;
  const legal = legalPlaysFromView(view);
  if (legal.length === 1) return pick;
  const worlds = endWorlds(view, rng, end);
  // Deals dealt round-robin, so every share gets early and late ones alike.
  const shares = Array.from({ length: Math.min(runner.size, worlds.length) }, (_, j) => worlds.filter((_, k) => k % runner.size === j));
  const parts = await Promise.all(shares.map((w) => runner.run({ me: view.player, worlds: w, candidates: legal, budget: end.budget })));
  const counts = new Map<Card, number>(legal.map((c, k) => [c, parts.reduce((a, p) => a + p[k]!, 0)]));
  let best = pick;
  for (const c of legal) if (counts.get(c)! > counts.get(best)!) best = c;
  return best;
}

/** A runner that works in this thread: for tests, and for a device with one core. */
export const inline = (size = 1): ShareRunner => ({ size, run: async (share) => endShare(share) });

/** A pool of web workers running endWorker.ts. */
export class EndPool implements ShareRunner {
  private next = 0;
  private readonly pending = new Map<number, (counts: number[]) => void>();
  private readonly workers: Worker[];

  constructor(
    readonly size: number,
    make: () => Worker,
  ) {
    this.workers = Array.from({ length: size }, () => {
      const w = make();
      w.onmessage = (e: MessageEvent<{ id: number; counts: number[] }>) => {
        const done = this.pending.get(e.data.id);
        this.pending.delete(e.data.id);
        done?.(e.data.counts);
      };
      return w;
    });
  }

  run(share: EndShare): Promise<number[]> {
    const id = this.next++;
    const worker = this.workers[id % this.size]!;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      worker.postMessage({ id, share });
    });
  }

  terminate(): void {
    for (const w of this.workers) w.terminate();
  }
}
