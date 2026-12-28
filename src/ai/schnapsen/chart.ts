// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen's Random and Chart (src/ai/chart.ts).
 *
 * Chart always exchanges the trump Jack when it can, always declares a
 * marriage when it can (leading its King), and never closes the talon. A
 * trick is worth winning when a Ten or an Ace was led, or once the talon is
 * gone and every trick counts.
 */
import { SUITS, suitOf, type Card } from '../../engine/cards';
import {
  cardPoints,
  canCloseFromView,
  canDeclareMarriageFromView,
  canExchangeTrumpFromView,
  legalCardsFromView,
  trickWinner,
  type Action,
  type SchnapsenView,
} from '../../engine/schnapsen';
import { pick, chartPlay } from '../chart';
import type { SchnapsenAgent } from './agent';

export const chartSchnapsen: SchnapsenAgent = {
  name: 'chart',
  act(view): Action {
    if (view.phase !== 'play') return { type: 'next' };
    const trump = view.trumpSuit;
    const led = view.trick[0];
    if (led === undefined) {
      if (canExchangeTrumpFromView(view)) return { type: 'exchangeTrump' };
      const marriage = SUITS.find((s) => canDeclareMarriageFromView(view, s));
      if (marriage) return { type: 'play', card: view.hand.find((c) => c === `K${marriage}`)!, marriage: true };
    }
    const late = view.closed || view.trumpDrawn;
    return {
      type: 'play',
      card: chartPlay({
        legal: legalCardsFromView(view),
        leading: led === undefined,
        want: late || (led !== undefined && cardPoints(led) >= 10),
        strength: (c) => cardPoints(c) + (suitOf(c) === trump ? 20 : 0),
        wins: (c) => led !== undefined && trickWinner(led, c, trump, 1 - view.seat as 0 | 1) === view.seat,
        isTrump: (c) => suitOf(c) === trump,
      }),
    };
  },
};

/** Any legal move at random: a card, a marriage, the exchange, or closing. */
export const randomSchnapsen: SchnapsenAgent = {
  name: 'random',
  act(view: SchnapsenView, rng): Action {
    if (view.phase !== 'play') return { type: 'next' };
    const moves: Action[] = legalCardsFromView(view).map((card: Card) => ({ type: 'play', card }) as Action);
    if (view.trick.length === 0) {
      for (const s of SUITS) if (canDeclareMarriageFromView(view, s)) moves.push({ type: 'play', card: `K${s}`, marriage: true });
      if (canExchangeTrumpFromView(view)) moves.push({ type: 'exchangeTrump' });
      if (canCloseFromView(view)) moves.push({ type: 'close' });
    }
    return pick(moves, rng);
  },
};
