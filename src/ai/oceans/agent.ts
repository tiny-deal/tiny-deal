// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's agents by level. Easy, Medium and Hard are the shared engine at the presets in knobs.ts (the app
 * asks onBeat.ts for them, on the beat); Random and Chart are here for the lab and old records, as in every game.
 *
 *  random  deals or concedes at random, within the rules.
 *  chart   deals while its row is shorter than three cards, then concedes: no counting, no look-ahead.
 */
import { legalFromView, type Action, type OceansView } from '../../engine/oceans';
import type { Rng } from '../../engine/rng';
import { DIFFICULTY_LABEL, type Level } from '../types';
import { OCEANS } from './knobs';
import { oceansPlayer, type OceansAgent } from './player';

export type { OceansAgent };
export type OceansDifficulty = Level;

export const OCEANS_DIFFICULTY_LABEL: Record<OceansDifficulty, string> = DIFFICULTY_LABEL;
export const OCEANS_DIFFICULTY_BLURB: Record<OceansDifficulty, string> = {
  easy: 'For learning the game. Plays a few imagined games out before each choice, forgets which cards are gone, and slips between close choices.',
  medium: 'For a decent casual player. Counts what is left in both decks and plays a handful of imagined games out before each choice.',
  hard: 'For a fun challenge. Counts every card, plays dozens of imagined orders of both decks to the end of the hand, and judges each with a network trained on its own games.',
  random: 'Deals or concedes at random.',
  chart: 'Deals until its row has three cards, then concedes.',
};

export const randomOceans: OceansAgent = {
  name: 'random',
  act(view: OceansView, rng: Rng): Action {
    const legal = legalFromView(view);
    if (legal.length === 0 || legal.includes('flip')) return { type: 'flip' };
    return { type: legal[Math.floor(rng() * legal.length)]! } as Action;
  },
};

export const chartOceans: OceansAgent = {
  name: 'chart',
  act(view: OceansView): Action {
    const legal = legalFromView(view);
    if (legal.includes('flip') || legal.length === 0) return { type: 'flip' };
    return legal.includes('concede') && view.rows[view.seat].length >= 3 ? { type: 'concede' } : { type: 'deal' };
  },
};

export const easyOceans = oceansPlayer('easy', OCEANS.presets.easy!);
const mediumOceans = oceansPlayer('medium', OCEANS.presets.medium!);
const hardOceans = oceansPlayer('hard', OCEANS.presets.hard!);

export function oceansAgentFor(level: OceansDifficulty): OceansAgent {
  switch (level) {
    case 'easy':
      return easyOceans;
    case 'medium':
      return mediumOceans;
    case 'hard':
      return hardOceans;
    case 'random':
      return randomOceans;
    case 'chart':
      return chartOceans;
  }
}
