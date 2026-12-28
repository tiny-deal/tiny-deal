// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How Spades's reference match is chosen (scripts/reference-match.mts): the decision types it must hold, seen from
 * your seat (0), and how crowded a table is. Name every new kind of decision here: the owner signs the game off by
 * tapping through them. It is a new game as a table deals it, to 300, so its first step is the table's rules.
 */
import ai from '../../ai/spades';
import { levelPlayer } from '../../ai/engine/gameAi';
import { cardName, suitOf } from '../../engine/cards';
import { entryToDeal } from '../../engine/houseRules';
import { SPADES_HOUSE, spadesSpec, spadesView, TRUMP, type Action, type Seat, type SpadesState } from '../../engine/spades';
import { firstDealer } from '../../engine/spec';
import type { Referee } from '../referee';
import { REPLAY_NAMES } from '../replayScene';

const YOU: Seat = 0;
const who = (seat: Seat, bare: string) => `${REPLAY_NAMES[seat]} ${bare}${seat === YOU ? '' : 's'}`;
/** The rules it is played by, which open its log. */
const RULES = entryToDeal(SPADES_HOUSE, {}) as unknown as Action;
/** Quick to play out, over many matches. */
const player = levelPlayer(ai, 'easy');

export const referee: Omit<Referee<SpadesState, Action>, 'out' | 'page'> = {
  kinds: ['You bid first', 'You bid last', 'You bid nil', 'Your lead', 'Your lead, spades broken', 'You follow suit', 'You trump in', 'You throw off', 'You take the trick', 'Your nil is broken', 'Another’s nil is made', 'Your side misses its bid', 'Ten bags', 'You deal', 'The game ends'],
  start: (seed) => ({ state: spadesSpec.newGame(seed, firstDealer(spadesSpec.seats)), dealer: firstDealer(spadesSpec.seats) }),
  over: (s) => s.phase === 'over',
  act: (s, rng) => (s.rules.version === undefined ? RULES : s.phase === 'handOver' ? { type: 'next' } : player.act(spadesView(s, s.turn), rng)),
  apply: spadesSpec.apply,
  kindsOf(before, action, after) {
    const out: { kind: string; at: 'before' | 'after' }[] = [];
    if (action === RULES) return out;
    if (action.type === 'bid' && before.turn === YOU) {
      if (before.leader === YOU) out.push({ kind: 'You bid first', at: 'before' });
      if (before.dealer === YOU) out.push({ kind: 'You bid last', at: 'before' });
      if (action.bid === 0) out.push({ kind: 'You bid nil', at: 'after' });
    }
    if (action.type === 'play' && before.turn === YOU) {
      const led = before.trick[0] && suitOf(before.trick[0].card);
      const suit = suitOf(action.card);
      out.push({ kind: !led ? (before.broken ? 'Your lead, spades broken' : 'Your lead') : suit === led ? 'You follow suit' : suit === TRUMP ? 'You trump in' : 'You throw off', at: 'before' });
    }
    if (action.type === 'play' && after.phase === 'play' && after.tricks.length > before.tricks.length && after.leader === YOU) out.push({ kind: 'You take the trick', at: 'after' });
    if (action.type === 'play' && after.bids[YOU] === 0 && before.tricksWon[YOU] === 0 && after.tricksWon[YOU] === 1) out.push({ kind: 'Your nil is broken', at: 'after' });
    if (after.results.length > before.results.length) {
      const r = after.results[after.results.length - 1]!;
      if (([1, 2, 3] as const).some((s) => r.bids[s] === 0 && r.tricks[s] === 0)) out.push({ kind: 'Another’s nil is made', at: 'after' });
      if (!r.teams[0].made) out.push({ kind: 'Your side misses its bid', at: 'after' });
      if (r.teams.some((t) => t.penalty > 0)) out.push({ kind: 'Ten bags', at: 'after' });
    }
    if (action.type === 'next' && after.dealer === YOU) out.push({ kind: 'You deal', at: 'before' });
    if (after.phase === 'over') out.push({ kind: 'The game ends', at: 'after' });
    return out;
  },
  // A trick just won, lying in the middle: the more seats with tricks on their piles, then the more cards in your hand.
  clutter: (s) => (s.phase !== 'play' || s.trick.length > 0 || s.tricks.length === 0 ? 0 : s.tricksWon.filter((n) => n > 0).length * 100 + s.hands[YOU].length),
  label: (before, action, after) => (action === RULES ? `A game to ${after.rules.to}` : action.type === 'bid' ? `${who(before.turn, 'bid')} ${action.bid === 0 ? 'nil' : action.bid}` : action.type === 'play' ? `${who(before.turn, 'play')} ${cardName(action.card)}` : `${who(after.dealer, 'deal')} hand ${after.handIndex + 1}`),
  hand: (s) => s.handIndex + 1,
};
