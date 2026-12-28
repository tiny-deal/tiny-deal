// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardName } from '../../engine/cards';
import { GAME_TO, type Seat, type SchnapsenState, type Trick } from '../../engine/schnapsen';
import { seatText } from '../seatText';
import type { ScoreColumn, StripParts } from '../Strip';
import { SEAT_NAME, YOU } from './useSchnapsen';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);

/** What just happened, in one line. */
export function schnapsenPrimary(
  game: SchnapsenState,
  shownTrick: Trick | null,
  thinking: boolean,
  dealing: boolean,
  /** Nothing has been dealt yet: the table is waiting on the Dealer. */
  undealt = false,
): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return waitingToDeal(game.dealer);
  if (game.phase === 'over') return { text: game.winner === YOU ? 'You win the match.' : 'Opponent wins the match.' };
  if (game.phase === 'handOver') {
    const r = game.results[game.results.length - 1]!;
    const won = r.winner === YOU;
    if (r.closerFailed) {
      return { text: `${name(r.closedBy!)} closed the talon and fell short with ${r.points[r.closedBy!]}. ${won ? 'You score' : 'Opponent scores'} ${r.gamePoints[r.winner]}.` };
    }
    return { text: `${does(r.winner, 'reach', 'reaches')} ${r.points[r.winner]}. ${won ? 'You score' : 'Opponent scores'} ${r.gamePoints[r.winner]}.` };
  }
  if (shownTrick) {
    return { text: `${does(shownTrick.winner, 'take')} the trick.` };
  }
  if (dealing) return { text: `${does(game.dealer, 'deal')}.`, tone: 'quiet' };
  if (game.trick.length > 0) {
    const led = game.trick[0]!;
    const leader = game.leader;
    if (game.turn === YOU) return { text: `${name(leader)} led ${cardName(led)}. Your play.`, tone: 'you' };
    return { text: `${name(leader)} led ${cardName(led)}. ${does(game.turn, 'are', 'is')} thinking…`, tone: 'quiet' };
  }
  if (game.turn === YOU) return { text: 'Your lead.', tone: 'you' };
  return { text: thinking ? `${does(game.turn, 'are', 'is')} thinking…` : `${name(game.turn)} to lead.`, tone: 'quiet' };
}

function waitingToDeal(dealer: Seat): { text: string; tone: 'you' | 'quiet' } {
  return dealer === YOU ? { text: 'You deal first. Tap Deal to start.', tone: 'you' } : { text: `Waiting for ${name(dealer)} to deal.`, tone: 'quiet' };
}

const TARGET = [`to ${GAME_TO}`];

/**
 * The strip's columns, game points to 7. This hand's card points toward 66
 * are shown nowhere: real Schnapsen expects you to keep them in your head
 * (the owner agreed, 2026-10-05; a *Claim 66* waits on the Schnapsen review).
 */
export function schnapsenStrip(game: SchnapsenState): StripParts {
  // At a hand's end, and the game's, the game points that hand gave.
  const last = game.phase === 'handOver' || game.phase === 'over' ? game.results[game.results.length - 1] : undefined;
  const columns: ScoreColumn[] = ([YOU, 1 - YOU] as Seat[]).map((s) => ({ name: name(s), total: game.score[s], delta: last?.gamePoints[s], me: s === YOU }));
  return { columns, target: TARGET };
}

export { GAME_TO };
