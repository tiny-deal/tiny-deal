// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardName } from '../../engine/cards';
import {
  pointsIn,
  type HeartsState,
  type HeartsTrick,
  type PassDirection,
  type Seat,
} from '../../engine/hearts';
import { seatText } from '../seatText';
import type { ScoreColumn, StripParts } from '../Strip';
import { SEAT_NAME, SEATS, YOU } from './useHearts';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);

const DIRECTION: Record<PassDirection, string> = { left: 'to the left', right: 'to the right', across: 'across', hold: 'nowhere — keep your hand' };

/** Your pass is chosen: the same line whether it is still held here or already at the table. */
export const PASS_CHOSEN = 'Your three are chosen. Waiting on the others…';

/** What just happened, or what is wanted now, in one line. */
export function heartsPrimary(
  game: HeartsState,
  shownTrick: HeartsTrick | null,
  thinking: boolean,
  dealing: boolean,
  picked: number,
  /** Nothing has been dealt yet: the table is waiting on the Dealer. */
  undealt = false,
): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return waitingToDeal(game.dealer);
  if (game.phase === 'over') {
    const w = game.winner!;
    const n = game.results.length;
    return { text: `${does(w, 'win')} on ${game.score[w]}, after ${n} hand${n === 1 ? '' : 's'}.` };
  }
  if (game.phase === 'handOver') {
    const r = game.results[game.results.length - 1]!;
    if (r.shooter !== null) {
      const s = r.shooter;
      const jack = SEATS.find((x) => game.rules.jack && r.seats[x]!.jack);
      const aside = jack !== undefined && jack !== s ? ` ${name(jack)} kept the jack.` : '';
      return { text: `${does(s, 'shoot')} the moon — 26 to everyone else.${aside}` };
    }
    // The strip's score line above this already shows every total, so this
    // says only what the deal itself cost. Two clamped lines is all there is.
    const parts = SEATS.map((s) => `${name(s)} ${r.seats[s]!.points > 0 ? '+' : ''}${r.seats[s]!.points}`);
    const queen = SEATS.find((s) => r.seats[s]!.queen);
    const aside = queen === undefined ? '' : ` ${name(queen)} took the queen.`;
    return { text: `This deal: ${parts.join(' · ')}.${aside}` };
  }
  if (dealing) return { text: `${does(game.dealer, 'deal')}.`, tone: 'quiet' };

  if (game.phase === 'pass') {
    if (game.turn === YOU) {
      const need = 3 - picked;
      if (need === 0) return { text: `Three chosen. Send them ${DIRECTION[game.direction]}, or tap a card to change your mind.`, tone: 'you' };
      return { text: `Choose ${need} more card${need === 1 ? '' : 's'} to pass ${DIRECTION[game.direction]}.`, tone: 'you' };
    }
    return { text: PASS_CHOSEN, tone: 'quiet' };
  }

  if (shownTrick) {
    const winning = shownTrick.plays.find((p) => p.seat === shownTrick.winner)!;
    const points = pointsIn(shownTrick.plays.map((p) => p.card), game.rules);
    const cost =
      points === 0
        ? ' — nothing in it'
        : points < 0
          ? ` — and the jack, ${points}`
          : ` — ${points} point${points === 1 ? '' : 's'}`;
    return { text: `${does(shownTrick.winner, 'take')} it with ${cardName(winning.card)}${cost}.` };
  }

  /*
   * The strip's meta line already carries your penalty and whether hearts are
   * broken, so the status line does not repeat them: it only says what just
   * happened and what is wanted. It has two lines and clamps, and a status
   * that ends in an ellipsis has told you nothing.
   */
  if (game.trick.length > 0) {
    const led = game.trick[0]!;
    const latest = game.trick[game.trick.length - 1]!;
    const lead = `${name(led.seat)} led ${cardName(led.card)}`;
    const follow = latest.seat === led.seat ? '' : `, ${name(latest.seat)} played ${cardName(latest.card)}`;
    if (game.turn === YOU) return { text: `${lead}${follow}. Your play.`, tone: 'you' };
    return { text: `${lead}${follow}. ${does(game.turn, 'are', 'is')} thinking…`, tone: 'quiet' };
  }
  if (game.turn === YOU) {
    return { text: game.tricks.length === 0 ? 'The 2♣ opens. Your lead.' : 'Your lead.', tone: 'you' };
  }
  return { text: thinking ? `${does(game.turn, 'are', 'is')} thinking…` : `${name(game.turn)} to lead.`, tone: 'quiet' };
}

/**
 * Before a room's first hand is dealt, the table is waiting on the Dealer
 * (docs/flows.md: the Dealer). The action slot has the Deal, or who deals;
 * the strip says why nothing is happening.
 */
function waitingToDeal(dealer: Seat): { text: string; tone: 'you' | 'quiet' } {
  return dealer === YOU ? { text: 'You deal first. Tap Deal to start.', tone: 'you' } : { text: `Waiting for ${name(dealer)} to deal.`, tone: 'quiet' };
}

/** The strip's columns, and the rest of the scoreboard. Nothing under a total: the log holds hand points. */
export function heartsStrip(game: HeartsState): StripParts {
  // Between deals, and once the game is over, what the deal just cost each seat sits beside its total.
  const last = game.phase === 'handOver' || game.phase === 'over' ? game.results[game.results.length - 1] : undefined;
  const columns: ScoreColumn[] = SEATS.map((s) => ({ name: name(s), total: game.score[s], delta: last?.seats[s]?.points, me: s === YOU }));
  // The target is as laconic as it gets (the owner: *"as short as 'to 50'"*); the log's rules say lowest wins.
  return { columns, target: [`to ${game.rules.to}`] };
}
