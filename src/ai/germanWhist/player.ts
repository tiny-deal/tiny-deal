// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's player on the shared engine (docs/backlog.md, phase A; docs/plans/19-one-engine.md): each decision
 * put to the engine (engine/pimc.ts) as a problem, driven only by the knobs (knobs.ts).
 *
 * - **A building card**: every distinct legal card judged on the same imagined deals. In each, the trick is
 *   finished against the reply worst for us, then the deal is judged by the knob's method. Ties go to Medium's card.
 * - **The exact end**: for the last building tricks, every legal card raced over every deal the cards could be,
 *   counting the deals in which it forces a won scoring phase. A card that forces in strictly more deals than the
 *   one chosen above is played instead.
 * - **The scoring phase**: the exact solver, as in every Hard since v1.
 *
 * At the Hard preset, without its clock, it is Hard v6 (agents.ts, hardSixAgent), and spends the random stream as
 * Hard v6 does: the league holds the two to one fingerprint.
 */
import type { Card } from '../../engine/cards';
import { legalPlays, legalPlaysFromView, other, playCard, type GameState, type PlayerId, type PlayerView } from '../../engine/germanWhist';
import type { Rng } from '../../engine/rng';
import { solverChoice } from '../agents';
import { choose, evaluate, now, type Problem } from '../engine/pimc';
import { endWorlds } from '../endgame';
import { EndSearch } from '../endSearch';
import { COUNT_WEIGHTS, countChance } from '../eval/model';
import { SOLVE_NOW_BUDGET, solveNowChance, solveNowTricks } from '../eval/solveNow';
import { FastSolver } from '../fastSolver';
import { heuristicChoice } from '../heuristic';
import { distinctCards, imagine, voidCaps } from '../sampling';
import type { Agent } from '../types';
import type { GermanWhistKnobs } from './knobs';

/** The fewest deals a clocked building search chooses from, and a clocked end search. */
const MIN_DEALS = 4;
const MIN_END_DEALS = 4;

/** My chance by the card count once a trick is complete (the stock still to share is live, not anyone's). */
const byCount = (s: GameState, me: PlayerId): number => countChance({ hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: s.leader, others: s.stock }, me, COUNT_WEIGHTS);

/** How a finished trick is judged, by the knob: one solver and one table of answers for the whole decision. */
function judgeOf(k: GermanWhistKnobs): (s: GameState, me: PlayerId) => number {
  if (k.judge === 'count') return byCount;
  let solver: FastSolver | null = null;
  const known = new Map<string, number>();
  return (s, me) => {
    const key = `${s.hands[0].join('')}|${s.hands[1].join('')}|${s.leader}`;
    let v = known.get(key);
    if (v === undefined) {
      solver ??= new FastSolver(s.trump, SOLVE_NOW_BUDGET);
      const t = solveNowTricks(s, me, solver);
      v = t === null ? byCount(s, me) : k.judge === 'solvenow2' ? solveNowChance(t, s.phase === 'build' ? s.tricks.length + 1 : 14) : t / 13;
      known.set(key, v);
    }
    return v;
  };
}

/**
 * The view as a player who forgets sees it: the face-up cards the opponent took are back among the unseen, anywhere
 * (the deals are then imagined without them, and without the suits the opponent showed out of).
 */
function forgetful(view: PlayerView): PlayerView {
  if (view.opponentKnown.length === 0) return view;
  return { ...view, opponentKnown: [], unseen: [...view.unseen, ...view.opponentKnown] };
}

/** The building card: the distinct legal cards over the imagined deals. */
function buildCard(view: PlayerView, rng: Rng, k: GermanWhistKnobs, deadline: number | null): Card {
  const legal = legalPlaysFromView(view);
  const rules = heuristicChoice(view);
  if (legal.length === 1 || view.phase !== 'build') return rules;
  const candidates = distinctCards(view, legal, rules);
  if (candidates.length === 1) return candidates[0]!;
  const me = view.player;
  const after = judgeOf(k);
  const caps = k.reads ? voidCaps(view) : {};
  const seen = k.reads ? view : forgetful(view);
  const deals: GameState[] = [];
  for (let w = 0; w < k.deals; w++) {
    const world = imagine(seen, rng, caps);
    if (world) deals.push(world);
  }
  if (deals.length === 0) return rules;
  const problem: Problem<GameState, Card> = {
    candidates,
    deals,
    judge: (w, c) => {
      const s1 = playCard(w, c);
      if (s1.trick.length === 0) return after(s1, me);
      // The opponent answers a lead with the card worst for us: they know their own hand.
      let v = Infinity;
      for (const r of legalPlays(s1, other(me))) v = Math.min(v, after(playCard(s1, r), me));
      return v;
    },
  };
  const clock = deadline === null ? null : { deadline, minDeals: MIN_DEALS };
  return choose(evaluate(problem, rng, { clock })!, rng, k.slips, { tie: 1e-12, prefer: rules });
}

/** The exact end: `pick` overruled by a card that forces a won scoring phase in strictly more deals. */
function endCard(view: PlayerView, rng: Rng, pick: Card, k: GermanWhistKnobs, until: number | null): Card {
  if (view.phase !== 'build' || view.stockCount / 2 > k.endTricks) return pick;
  const legal = legalPlaysFromView(view);
  if (legal.length === 1) return pick;
  const deals = endWorlds(view, rng, { worlds: k.endDeals, exhaustive: k.endEvery, budget: k.endBudget });
  const limit = until === null ? Infinity : Math.max(1, until - now());
  const deadline = now() + limit;
  const solver = deals.length ? new FastSolver(deals[0]!.trump, 400_000, limit) : undefined;
  const ends = new Map<string, boolean>();
  // One end search a deal, asked about each card still in the race.
  let at: GameState | null = null;
  let search: EndSearch | null = null;
  const problem: Problem<GameState, Card> = {
    candidates: legal,
    deals,
    judge: (w, c) => {
      if (w !== at) {
        at = w;
        search = new EndSearch(view.player, k.endBudget, 400_000, solver, ends, deadline);
      }
      return search!.forces(w, c) ? 1 : 0;
    },
  };
  // The end search watches the clock itself, so a deal it cut into is dropped whole.
  const clock = until === null ? null : { deadline, minDeals: MIN_END_DEALS, dropLate: true };
  const rated = evaluate(problem, rng, { race: { max: 1 }, clock });
  if (!rated) return pick;
  const forces = new Map(rated.map((x) => [x.candidate, x.total]));
  let chosen = pick;
  for (const c of legal) if (forces.get(c)! > forces.get(chosen)!) chosen = c;
  return chosen;
}

/** German Whist on the engine, at the given knobs (a preset from knobs.ts, or the knob sheet's). */
export function germanWhistPlayer(name: string, k: GermanWhistKnobs): Agent {
  return {
    name,
    chooseCard(view, rng) {
      if (view.phase === 'build') {
        // One clock for the decision. When the exact end will search too, the building search has the first half.
        const start = now();
        const ending = k.endTricks > 0 && view.stockCount / 2 <= k.endTricks;
        const until = k.thinkMs === null ? null : start + k.thinkMs;
        const pick = buildCard(view, rng, k, until === null ? null : ending ? start + k.thinkMs! / 2 : until);
        return k.endTricks > 0 ? endCard(view, rng, pick, k, until) : pick;
      }
      // The scoring phase is solved exactly (on a clock, a solve that runs out of time plays the rules' card), or by the rules.
      if (k.scoring === 'rules') return heuristicChoice(view);
      return solverChoice(view, undefined, k.thinkMs === null ? Infinity : now() + k.thinkMs) ?? heuristicChoice(view);
    },
  };
}
