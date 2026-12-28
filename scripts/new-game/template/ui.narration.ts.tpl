/** What __Label__ says of itself: the line a screen reader hears, and the strip's scoreboard. */
import { cardName } from '../../engine/cards';
import { SEATS, type Seat, type __Name__State } from '../../engine/__name__';
import { seatText } from '../seatText';
import type { StripParts } from '../Strip';
import { SEAT_NAME, YOU, type __Name__Controller } from './use__Name__';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);

/** What just happened, or what is wanted now, in one line. */
export function __name__Primary({ game, shownTrick, dealing, undealt }: __Name__Controller): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return game.dealer === YOU ? { text: 'You deal first. Tap Deal to start.', tone: 'you' } : { text: `Waiting for ${name(game.dealer)} to deal.`, tone: 'quiet' };
  if (game.phase === 'over') {
    const on = Math.max(...game.score);
    if (game.winners.length === 1) return { text: `${does(game.winners[0]!, 'win')} the game on ${on}.` };
    return { text: `${game.winners.map(name).join(' and ')} share the win on ${on}.` };
  }
  if (game.phase === 'handOver') return { text: `This hand: ${SEATS.map((s) => `${name(s)} ${game.results[game.results.length - 1]!.seats[s].points}`).join(' · ')}.` };
  if (dealing) return { text: `${does(game.dealer, 'deal')}.`, tone: 'quiet' };
  if (shownTrick) return { text: `${does(shownTrick.winner, 'take')} the trick with ${cardName(shownTrick.plays.find((p) => p.seat === shownTrick.winner)!.card)}.` };
  const latest = game.trick[game.trick.length - 1];
  const played = latest ? `${name(latest.seat)} played ${cardName(latest.card)}. ` : '';
  if (game.turn === YOU) return { text: `${played}${latest ? 'Your play.' : 'Your lead.'}`, tone: 'you' };
  return { text: `${played}${does(game.turn, 'are', 'is')} thinking…`, tone: 'quiet' };
}

/** The strip's columns; between hands, what the hand just gave sits beside each total. */
export function __name__Strip(game: __Name__State): StripParts {
  const last = game.phase === 'play' ? undefined : game.results[game.results.length - 1];
  return { columns: SEATS.map((s) => ({ name: name(s), total: game.score[s], delta: last?.seats[s].points, me: s === YOU })), target: [`to ${game.rules.to}`] };
}
