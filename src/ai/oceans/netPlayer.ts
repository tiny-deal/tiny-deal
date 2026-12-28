// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven on the shared engine with its value network as the judge (docs/decisions/0004-oceans-network-judge.md).
 * The same problem as player.ts (imagined orders of what is left in both decks; draw or fold), judged not by playing
 * the whole game out by a rule of thumb but by one step and the network: the candidate is played in the imagined
 * order, level rows turn up as that order has them, and the network says how likely the game is won from there.
 */
import { applyAction, legalFromView, other, type Action, type OceansState, type OceansView } from '../../engine/oceans';
import { shuffle, type Rng } from '../../engine/rng';
import { choose, evaluate, type Problem } from '../engine/pimc';
import type { OceansAgent } from './player';
import { policyAction, policyFromView } from './heuristic';
import type { Card } from '../../engine/cards';
import { bestFive, categoryOf } from '../../engine/poker';
import { winChance, type VNet } from './vnet';

export interface NetKnobs {
  /** Imagined orders of the two decks a choice is judged on. */
  deals: number;
  /** How readily it takes a choice that looked a little worse (0: never). */
  slips: number;
  /**
   * How far each imagined order is played before the network is asked: one step (`step`), or to the end of the hand
   * (`hand`), both seats playing the rule of thumb (heuristic.ts), so the network judges only between hands.
   */
  reach?: 'step' | 'hand';
  /** As Hard's: it does not fold before its row has this many cards, unless two or more kinds of hand behind. */
  holdsOn?: number;
  /** As Hard's: near-ties go to the rule of thumb's own choice (a fold it would not make needs a clearer margin). */
  leans?: boolean;
}

/** A state as the deciding seat can know it, its decks in one imagined order. */
export function imagineCounted(view: OceansView, rng: Rng): OceansState {
  return {
    seed: 0,
    handIndex: view.handIndex,
    dealer: view.dealer,
    phase: view.phase,
    decks: [shuffle(view.left[0], rng), shuffle(view.left[1], rng)],
    rows: view.rows,
    turn: view.turn,
    ready: view.ready,
    score: view.score,
    results: view.results,
    winner: view.winner,
    rules: view.rules,
    actions: [],
  };
}

/** Play `action` in an imagined order, and turn up level rows as that order has them, until someone has a choice. */
export function stepThrough(world: OceansState, action: Action): OceansState {
  let s = applyAction(world, action);
  for (let guard = 0; s.phase === 'flip' && guard < 60; guard++) s = applyAction(applyAction(s, { type: 'flip' }), { type: 'flip' });
  return s;
}

export function oceansNetPlayer(name: string, net: () => VNet, k: NetKnobs): OceansAgent {
  return {
    name,
    act(view, rng) {
      const kinds = (row: readonly Card[]) => categoryOf(bestFive(row, view.rules.wild)!.value);
      const holding = view.phase === 'play' && view.rows[view.seat].length < (k.holdsOn ?? 1) && kinds(view.rows[other(view.seat)]) - kinds(view.rows[view.seat]) < 2;
      const legal = legalFromView(view).filter((t) => !(holding && t === 'concede'));
      if (legal.includes('flip') || legal.length === 0) return { type: 'flip' };
      if (legal.length === 1) return { type: legal[0]! } as Action;
      const me = view.seat;
      const v = net();
      const deals = Array.from({ length: k.deals }, () => imagineCounted(view, rng));
      const problem: Problem<OceansState, Action> = {
        candidates: legal.map((type) => ({ type }) as Action),
        deals,
        // Folding is the same in every order; drawing is judged on the card each order turns up.
        judge: (world, action) => {
          let s = stepThrough(world, action);
          if (k.reach === 'hand') for (let guard = 0; s.phase === 'play' && guard < 200; guard++) s = stepThrough(s, policyAction(s));
          return winChance(v, s, me);
        },
      };
      if (!k.leans) return choose(evaluate(problem, rng)!, rng, k.slips);
      const policy = policyFromView(view);
      const prefer = problem.candidates.find((c) => c.type === policy.type);
      return choose(evaluate(problem, rng)!, rng, k.slips, { prefer, tie: policy.type === 'deal' ? 0.04 : 0.01 });
    },
  };
}
