// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's player as the game was released, to 2027-01-01: kept for the league (easy@1, medium@1, hard@1), so
 * that what replaced it (player.ts) can be measured against it. The app doesn't load this.
 *
 * It imagined orders of the two decks, played each out by the rule of thumb (heuristic.ts) for both seats, and judged
 * what came of it: by who won, or by a value network asked at the hand's end (vnet.ts). Its flaw was that the rule of
 * thumb gives up too soon, so in every imagined order drawing was a seat's last effort, never its first (docs/notebook.md, 208).
 */
import { FULL_DECK, type Card } from '../../engine/cards';
import { bestFive, categoryOf } from '../../engine/poker';
import { applyAction, legalFromView, other, type Action, type OceansState, type OceansView, type Seat } from '../../engine/oceans';
import { shuffle, type Rng } from '../../engine/rng';
import { choose, evaluate, type Problem } from '../engine/pimc';
import { policyAction, policyFromView } from './heuristic';
import { winChance, type VNet } from './vnet';
import valueNet from './models/oceans-value.json';
import type { OceansAgent } from './player';

/** The value network the `network` judge asks (vnet.ts; docs/notebook.md, 190–193). */
const VALUE_NET = valueNet as unknown as VNet;

export type OrdersKnobs = {
  /** Imagined orders of the two decks for each choice it weighs. */
  deals: number;
  /** It knows what is left in each deck (every card gone has been face up). Off: it imagines any cards not in a row. */
  counts: boolean;
  /** How freely the imagined players spend cards on a hand (1: the rule of thumb as it stands). */
  spend: number;
  /** It does not concede before its row has this many cards, unless it is two or more kinds of hand behind. */
  holdsOn: number;
  /** How readily it takes a choice that looked a little worse (0: never), in games won. */
  slips: number;
  /**
   * How each imagined order is judged: played to the game's end by the rule of thumb (`rollouts`), or to the hand's
   * end and then asked of the value network (`network`; vnet.ts).
   */
  judge: 'rollouts' | 'network';
};

/** The app's three levels as released: the league's hard@1, medium@1 and easy@1. */
const HARD: OrdersKnobs = { deals: 64, counts: true, spend: 1, holdsOn: 2, slips: 0, judge: 'network' };
const MEDIUM: OrdersKnobs = { ...HARD, deals: 32, slips: 0.08, judge: 'rollouts' };
const EASY: OrdersKnobs = { ...MEDIUM, deals: 6, counts: false, slips: 0.3 };
export const RELEASED = { easy: EASY, medium: MEDIUM, hard: HARD } as const;

/** Play `action` in an imagined order, and turn up level rows as that order has them, until someone has a choice. */
function stepThrough(world: OceansState, action: Action): OceansState {
  let s = applyAction(world, action);
  for (let guard = 0; s.phase === 'flip' && guard < 60; guard++) s = applyAction(applyAction(s, { type: 'flip' }), { type: 'flip' });
  return s;
}

/** One imagined order of both decks: the game as it could stand. Forgetting which cards went is not forgetting how many. */
function imagine(view: OceansView, rng: Rng, counts: boolean): OceansState {
  const deck = (seat: Seat): Card[] =>
    counts ? shuffle(view.left[seat], rng) : shuffle(FULL_DECK.filter((c) => !view.rows[seat].includes(c)), rng).slice(0, view.left[seat].length);
  const decks: OceansState['decks'] = [deck(0), deck(1)];
  return {
    seed: 0,
    handIndex: view.handIndex,
    dealer: view.dealer,
    phase: view.phase,
    decks,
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

const key = (a: Action) => a.type;

/**
 * How much better, in games won, the other choice must look before it overrules the rule of thumb: little to fight on
 * where the rule would concede, more to give a hand up where the rule would fight. Imagined games say a cheap
 * concession saves cards more often than a person would take it, and a table that folds at the first card is no fun
 * (the owner, 2026-12-09: Medium "clearly conceding too quickly").
 */
const TIE_TO_DEAL = 0.02;
const TIE_TO_CONCEDE = 0.08;

/** The app's player to 2027-01-01, at the given knobs. */
export function ordersPlayer(name: string, k: OrdersKnobs): OceansAgent {
  return {
    name,
    act(view, rng) {
      if (view.phase !== 'play') return { type: 'flip' };
      const me0 = view.seat;
      const kinds = (row: readonly Card[]) => categoryOf(bestFive(row, view.rules.wild)!.value);
      const holding = view.rows[me0].length < k.holdsOn && kinds(view.rows[other(me0)]) - kinds(view.rows[me0]) < 2;
      const legal = legalFromView(view).filter((t) => !(holding && t === 'concede'));
      if (legal.length === 1) return { type: legal[0]! } as Action;
      const candidates: Action[] = legal.map((type) => ({ type }) as Action);
      const policy = policyFromView(view, k.spend);
      const me = view.seat;
      const deals = Array.from({ length: k.deals }, () => imagine(view, rng, k.counts));
      // The network learnt the game with wild twos: without them, the rule of thumb plays the rest out instead.
      const network = k.judge === 'network' && view.rules.wild === 'twos';
      const problem: Problem<OceansState, Action> = {
        candidates,
        deals,
        judge: (world, action) => {
          if (network) {
            // To the hand's end, both seats by the rule of thumb, then the network: its chance, as a game's -1 to 1.
            let s = stepThrough(world, action);
            for (let guard = 0; s.phase === 'play' && guard < 200; guard++) s = stepThrough(s, policyAction(s, k.spend));
            return 2 * winChance(VALUE_NET, s, me) - 1;
          }
          let s = applyAction(world, action);
          for (let guard = 0; s.phase !== 'over' && guard < 2000; guard++) s = applyAction(s, policyAction(s, k.spend));
          const result = s.winner === me ? 1 : s.winner === other(me) ? -1 : 0;
          return result + (s.score[me] - s.score[other(me)]) / 60;
        },
      };
      const prefer = candidates.find((c) => key(c) === key(policy));
      // A card's worth is small against the noise of a whole game played out: the rule of thumb stands unless the
      // deals say clearly otherwise.
      return choose(evaluate(problem, rng)!, rng, k.slips, { prefer, tie: policy.type === 'deal' ? TIE_TO_CONCEDE : TIE_TO_DEAL });
    },
  };
}
