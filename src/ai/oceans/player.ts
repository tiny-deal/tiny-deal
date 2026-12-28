// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's player on the shared engine (docs/backlog.md, phase A; docs/plans/19-one-engine.md): each decision
 * put to the engine (engine/pimc.ts) as a problem, driven only by the knobs (knobs.ts).
 *
 * - **The deals**: the cards left in each deck, each deck in some order. Nothing else is hidden in this game. Without
 *   `counts`, each deck is imagined from every card of its pack not on the table now, as if the gone ones were
 *   forgotten.
 * - **The candidates**: deal, or concede (where the rules allow it).
 * - **The judge**: the whole rest of the game played out by the rule of thumb (heuristic.ts) for both seats: a game
 *   won is 1, lost −1, drawn 0, and a tenth of the margin in hands won breaks the near-ties.
 *
 * The best mean is played; near-ties go to the rule of thumb's own choice, and a concession it would not make needs a
 * clearer margin than a deal it would not (TIE_TO_CONCEDE, TIE_TO_DEAL).
 */
import { FULL_DECK, type Card } from '../../engine/cards';
import { bestFive, categoryOf } from '../../engine/poker';
import { applyAction, legalFromView, other, type Action, type OceansState, type OceansView, type Seat } from '../../engine/oceans';
import { shuffle, type Rng } from '../../engine/rng';
import { choose, evaluate, now, type Problem } from '../engine/pimc';
import { policyAction, policyFromView } from './heuristic';
import { stepThrough } from './netPlayer';
import { winChance, type VNet } from './vnet';
import valueNet from './models/oceans-value.json';

/** The value network the `network` judge asks (vnet.ts; trained by scripts/oceans-train.py, docs/notebook.md 190–). */
const VALUE_NET = valueNet as unknown as VNet;
import type { OceansKnobs } from './knobs';

export interface OceansAgent {
  readonly name: string;
  act(view: OceansView, rng: Rng): Action;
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

/** Ocean’s Eleven on the engine, at the given knobs (a preset from knobs.ts, or the knob sheet's). */
export function oceansPlayer(name: string, k: OceansKnobs): OceansAgent {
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
      const clock = k.thinkMs === null ? null : { deadline: now() + k.thinkMs, minDeals: 8 };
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
      return choose(evaluate(problem, rng, { clock })!, rng, k.slips, { prefer, tie: policy.type === 'deal' ? TIE_TO_CONCEDE : TIE_TO_DEAL });
    },
  };
}
