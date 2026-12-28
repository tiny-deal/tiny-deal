// SPDX-License-Identifier: AGPL-3.0-or-later
import { HANDS_TO_WIN, bothOwe, type OceansState, type Seat } from '../../engine/oceans';
import { rowCaption } from '../../engine/poker';
import { seatText } from '../seatText';
import type { ScoreColumn, StripParts } from '../Strip';
import { SEAT_NAME, YOU } from './useOceans';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);

/** What is happening, in one line (the strip announces it to a screen reader). */
export function oceansPrimary(game: OceansState, thinking: boolean, dealing: boolean, undealt = false): { text: string; tone?: 'you' | 'quiet' } {
  const waitingOnYou = bothOwe(game.phase) && !game.ready[YOU];
  if (undealt || (game.phase === 'handOver' && game.results.length === 0))
    return waitingOnYou ? { text: 'Tap Flip when you are ready.', tone: 'you' } : { text: `Waiting for ${name((1 - YOU) as Seat)} to be ready.`, tone: 'quiet' };
  if (game.phase === 'over') return { text: game.winner === null ? 'Both decks are out, and it is a draw.' : game.winner === YOU ? 'You win the game.' : `${name(game.winner)} wins the game.` };
  if (game.phase === 'handOver') {
    const r = game.results[game.results.length - 1]!;
    if (r.winner === null) return { text: 'Both decks are out.' };
    const made = rowCaption(r.rows[r.winner], r.rows[(1 - r.winner) as Seat], game.rules.wild);
    return { text: `${does(r.winner, 'win')} the hand${made ? ` with ${made.replace(/^./, (x) => x.toLowerCase())}` : ''}.` };
  }
  if (game.phase === 'flip') return waitingOnYou ? { text: 'The rows are level: tap Flip when you are ready.', tone: 'you' } : { text: `The rows are level. Waiting for ${name((1 - YOU) as Seat)}.`, tone: 'quiet' };
  if (dealing) return { text: 'The first cards are turned up.', tone: 'quiet' };
  if (game.turn === YOU) return { text: 'You are behind: draw, or fold.', tone: 'you' };
  return { text: thinking ? `${does(game.turn, 'are', 'is')} thinking…` : `${does(game.turn, 'are', 'is')} behind.`, tone: 'quiet' };
}

/**
 * How the last hand ended, for the middle of the felt: what happened, and only once the game is over, who won it. Who
 * won a hand is the strip's to show (its +1), not the felt's to say (the owner, 2026-12-21).
 */
export function handEnd(game: OceansState): { what: string; who: string | null } | null {
  const r = game.results[game.results.length - 1];
  if (!r) return null;
  const over = game.phase === 'over';
  const who = !over ? null : game.winner === null ? 'Nobody wins the game' : `${does(game.winner, 'win')} the game`;
  if (r.winner === null) return { what: 'Both decks are out', who };
  const loser = (1 - r.winner) as Seat;
  const what = r.end === 'conceded' ? does(loser, 'fold') : does(loser, 'are', 'is') + ' out of cards';
  return { what, who };
}

const TARGET = [`to ${HANDS_TO_WIN}`];

/** The strip's columns: hands won, to six. */
export function oceansStrip(game: OceansState): StripParts {
  const last = game.phase === 'handOver' || game.phase === 'over' ? game.results[game.results.length - 1] : undefined;
  const columns: ScoreColumn[] = ([YOU, 1 - YOU] as Seat[]).map((s) => ({
    name: name(s),
    total: game.score[s],
    delta: last ? (last.winner === s ? 1 : 0) : undefined,
    me: s === YOU,
  }));
  return { columns, target: TARGET };
}
