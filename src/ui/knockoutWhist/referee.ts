// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How Knockout Whist's reference match is chosen (scripts/reference-match.mts): the decision types it must hold, seen from
 * your seat (0), and how crowded a table is. Name every new kind of decision here: the owner signs the game off by
 * tapping through them. It is played with the Dog's Life on one card, which has every decision the game has: its first step
 * is the table's rules.
 */
import ai from '../../ai/knockoutWhist';
import { levelPlayer } from '../../ai/engine/gameAi';
import { cardName, SUIT_NAME, suitOf } from '../../engine/cards';
import { entryToDeal } from '../../engine/houseRules';
import { KNOCKOUT_WHIST_HOUSE, knockoutWhistSpec, knockoutWhistView, seatsAt, spared, through, type Action, type Seat, type KnockoutWhistState } from '../../engine/knockoutWhist';
import { firstDealer } from '../../engine/spec';
import type { Referee } from '../referee';
import { REPLAY_NAMES } from '../replayScene';

const YOU: Seat = 0;
/** The match is the four-seat table's. */
const SEATS = seatsAt(knockoutWhistSpec.seats);
const who = (seat: Seat, bare: string) => `${REPLAY_NAMES[seat]} ${bare}${seat === YOU ? '' : 's'}`;
/** The rules it is played by, which open its log. */
const RULES = entryToDeal(KNOCKOUT_WHIST_HOUSE, { dog: 'card' }) as unknown as Action;
const opens = (a: Action) => a === RULES;
/** Quick to play out, over many matches. */
const player = levelPlayer(ai, 'easy');

export const referee: Omit<Referee<KnockoutWhistState, Action>, 'out' | 'page'> = {
  kinds: ['Your lead', 'You follow suit', 'You trump in', 'You throw off', 'You take the trick', 'You name trump', 'Another names trump', 'A cut for trump', 'You deal', 'Somebody is spared', 'You pass on a dog’s life', 'You play your one card', 'Another passes on a dog’s life', 'Somebody goes out', 'The game ends'],
  start: (seed) => ({ state: knockoutWhistSpec.newGame(seed, firstDealer(knockoutWhistSpec.seats)), dealer: firstDealer(knockoutWhistSpec.seats) }),
  over: (s) => s.phase === 'over',
  act: (s, rng) => (s.rules.dog === 'off' ? RULES : s.phase === 'handOver' ? { type: 'next' } : player.act(knockoutWhistView(s, s.turn), rng)),
  apply: knockoutWhistSpec.apply,
  kindsOf(before, action, after) {
    const out: { kind: string; at: 'before' | 'after' }[] = [];
    if (opens(action)) return out;
    if (action.type === 'knock') out.push(before.turn === YOU ? { kind: 'You pass on a dog’s life', at: 'before' } : { kind: 'Another passes on a dog’s life', at: 'after' });
    if (action.type === 'play' && before.turn === YOU && before.dogs[YOU]) out.push({ kind: 'You play your one card', at: 'before' });
    else if (action.type === 'play' && before.turn === YOU) {
      const led = before.trick[0] && suitOf(before.trick[0].card);
      const suit = suitOf(action.card);
      out.push({ kind: !led ? 'Your lead' : suit === led ? 'You follow suit' : suit === before.trump ? 'You trump in' : 'You throw off', at: 'before' });
    }
    if (action.type === 'play' && after.phase === 'play' && after.tricks.length > before.tricks.length && after.leader === YOU) out.push({ kind: 'You take the trick', at: 'after' });
    if (action.type === 'next') out.push({ kind: after.chooser!.tied.length > 0 ? 'A cut for trump' : after.turn === YOU ? 'You name trump' : 'Another names trump', at: 'after' });
    if (after.phase === 'handOver' && SEATS.some((s) => after.playing[s] && !through(after)[s])) out.push({ kind: 'Somebody goes out', at: 'after' });
    if (after.phase === 'handOver' && SEATS.some((s) => spared(after, s))) out.push({ kind: 'Somebody is spared', at: 'after' });
    if (action.type === 'next' && after.dealer === YOU) out.push({ kind: 'You deal', at: 'before' });
    if (after.phase === 'over') out.push({ kind: 'The game ends', at: 'after' });
    return out;
  },
  // A trick just won, lying in the middle: the more seats with tricks on their piles, then the more cards in your hand.
  clutter: (s) => (s.phase !== 'play' || s.trick.length > 0 || s.tricks.length === 0 ? 0 : s.tricksWon.filter((n) => n > 0).length * 100 + s.hands[YOU].length),
  label: (before, action, after) =>
    opens(action) ? 'The table plays with a dog’s life' : action.type === 'knock' ? who(before.turn, 'pass') : action.type === 'play' ? `${who(before.turn, 'play')} ${cardName(action.card)}` : action.type === 'trump' ? `${who(before.turn, 'name')} ${SUIT_NAME[action.suit]} trump` : `${who(after.dealer, 'deal')} hand ${after.handIndex + 1}`,
  hand: (s) => s.handIndex + 1,
};
