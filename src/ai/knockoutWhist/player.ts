// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Knockout Whist's player on the shared engine (engine/pimc.ts): every legal action, a suit to name or a card, tried
 * on the same imagined deals, each played out to the end of the hand by the policy in every seat, and worth this
 * seat's share of the game as it then stands (`worth`): out is nothing, in is better the fewer are left with you, and
 * naming the next trump is worth a little more.
 */
import { rankOf, suitOf, SUITS, type Card, type Suit } from '../../engine/cards';
import { applyAction, legalActions, nextToAct, power, seatsAt, sizeOf, spared, voids, winningPlay, type Action, type KnockoutWhistState, type KnockoutWhistView, type Seat, type Sight } from '../../engine/knockoutWhist';
import type { Rng } from '../../engine/rng';
import type { Player } from '../engine/gameAi';
import { dealUnseen } from '../engine/imagine';
import { choose, evaluate, now, type Problem } from '../engine/pimc';
import type { KnockoutWhistKnobs } from './knobs';

/** On a clock, the fewest deals a decision is judged on. */
const MIN_DEALS = 4;

/** What naming the next hand's trump adds to a seat's share of the game, taken evenly from the others still in. */
const NAMING = 0.08;

/** What a dog's life is worth beside a whole hand: how often its one card takes a trick, near enough (notebook 193). */
const DOG = 0.3;

/** A suit as trump, by hand: its length first, then how high it is. */
const asTrump = (hand: readonly Card[], suit: Suit) => hand.reduce((n, c) => (suitOf(c) === suit ? n + 8 + rankOf(c) : n), 0);

/**
 * How a sensible person plays without thinking hard: names their longest suit, leads their highest card, wins as
 * cheaply as they can when last to play or trumping in, plays high in the middle, and throws their lowest when they
 * cannot win. Every imagined hand is played out by it, so it must be quick, and legal in every phase the engine has.
 */
export function policy(view: Sight): Action {
  if (view.phase === 'trump') return { type: 'trump', suit: SUITS.reduce((a, b) => (asTrump(view.hand, b) > asTrump(view.hand, a) ? b : a)) };
  const legal = legalActions(view);
  if (legal.length === 1) return legal[0]!;
  if (view.dogs[view.seat]) return onOneCard(view);
  const cards = legal.flatMap((a) => (a.type === 'play' ? [a.card] : []));
  const play = (card: Card): Action => ({ type: 'play', card });
  if (view.trick.length === 0) return play(cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a)));
  const led = suitOf(view.trick[0]!.card);
  const height = (c: Card) => power(c, led, view.trump) * 100 + rankOf(c);
  const lowest = (from: readonly Card[]) => from.reduce((a, b) => (height(b) < height(a) ? b : a));
  const best = power(winningPlay(view.trick, view.trump).card, led, view.trump);
  const winners = cards.filter((c) => power(c, led, view.trump) > best);
  if (winners.length === 0) return play(lowest(cards));
  if (view.last || suitOf(winners[0]!) !== led) return play(lowest(winners));
  return play(winners.reduce((a, b) => (height(b) > height(a) ? b : a)));
}

/** A dog's life: the card is played where it is sure to win or is as good as it will get, and kept otherwise. */
function onOneCard(view: Sight): Action {
  const card = view.hand[0]!;
  const trumps = suitOf(card) === view.trump;
  const led = view.trick[0] && suitOf(view.trick[0].card);
  const winning = !led || power(card, led, view.trump) > power(winningPlay(view.trick, view.trump).card, led, view.trump);
  const strong = trumps ? led !== view.trump || rankOf(card) >= 12 : rankOf(card) >= 13;
  return winning && (view.last || strong) ? { type: 'play', card } : { type: 'knock' };
}

/** The table as it might be: the view, with the other hands filled in. */
function imagined(view: KnockoutWhistView, hands: readonly (readonly Card[])[]): KnockoutWhistState {
  const { rules, phase, handIndex, firstDealer, playing, dogs, spares, dealer, turned, chooser, trump, leader, turn, knocked, trick, tricks, tricksWon, score } = view;
  const all = playing.map((_, s) => (s === view.seat ? view.hand : hands[s]!)) as readonly (readonly Card[])[] as KnockoutWhistState['hands'];
  return { rules, seed: 0, handIndex, firstDealer, dealer, phase, playing, dogs, spares, hands: all, turned, chooser, trump, leader, turn, knocked, trick, tricks, tricksWon, score, results: [], actions: [], winners: [] };
}

/** `me`'s share of the game once the hand is done: a seat spared on one card counts for `DOG` of one that took a trick. */
function worth(state: KnockoutWhistState, me: Seat): number {
  const { tricksWon, rules, handIndex } = state;
  const weights = seatsAt(tricksWon.length).map((s) => (tricksWon[s] > 0 ? 1 : !spared(state, s) ? 0 : rules.dog === 'card' && sizeOf(handIndex) > 2 ? DOG : 1));
  if (weights[me] === 0) return 0;
  const left = weights.filter((w) => w > 0).length;
  if (left === 1) return 1;
  const most = Math.max(...tricksWon);
  const tied = tricksWon.filter((n) => n === most).length;
  const names = tricksWon[me] === most ? 1 / tied : 0;
  return weights[me]! / weights.reduce<number>((n, w) => n + w, 0) + NAMING * (names - (1 - names) / (left - 1));
}

export function knockoutWhistPlayer(name: string, k: KnockoutWhistKnobs): Player<KnockoutWhistView, Action> {
  return {
    name,
    act(view: KnockoutWhistView, rng: Rng): Action {
      const legal = legalActions(view);
      const mine = policy(view);
      if (legal.length === 1 || k.deals <= 0) return mine;
      const deadline = k.thinkMs === null ? null : now() + k.thinkMs;
      const shown = k.reads ? voids(view) : null;
      const sizes = view.handSizes.map((n, s) => (s === view.seat ? 0 : n));
      function* deals() {
        for (let i = 0; i < k.deals; i++) yield imagined(view, dealUnseen(view.unseen, sizes, shown, rng));
      }
      const problem: Problem<KnockoutWhistState, Action> = {
        candidates: legal,
        deals: deals(),
        judge: (start, action) => {
          let s = applyAction(start, action);
          while (s.phase === 'play') s = applyAction(s, policy({ phase: s.phase, seat: s.turn, turn: s.turn, hand: s.hands[s.turn], trick: s.trick, tricks: s.tricks, trump: s.trump, dogs: s.dogs, handIndex: s.handIndex, last: nextToAct(s.hands, s.turn, s.leader) === null }));
          return worth(s, view.seat);
        },
      };
      const rated = evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: MIN_DEALS } })!;
      // Among equals, the policy's own choice.
      const same = JSON.stringify(mine);
      return choose(rated, rng, k.slips, { prefer: legal.find((a) => JSON.stringify(a) === same) });
    },
  };
}
