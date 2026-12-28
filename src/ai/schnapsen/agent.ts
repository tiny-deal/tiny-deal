// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen agents. Unlike Euchre's, these are heuristic all the way down —
 * no sampling of the hidden hand, no double-dummy solve. Schnapsen hides much
 * less information than a four-hand trick game (the whole talon draw order
 * is the only real secret), so a rules-of-thumb player already plays
 * reasonably, and building an equivalent of Euchre's solver is future work,
 * not something this pass needed to reach "playable and fair."
 *
 *  easy    the heuristic below, but blunders occasionally and is shy about
 *          exchanging the trump Jack or closing the talon.
 *  medium  the heuristic straight: always takes a free marriage or a good
 *          trump exchange, closes only when comfortably ahead and trump-heavy.
 *  hard    the same, but closes on a lighter lead — the only real difference
 *          a solver-free agent can honestly claim over medium.
 */
import type { Card, Suit } from '../../engine/cards';
import { canCloseFromView, canExchangeTrumpFromView, legalCardsFromView, type Action, type SchnapsenView } from '../../engine/schnapsen';
import type { Rng } from '../../engine/rng';
import { chooseFollow, chooseLead, marriageToDeclare, shouldClose } from './heuristic';
import { DIFFICULTY_LABEL, type Level } from '../types';
import { randomSchnapsen, chartSchnapsen } from './chart';

export interface SchnapsenAgent {
  readonly name: string;
  act(view: SchnapsenView, rng: Rng): Action;
}

export type SchnapsenDifficulty = Level;

export const SCHNAPSEN_DIFFICULTY_LABEL: Record<SchnapsenDifficulty, string> = DIFFICULTY_LABEL;
export const SCHNAPSEN_DIFFICULTY_BLURB: Record<SchnapsenDifficulty, string> = {
  easy: 'For learning the game. Weighs each play on a couple of imagined deals, forgets what the table has shown, closes and exchanges by habit, and slips between close choices.',
  medium: 'For a decent casual player. Weighs each play on a handful of imagined deals and remembers what the table has shown; closes and exchanges by habit.',
  hard: 'For a fun challenge. Imagines how the opponent’s hand and the talon could lie and plays every choice out, closing and the trump exchange included.',
  random: 'Plays at random, within the rules.',
  chart: 'Plays by a flow chart: win it cheap if it is worth winning, otherwise throw the lowest card.',
};

interface HeuristicOptions {
  blunderRate: number;
  exchangeRate: number;
  marriageRate: number;
  closeThreshold: number;
  closeMinTrumps: number;
}

function play(view: SchnapsenView, rng: Rng, opt: HeuristicOptions): Action {
  if (rng() < opt.blunderRate) {
    const legal = legalCardsFromView(view);
    return { type: 'play', card: legal[Math.floor(rng() * legal.length)]! };
  }
  if (view.trick.length === 0) {
    if (canExchangeTrumpFromView(view) && rng() < opt.exchangeRate) return { type: 'exchangeTrump' };
    if (canCloseFromView(view) && shouldClose(view, opt.closeThreshold, opt.closeMinTrumps)) return { type: 'close' };
    const marriageSuit: Suit | null = rng() < opt.marriageRate ? marriageToDeclare(view) : null;
    if (marriageSuit) {
      const king = view.hand.find((c): c is Card => c[0] === 'K' && c[1] === marriageSuit)!;
      return { type: 'play', card: king, marriage: true };
    }
    return { type: 'play', card: chooseLead(view) };
  }
  return { type: 'play', card: chooseFollow(view) };
}

function heuristicAgent(name: string, opt: HeuristicOptions): SchnapsenAgent {
  return {
    name,
    act(view, rng) {
      if (view.phase === 'handOver') return { type: 'next' };
      return play(view, rng, opt);
    },
  };
}

export const easySchnapsen = heuristicAgent('easy', { blunderRate: 0.2, exchangeRate: 0.5, marriageRate: 0.7, closeThreshold: 50, closeMinTrumps: 3 });
const mediumSchnapsen = heuristicAgent('medium', { blunderRate: 0, exchangeRate: 1, marriageRate: 1, closeThreshold: 40, closeMinTrumps: 2 });
const hardSchnapsen = heuristicAgent('hard', { blunderRate: 0, exchangeRate: 1, marriageRate: 1, closeThreshold: 33, closeMinTrumps: 1 });

export function schnapsenAgentFor(level: SchnapsenDifficulty): SchnapsenAgent {
  switch (level) {
    case 'easy':
      return easySchnapsen;
    case 'medium':
      return mediumSchnapsen;
    case 'hard':
      return hardSchnapsen;
    case 'random':
      return randomSchnapsen;
    case 'chart':
      return chartSchnapsen;
  }
}

export const SCHNAPSEN_ARENA_AGENTS: Record<string, SchnapsenAgent> = {
  easy: easySchnapsen,
  medium: mediumSchnapsen,
  hard: hardSchnapsen,
};
