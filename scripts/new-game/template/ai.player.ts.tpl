/**
 * __Label__'s player on the shared engine (engine/pimc.ts): every legal action tried on the same imagined deals, each
 * played out to the end of the hand by the policy in every seat, and worth what this seat's hand scored less what the
 * others' did. It plays by the engine's own `applyAction`, so a changed rule or score is played at once; what it
 * can't know is how to play *well* by it, which is `policy`.
 */
import { rankOf, suitOf, type Card } from '../../engine/cards';
import { applyAction, legalActions, power, SEAT_COUNT, SEATS, voids, winningPlay, type Action, type Seat, type Sight, type __Name__State, type __Name__View } from '../../engine/__name__';
import type { Rng } from '../../engine/rng';
import type { Player } from '../engine/gameAi';
import { dealUnseen } from '../engine/imagine';
import { choose, evaluate, now, type Problem } from '../engine/pimc';
import type { __Name__Knobs } from './knobs';

/** On a clock, the fewest deals a decision is judged on. */
const MIN_DEALS = 4;

const lowest = (cards: readonly Card[], led: ReturnType<typeof suitOf>) => cards.reduce((a, b) => (power(b, led) < power(a, led) || (power(b, led) === power(a, led) && rankOf(b) < rankOf(a)) ? b : a));

/**
 * How a sensible person plays without thinking hard: leads its highest card, wins as cheaply as it can when last to
 * play, plays high in the middle, and throws its lowest when it cannot win. Every imagined hand is played out by it,
 * so it must be quick, and legal in every phase the engine has.
 */
export function policy(view: Sight): Action {
  const legal = legalActions(view);
  if (legal.length === 1) return legal[0]!;
  const cards = legal.flatMap((a) => (a.type === 'play' ? [a.card] : []));
  if (cards.length === 0) return legal[0]!;
  const play = (card: Card): Action => ({ type: 'play', card });
  if (view.trick.length === 0) return play(cards.reduce((a, b) => (rankOf(b) > rankOf(a) ? b : a)));
  const led = suitOf(view.trick[0]!.card);
  const best = power(winningPlay(view.trick).card, led);
  const winners = cards.filter((c) => power(c, led) > best);
  if (winners.length === 0) return play(lowest(cards, led));
  if (view.trick.length === SEAT_COUNT - 1) return play(lowest(winners, led));
  return play(winners.reduce((a, b) => (power(b, led) > power(a, led) ? b : a)));
}

/** The table as it might be: the view, with the other hands filled in. */
function imagined(view: __Name__View, hands: readonly (readonly Card[])[]): __Name__State {
  const { phase, handIndex, dealer, leader, turn, trick, tricks, tricksWon, score } = view;
  const all = SEATS.map((s) => (s === view.seat ? view.hand : hands[s]!)) as unknown as __Name__State['hands'];
  return { rules: view.rules, seed: 0, handIndex, dealer, phase, hands: all, leader, turn, trick, tricks, tricksWon, score, results: [], actions: [], winners: [] };
}

/** What the hand came to for `me`: its points, less the others' mean. */
function worth(state: __Name__State, me: Seat): number {
  const points = state.results[0]!.seats.map((r) => r.points);
  return points[me]! - (points.reduce((a, b) => a + b, 0) - points[me]!) / (SEAT_COUNT - 1);
}

export function __name__Player(name: string, k: __Name__Knobs): Player<__Name__View, Action> {
  return {
    name,
    act(view: __Name__View, rng: Rng): Action {
      const legal = legalActions(view);
      const mine = policy(view);
      if (legal.length === 1 || k.deals <= 0) return mine;
      const deadline = k.thinkMs === null ? null : now() + k.thinkMs;
      const shown = k.reads ? voids(view) : null;
      const sizes = SEATS.map((s) => (s === view.seat ? 0 : view.handSizes[s]));
      function* deals() {
        for (let i = 0; i < k.deals; i++) yield imagined(view, dealUnseen(view.unseen, sizes, shown, rng));
      }
      const problem: Problem<__Name__State, Action> = {
        candidates: legal,
        deals: deals(),
        judge: (start, action) => {
          let s = applyAction(start, action);
          while (s.phase === 'play') s = applyAction(s, policy({ phase: s.phase, seat: s.turn, turn: s.turn, hand: s.hands[s.turn], trick: s.trick }));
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
