// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' Random and Chart (src/ai/chart.ts).
 *
 * Chart never wants a trick. It passes the ♠A, ♠K and ♠Q if it has them, then
 * its highest hearts, then its highest cards. Following suit he plays the
 * highest card that still loses; if every card wins, the highest (it is its own
 * anyway). Unable to follow, it gets rid of the ♠Q, then its highest heart,
 * then its highest card. Leading, its lowest card.
 */
import { rankOf, suitOf, type Card } from '../../engine/cards';
import { legalCardsFromView, QUEEN_OF_SPADES, trickWinner, type Action, type HeartsView } from '../../engine/hearts';
import { pick, pickSome } from '../chart';
import type { HeartsAgent } from './agent';

const highFirst = (cards: readonly Card[]) => [...cards].sort((a, b) => rankOf(b) - rankOf(a));

function chartPass(hand: readonly Card[]): Card[] {
  const spades = highFirst(hand.filter((c) => suitOf(c) === 'S' && rankOf(c) >= 12));
  const hearts = highFirst(hand.filter((c) => suitOf(c) === 'H'));
  const rest = highFirst(hand);
  const out: Card[] = [];
  for (const c of [...spades, ...hearts, ...rest]) if (out.length < 3 && !out.includes(c)) out.push(c);
  return out;
}

function chartPlayCard(view: HeartsView): Card {
  const legal = legalCardsFromView(view);
  if (legal.length === 1) return legal[0]!;
  const low = [...legal].sort((a, b) => rankOf(a) - rankOf(b));
  const led = view.trick[0];
  if (!led) return low[0]!;
  const following = legal.some((c) => suitOf(c) === suitOf(led.card));
  if (!following) {
    if (legal.includes(QUEEN_OF_SPADES)) return QUEEN_OF_SPADES;
    const hearts = highFirst(legal.filter((c) => suitOf(c) === 'H'));
    return hearts[0] ?? highFirst(legal)[0]!;
  }
  const wins = (c: Card) => trickWinner([...view.trick, { seat: view.seat, card: c }]) === view.seat;
  const losers = low.filter((c) => !wins(c));
  return losers.length > 0 ? losers[losers.length - 1]! : low[low.length - 1]!;
}

export const chartHearts: HeartsAgent = {
  name: 'chart',
  act(view): Action {
    if (view.phase === 'pass') return { type: 'pass', cards: chartPass(view.hand) };
    if (view.phase === 'play') return { type: 'play', card: chartPlayCard(view) };
    return { type: 'next' };
  },
};

export const randomHearts: HeartsAgent = {
  name: 'random',
  act(view, rng): Action {
    if (view.phase === 'pass') return { type: 'pass', cards: pickSome(view.hand, 3, rng) };
    if (view.phase === 'play') return { type: 'play', card: pick(legalCardsFromView(view), rng) };
    return { type: 'next' };
  },
};
