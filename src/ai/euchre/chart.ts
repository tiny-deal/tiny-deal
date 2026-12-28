// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre's Random and Chart (src/ai/chart.ts).
 *
 * Chart's bidding is one rule: three trumps (the bowers count, and the dealer
 * counts the upcard it would pick up) and it names it; never alone. Stuck as
 * Dealer in round two, it names its longest suit. It discards its weakest
 * plain card, and a trick is worth winning unless its partner already has it.
 */
import { rankOf, suitOf, type Card, type Suit } from '../../engine/cards';
import {
  callableSuits,
  effectiveSuit,
  legalCardsFromView,
  partnerOf,
  power,
  trickWinner,
  type Action,
  type EuchreView,
} from '../../engine/euchre';
import { pick, chartPlay } from '../chart';
import type { EuchreAgent } from './agent';

const trumpsIn = (hand: readonly Card[], trump: Suit) => hand.filter((c) => effectiveSuit(c, trump) === trump).length;

export const chartEuchre: EuchreAgent = {
  name: 'chart',
  act(view): Action {
    switch (view.phase) {
      case 'bid1': {
        const trump = suitOf(view.upcard);
        const count = trumpsIn(view.hand, trump) + (view.seat === view.dealer ? 1 : 0);
        return count >= 3 ? { type: 'orderUp', alone: false } : { type: 'pass' };
      }
      case 'bid2': {
        const suits = callableSuits({ upcard: view.upcard } as never);
        const counts = suits.map((s) => ({ s, n: trumpsIn(view.hand, s) })).sort((a, b) => b.n - a.n);
        const best = counts[0]!;
        if (best.n >= 3 || view.seat === view.dealer) return { type: 'call', suit: best.s, alone: false };
        return { type: 'pass' };
      }
      case 'discard': {
        const trump = view.trump!;
        const byStrength = [...view.hand].sort((a, b) => power(a, suitOf(a), trump) - power(b, suitOf(b), trump));
        const plain = byStrength.filter((c) => effectiveSuit(c, trump) !== trump);
        return { type: 'discard', card: (plain.length > 0 ? plain : byStrength)[0]! };
      }
      case 'play': {
        const trump = view.trump!;
        const trick = view.trick;
        const led = trick[0] ? effectiveSuit(trick[0].card, trump) : null;
        const partnerHasIt = trick.length > 0 && trickWinner(trick, trump) === partnerOf(view.seat);
        return {
          type: 'play',
          card: chartPlay({
            legal: legalCardsFromView(view),
            leading: trick.length === 0,
            want: !partnerHasIt,
            strength: (c) => power(c, effectiveSuit(c, trump), trump) * 20 + rankOf(c),
            wins: (c) => led !== null && trickWinner([...trick, { seat: view.seat, card: c }], trump) === view.seat,
            isTrump: (c) => effectiveSuit(c, trump) === trump,
          }),
        };
      }
      default:
        return { type: 'next' };
    }
  },
};

/** Any legal action, at random: bids and going alone included. */
export const randomEuchre: EuchreAgent = {
  name: 'random',
  act(view: EuchreView, rng): Action {
    switch (view.phase) {
      case 'bid1':
        return pick<Action>([{ type: 'pass' }, { type: 'orderUp', alone: false }, { type: 'orderUp', alone: true }], rng);
      case 'bid2': {
        const calls: Action[] = callableSuits({ upcard: view.upcard } as never).flatMap((suit) => [
          { type: 'call', suit, alone: false } as Action,
          { type: 'call', suit, alone: true } as Action,
        ]);
        return pick<Action>(view.seat === view.dealer ? calls : [{ type: 'pass' }, ...calls], rng);
      }
      case 'discard':
        return { type: 'discard', card: pick(view.hand, rng) };
      case 'play':
        return { type: 'play', card: pick(legalCardsFromView(view), rng) };
      default:
        return { type: 'next' };
    }
  },
};
