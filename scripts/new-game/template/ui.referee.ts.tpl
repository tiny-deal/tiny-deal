/**
 * How __Label__'s reference match is chosen (scripts/reference-match.mts): the decision types it must hold, seen from
 * your seat (0), and how crowded a table is. Name every new kind of decision here: the owner signs the game off by
 * tapping through them.
 */
import ai from '../../ai/__name__';
import { levelPlayer } from '../../ai/engine/gameAi';
import { cardName, suitOf } from '../../engine/cards';
import { __name__Spec, __name__View, TRUMP, type Action, type Seat, type __Name__State } from '../../engine/__name__';
import { firstDealer } from '../../engine/spec';
import type { Referee } from '../referee';
import { REPLAY_NAMES } from '../replayScene';

const YOU: Seat = 0;
const who = (seat: Seat, bare: string) => `${REPLAY_NAMES[seat]} ${bare}${seat === YOU ? '' : 's'}`;
/** Quick to play out, over many matches. */
const player = levelPlayer(ai, 'easy');

export const referee: Omit<Referee<__Name__State, Action>, 'out' | 'page'> = {
  kinds: ['Your lead', 'You follow suit', ...(TRUMP ? ['You trump in'] : []), 'You throw off', 'You take the trick', 'You deal', 'The game ends'],
  start: (seed) => ({ state: __name__Spec.newGame(seed, firstDealer(__name__Spec.seats)), dealer: firstDealer(__name__Spec.seats) }),
  over: (s) => s.phase === 'over',
  act: (s, rng) => (s.phase === 'handOver' ? { type: 'next' } : player.act(__name__View(s, s.turn), rng)),
  apply: __name__Spec.apply,
  kindsOf(before, action, after) {
    const out: { kind: string; at: 'before' | 'after' }[] = [];
    if (action.type === 'play' && before.turn === YOU) {
      const led = before.trick[0] && suitOf(before.trick[0].card);
      const suit = suitOf(action.card);
      out.push({ kind: !led ? 'Your lead' : suit === led ? 'You follow suit' : suit === TRUMP ? 'You trump in' : 'You throw off', at: 'before' });
    }
    if (action.type === 'play' && after.phase === 'play' && after.tricks.length > before.tricks.length && after.leader === YOU) out.push({ kind: 'You take the trick', at: 'after' });
    if (action.type === 'next' && after.dealer === YOU) out.push({ kind: 'You deal', at: 'before' });
    if (after.phase === 'over') out.push({ kind: 'The game ends', at: 'after' });
    return out;
  },
  // A trick just won, lying in the middle: the more seats with tricks on their piles, then the more cards in your hand.
  clutter: (s) => (s.phase !== 'play' || s.trick.length > 0 || s.tricks.length === 0 ? 0 : s.tricksWon.filter((n) => n > 0).length * 100 + s.hands[YOU].length),
  label: (before, action, after) => (action.type === 'play' ? `${who(before.turn, 'play')} ${cardName(action.card)}` : `${who(after.dealer, 'deal')} hand ${after.handIndex + 1}`),
  hand: (s) => s.handIndex + 1,
};
