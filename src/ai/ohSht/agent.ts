// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t's agents: the app's three levels on the shared engine (player.ts, at knobs.ts's presets), and for the lab
 * and the league, Random and Chart, as every game has.
 */
import { legalBidsFromView, legalCardsFromView, type Action, type OhShtView } from '../../engine/ohSht';
import type { Rng } from '../../engine/rng';
import type { Level } from '../types';
import { countBid, ownTricks, policyCard, simFrom, toCard } from './heuristic';
import { OH_SHT, type OhShtKnobs } from './knobs';
import { ohShtPlayer, type OhShtAgent } from './player';

export type { OhShtAgent } from './player';

export const OH_SHT_BLURB: Record<Level, string> = {
  easy: 'For learning the game. Bids by counting its likely tricks, plays each card on a quick look at a couple of deals, forgets who is out of a suit, and slips between close choices.',
  medium: 'For a decent casual player. Weighs each bid and card on a handful of imagined deals, played out to the end, and remembers who is out of a suit.',
  hard: 'For a fun challenge. Weighs every bid and every card on dozens of imagined deals, each played out to the end of the hand.',
  random: 'Bids and plays at random, within the rules.',
  chart: 'Bids by counting its likely tricks and plays by rule: win it cheap while it needs tricks, duck once it has them.',
};

/** Any legal bid or card, at random. */
export const randomOhSht: OhShtAgent = {
  name: 'random',
  act(view, rng) {
    if (view.phase === 'bid') {
      const bids = legalBidsFromView(view);
      return { type: 'bid', bid: bids[Math.floor(rng() * bids.length)]! };
    }
    if (view.phase === 'play') {
      const cards = legalCardsFromView(view);
      return { type: 'play', card: cards[Math.floor(rng() * cards.length)]! };
    }
    return { type: 'next' };
  },
  assess(view, rng) {
    return { pick: randomOhSht.act(view, rng), scores: null };
  },
};

/** The count's bid and the policy's card: the rules a careful beginner plays by, with no imagining at all. */
export const chartOhSht: OhShtAgent = {
  name: 'chart',
  act(view: OhShtView, _rng: Rng): Action {
    if (view.phase === 'bid') return { type: 'bid', bid: countBid(view.hand, view.trump, view.size, view.bids, view.seat, view.dealer, ownTricks) };
    if (view.phase === 'play') {
      const hands: (typeof view.hand)[] = view.handSizes.map(() => []);
      hands[view.seat] = view.hand;
      return { type: 'play', card: toCard(policyCard(simFrom(view, hands, view.bids.map((b) => b ?? 0)))) };
    }
    return { type: 'next' };
  },
  assess(view, rng) {
    return { pick: chartOhSht.act(view, rng), scores: null };
  },
};

/** A level on the engine at its preset, with any knobs laid over it (the clock, from onBeat.ts). */
export function ohShtLevel(level: 'easy' | 'medium' | 'hard', over: Partial<OhShtKnobs> = {}): OhShtAgent {
  return ohShtPlayer(level, { ...OH_SHT.presets[level]!, ...over });
}

export function ohShtAgentFor(level: Level): OhShtAgent {
  switch (level) {
    case 'random':
      return randomOhSht;
    case 'chart':
      return chartOhSht;
    default:
      return ohShtLevel(level);
  }
}
