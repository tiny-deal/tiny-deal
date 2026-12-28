// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's Random and Chart (src/ai/chart.ts).
 *
 * Chart sets aside its three lowest cards, whatever they bid, and never
 * declares or reveals. A trick is worth winning while it has taken fewer
 * than it bid, and not once it has its number.
 */
import { rankOf, suitOf, type Card } from '../../engine/cards';
import { BID_CARDS, legalCardsFromView, power, trickWinner, type Action } from '../../engine/ninetyNine';
import { pick, pickSome, chartPlay } from '../chart';
import type { NinetyNineAgent } from './agent';

const lowest = (hand: readonly Card[], n: number) => [...hand].sort((a, b) => rankOf(a) - rankOf(b)).slice(0, n);

export const chartNinetyNine: NinetyNineAgent = {
  name: 'chart',
  act(view): Action {
    switch (view.phase) {
      case 'bid':
        return { type: 'bid', cards: lowest(view.hand, BID_CARDS) };
      case 'declare':
        return { type: 'decline' };
      case 'play': {
        const trump = view.trump;
        const trick = view.trick;
        const led = trick[0] ? suitOf(trick[0].card) : null;
        return {
          type: 'play',
          card: chartPlay({
            legal: legalCardsFromView(view),
            leading: trick.length === 0,
            want: view.tricksWon[view.seat] < (view.myBid ?? 0),
            strength: (c) => power(c, suitOf(c), trump),
            wins: (c) => led !== null && trickWinner([...trick, { seat: view.seat, card: c }], trump) === view.seat,
            isTrump: (c) => trump !== null && suitOf(c) === trump,
          }),
        };
      }
      default:
        return { type: 'next' };
    }
  },
};

/** Three cards at random for its bid, never an offer, and any legal card. */
export const randomNinetyNine: NinetyNineAgent = {
  name: 'random',
  act(view, rng): Action {
    switch (view.phase) {
      case 'bid':
        return { type: 'bid', cards: pickSome(view.hand, BID_CARDS, rng) };
      case 'declare':
        return { type: 'decline' };
      case 'play':
        return { type: 'play', card: pick(legalCardsFromView(view), rng) };
      default:
        return { type: 'next' };
    }
  },
};
