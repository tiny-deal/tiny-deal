// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardName } from '../../engine/cards';
import { forbiddenBid, handSizes, tricksAlwaysPay, type OhShtState, type OhShtTrick, type Seat } from '../../engine/ohSht';
import { seatText } from '../seatText';
import { signed, type ScoreColumn, type StripParts } from '../Strip';
import { SEAT_NAME, seatsOf, YOU } from './useOhSht';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);

/** "You", "You and Lori", "You, Lori and Jim". */
function listed(seats: readonly Seat[]): string {
  const names = seats.map(name);
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What just happened, or what is wanted now, in one line. */
export function ohShtPrimary(
  game: OhShtState,
  shownTrick: OhShtTrick | null,
  thinking: boolean,
  dealing: boolean,
  /** Nothing has been dealt yet: the table is waiting on the Dealer. */
  undealt = false,
): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return game.dealer === YOU ? { text: 'You deal first. Tap Deal to start.', tone: 'you' } : { text: `Waiting for ${name(game.dealer)} to deal.`, tone: 'quiet' };
  if (game.phase === 'over') {
    const w = game.winners;
    const on = game.score[w[0]!];
    if (w.length === 1) return { text: `${does(w[0]!, 'win')} the game on ${on}.` };
    return { text: `${listed(w)} share the win on ${on}.` };
  }
  if (game.phase === 'handOver') {
    const r = game.results[game.results.length - 1]!;
    const made = seatsOf(game).filter((s) => r.seats[s].made);
    const missed = seatsOf(game).filter((s) => !r.seats[s].made);
    if (made.length === 0) return { text: 'Nobody made their bid.' };
    if (missed.length === 0) return { text: 'Everybody made their bid.' };
    return { text: `Made it: ${listed(made)} · missed: ${listed(missed)}.` };
  }
  if (dealing) return { text: `${does(game.dealer, 'deal')} ${plural(game.size, 'card')} each.`, tone: 'quiet' };

  if (game.phase === 'bid') {
    const said = game.bids.filter((b) => b !== null);
    const total = said.reduce<number>((t, b) => t + (b ?? 0), 0);
    const of = plural(game.size, 'trick');
    if (game.turn === YOU) {
      if (said.length === 0) return { text: `Your bid, first: how many of the ${of} will you take?`, tone: 'you' };
      if (game.dealer === YOU) {
        const no = forbiddenBid(game);
        return { text: `Your bid, last: ${total} bid of ${game.size}${no === null ? '' : `, so not ${no}`}.`, tone: 'you' };
      }
      return { text: `Your bid: ${total} bid so far, of ${game.size}.`, tone: 'you' };
    }
    return { text: `${does(game.turn, 'are', 'is')} bidding… ${total} bid so far, of ${game.size}.`, tone: 'quiet' };
  }

  if (shownTrick) {
    const winning = shownTrick.plays.find((p) => p.seat === shownTrick.winner)!;
    return { text: `${does(shownTrick.winner, 'take')} the trick with ${cardName(winning.card)}.` };
  }

  // Play
  const need = (game.bids[YOU] ?? 0) - game.tricksWon[YOU];
  const missed = need < 0 || need > game.hands[YOU].length;
  const mine = missed && tricksAlwaysPay(game.rules) ? 'Bid missed: each trick still scores 1.' : need > 0 ? `You need ${need} more.` : need === 0 ? 'You have your bid: take no more.' : `You are over by ${-need}.`;
  if (game.trick.length > 0) {
    const led = game.trick[0]!;
    const latest = game.trick[game.trick.length - 1]!;
    const lead = `${name(led.seat)} led ${cardName(led.card)}`;
    const follow = latest.seat === led.seat ? '' : `, ${name(latest.seat)} played ${cardName(latest.card)}`;
    if (game.turn === YOU) return { text: `${lead}${follow}. ${mine}`, tone: 'you' };
    return { text: `${lead}${follow}. ${does(game.turn, 'are', 'is')} thinking…`, tone: 'quiet' };
  }
  if (game.turn === YOU) return { text: `Your lead. ${mine}`, tone: 'you' };
  return { text: thinking ? `${does(game.turn, 'are', 'is')} thinking…` : `${name(game.turn)} to lead.`, tone: 'quiet' };
}

/** A bid's result, on its chip at the hand's end: *Made 2* when the tricks hit it exactly, *1 / 2* when they missed it either way. */
export function bidOutcome(bid: number, tricks: number): { text: string; title: string } {
  return tricks === bid ? { text: `Made ${bid}`, title: `Made the bid of ${bid}` } : { text: `${tricks} / ${bid}`, title: `${tricks} tricks of a bid of ${bid}: missed` };
}

/**
 * The strip's columns, and the rest of the scoreboard: in the gutter, the hand's size and how far through the
 * game it is. Bids and tricks are on the felt, on each seat's bid chip.
 */
export function ohShtStrip(game: OhShtState): StripParts {
  // At a hand's end, and the game's, what that hand gave each seat.
  const last = game.phase === 'handOver' || game.phase === 'over' ? game.results[game.results.length - 1] : undefined;
  // Under each total, not beside it: five columns of a three-digit total and its +20 are wider than a phone's strip
  // (the Max Clutter board, 2026-10-20). Given on every column all game, so the strip never changes height.
  const columns: ScoreColumn[] = seatsOf(game).map((s) => ({ name: name(s), total: game.score[s], under: last ? signed(last.seats[s].points) : '', me: s === YOU }));
  return { columns, target: [plural(game.size, 'card'), `${game.handIndex + 1}/${handSizes(game.rules.seats).length}`] };
}
