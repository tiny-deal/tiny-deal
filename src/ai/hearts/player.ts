// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' player before its own engine (brain.ts), and still its stand-in where that cannot run: the shared engine (docs/backlog.md, phase A; docs/plans/19-one-engine.md): each decision put to
 * the engine (engine/pimc.ts) as a problem, driven only by its settings (heuristicKnobs.ts). Points are what Hearts counts, and
 * fewer is better, so every judge gives the engine a deal's points negated.
 *
 * - **The pass**: a few passes the heuristic suggests, each weighed over its own whole imagined deals, played out.
 * - **A card, near the end**: each imagined deal solved exactly; the card best in the most deals is played (the
 *   first voted for among equals).
 * - **A card, otherwise**: every legal card on the same imagined deals, each played out by the heuristic; the fewest
 *   points on average.
 *
 * At the Hard preset, unclocked, it is the informed search Hard (agent.ts, the league's hard@1/informed), and spends
 * the random stream as it does: the league holds the two to one fingerprint.
 */
import type { Card } from '../../engine/cards';
import { legalCardsFromView, type Action, type HeartsView, type Seat } from '../../engine/hearts';
import type { Rng } from '../../engine/rng';
import { best, choose, evaluate, now, type Problem, type Rated } from '../engine/pimc';
import type { Assessment } from '../types';
import { advance, tableFromView, worldAfterPass, type HeartsAgent } from './agent';
import { ENDGAME_CARDS, HeartsEndgame } from './endgame';
import { informedHands, passChoice, policyCard, rollout, sampleHands, type Hands, type Table } from './heuristic';
import type { HeuristicKnobs } from './heuristicKnobs';

/** `n` imagined deals of the other hands, each drawn when the engine reaches it. */
function* imagined(view: HeartsView, rng: Rng, n: number, informed: boolean): Generator<Hands> {
  const sizes = [...view.handSizes] as [number, number, number, number];
  for (let i = 0; i < n; i++) yield informed ? informedHands(view, rng) : sampleHands(view.hand, view.unseen, view.seat, sizes, rng);
}

/** The pass: the heuristic's few suggestions, each weighed over its own imagined deals, the fewest points kept. */
function choosePass(view: HeartsView, rng: Rng, k: HeuristicKnobs): Card[] {
  const me = view.seat;
  const start = now();
  const seen = new Set<string>();
  const candidates: Card[][] = [];
  for (let i = 0; i < k.passTries; i++) {
    const three = passChoice(view.hand, view.direction, rng, !view.rules.jack);
    const key = [...three].sort().join();
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(three);
  }
  if (candidates.length === 1) return candidates[0]!;
  // Each pass meets deals of its own: the table after it depends on what was passed.
  // On a clock, each pass gets an even share of the time, in turn.
  const rated: Rated<Card[]>[] = candidates.map((three, j) => {
    const kept = view.hand.filter((c) => !three.includes(c));
    function* deals(): Generator<Table> {
      for (let i = 0; i < k.passDeals; i++) yield worldAfterPass(view, kept, three, rng);
    }
    const clock = k.thinkMs === null ? null : { deadline: start + (k.thinkMs * (j + 1)) / candidates.length, minDeals: 2 };
    return evaluate<Table, Card[]>({ candidates: [three], deals: deals(), judge: (t, _, r) => -rollout(t, r)[me] }, rng, { clock })![0]!;
  });
  return best(rated);
}

/**
 * Near the end: each imagined deal solved exactly, a vote for the card best in it. Null while the position is too big,
 * or when no deal was solved. With `weigh` (the Lab asks), each card's points in each deal too.
 */
function voteEndgame(view: HeartsView, rng: Rng, k: HeuristicKnobs, weigh: boolean, deadline: number | null): { card: Card; costs: Map<Card, number> } | null {
  const left = view.handSizes.reduce((a, b) => a + b, 0);
  if (left > ENDGAME_CARDS) return null;
  const legal = legalCardsFromView(view);
  const firstVote = new Map<Card, number>();
  const costTotals = new Map<Card, number>(legal.map((c) => [c, 0]));
  let costDeals = 0;
  let at: Hands | null = null;
  let solved: { card: Card } | null = null;
  const problem: Problem<Hands, Card> = {
    candidates: legal,
    deals: imagined(view, rng, k.endDeals, k.informed),
    judge: (hands, card) => {
      if (hands !== at) {
        at = hands;
        const table = tableFromView(view, hands);
        // A tight clock per deal: a worker cannot be interrupted.
        solved = new HeartsEndgame(400_000, k.clocked ? 25 : Infinity).best(table, view.seat);
        if (solved && !firstVote.has(solved.card)) firstVote.set(solved.card, firstVote.size);
        if (solved && weigh) {
          // Each card's cost in this deal. Only the Lab asks, so it gets a search of its own with a longer clock.
          const weigher = new HeartsEndgame(1_000_000, k.clocked ? 150 : Infinity);
          const costs = legal.map((c) => weigher.solve(advance(table, view.seat, c))?.[view.seat] ?? null);
          if (costs.every((c) => c !== null)) {
            costDeals++;
            legal.forEach((c, i) => costTotals.set(c, costTotals.get(c)! + costs[i]!));
          }
        }
      }
      return solved && solved.card === card ? 1 : 0;
    },
  };
  const rated = evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: 3 } })!;
  if (firstVote.size === 0) return null;
  const card = best(rated, { rank: (a, b) => (firstVote.get(a) ?? Infinity) - (firstVote.get(b) ?? Infinity) });
  return { card, costs: new Map(costDeals === 0 ? [] : [...costTotals].map(([c, t]) => [c, t / costDeals])) };
}

/** Every legal card on the same imagined deals, each played out by the heuristic: points negated, to maximise. */
function rateCards(view: HeartsView, rng: Rng, k: HeuristicKnobs, deadline: number | null): Rated<Card>[] {
  const me = view.seat;
  const problem: Problem<Hands, Card> = {
    candidates: legalCardsFromView(view),
    deals: imagined(view, rng, k.playDeals, k.informed),
    judge: (hands, card, r) => -rollout(advance(tableFromView(view, hands), me, card), r)[me],
  };
  return evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: 6 } })!;
}

function assessPlay(view: HeartsView, rng: Rng, k: HeuristicKnobs, weigh: boolean): Assessment<Action> {
  const deadline = k.thinkMs === null ? null : now() + k.thinkMs;
  const legal = legalCardsFromView(view);
  const play = (card: Card): Action => ({ type: 'play', card });
  if (legal.length === 1) return { pick: play(legal[0]!), scores: null };
  if (rng() < k.slip) return { pick: play(legal[Math.floor(rng() * legal.length)]!), scores: null };
  if (k.playDeals <= 0) {
    const mine: Card[][] = [[], [], [], []];
    mine[view.seat] = [...view.hand];
    return { pick: play(policyCard(tableFromView(view, mine as unknown as Hands), view.seat as Seat, rng)), scores: null };
  }
  if (k.exactEnd) {
    const voted = voteEndgame(view, rng, k, weigh, deadline);
    if (voted !== null) return { pick: play(voted.card), scores: weigh ? legal.map((c) => ({ action: play(c), value: voted.costs.get(c) ?? null })) : null };
  }
  const rated = rateCards(view, rng, k, deadline);
  return { pick: play(choose(rated, rng, k.slips)), scores: rated.map((x) => ({ action: play(x.candidate), value: -x.value })) };
}

/** Hearts on the shared engine with heuristic playouts, at the given settings (heuristicKnobs.ts). */
export function heartsPlayer(name: string, k: HeuristicKnobs): HeartsAgent {
  const self: HeartsAgent = {
    name,
    assess(view, rng) {
      return view.phase === 'play' ? assessPlay(view, rng, k, true) : { pick: self.act(view, rng), scores: null };
    },
    act(view, rng) {
      switch (view.phase) {
        case 'pass':
          return { type: 'pass', cards: k.passDeals > 0 ? choosePass(view, rng, k) : passChoice(view.hand, view.direction, rng, !view.rules.jack) };
        case 'play':
          return assessPlay(view, rng, k, false).pick;
        default:
          return { type: 'next' };
      }
    },
  };
  return self;
}
