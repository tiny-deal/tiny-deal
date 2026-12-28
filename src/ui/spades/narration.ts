// SPDX-License-Identifier: AGPL-3.0-or-later
/** What Spades says of itself: the line a screen reader hears, a bid's chip, and the strip's scoreboard. */
import { cardName } from '../../engine/cards';
import { type Seat, type SpadesState, type Team, type TeamResult } from '../../engine/spades';
import { seatText } from '../seatText';
import { signed, type StripParts } from '../Strip';
import { SEAT_NAME, YOU, type SpadesController } from './useSpades';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);
const TEAMS = [0, 1] as const;

/** A side by its players, as the felt names them: yours first, then the other. */
export const teamName = (team: Team, joiner = ' & '): string => `${name(team)}${joiner}${name((team + 2) as Seat)}`;

/** A bid as it is said. */
export const bidWord = (bid: number): string => (bid === 0 ? 'Nil' : String(bid));

/** How a side did against its contract. */
const told = (r: TeamResult) => (r.bid === 0 ? '' : r.made ? ` made ${r.bid}` : ` took ${r.tricks} of ${r.bid}`);

/** What just happened, or what is wanted now, in one line. */
export function spadesPrimary({ game, shownTrick, dealing, undealt }: SpadesController): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return game.dealer === YOU ? { text: 'You deal first. Tap Deal to start.', tone: 'you' } : { text: `Waiting for ${name(game.dealer)} to deal.`, tone: 'quiet' };
  if (game.phase === 'over') return { text: `${teamName(game.winners[0] === 0 ? 0 : 1, ' and ')} win the game, ${Math.max(...game.score)} to ${Math.min(...game.score)}.` };
  if (game.phase === 'handOver') {
    const r = game.results[game.results.length - 1]!;
    return { text: `${TEAMS.map((t) => `${teamName(t, ' and ')}${told(r.teams[t])}: ${signed(r.teams[t].points)}`).join(' · ')}.` };
  }
  if (dealing) return { text: `${does(game.dealer, 'deal')}.`, tone: 'quiet' };
  if (game.phase === 'bid') {
    const partner = game.bids[2];
    if (game.turn === YOU) return { text: `Your bid: how many tricks will you take?${partner === null ? '' : ` ${name(2)} bid ${bidWord(partner)}.`}`, tone: 'you' };
    return { text: `${does(game.turn, 'are', 'is')} bidding…`, tone: 'quiet' };
  }
  if (shownTrick) return { text: `${does(shownTrick.winner, 'take')} the trick with ${cardName(shownTrick.plays.find((p) => p.seat === shownTrick.winner)!.card)}.` };
  const latest = game.trick[game.trick.length - 1];
  const played = latest ? `${name(latest.seat)} played ${cardName(latest.card)}. ` : '';
  if (game.turn === YOU) return { text: `${played}${latest ? 'Your play.' : 'Your lead.'}`, tone: 'you' };
  return { text: `${played}${does(game.turn, 'are', 'is')} thinking…`, tone: 'quiet' };
}

/** Bags so far, a hair clear of the score they sit beside; nothing for none. */
const bags = (n: number) => (n === 0 ? '' : `\u00a0${n} bag${n === 1 ? '' : 's'}`);

/** The strip's columns, a side each, its bags beside its score; between hands, what the hand just gave is there instead. */
export function spadesStrip(game: SpadesState): StripParts {
  const last = game.phase === 'handOver' || game.phase === 'over' ? game.results[game.results.length - 1] : undefined;
  return {
    columns: TEAMS.map((t) => ({ name: teamName(t), total: game.score[t], delta: last?.teams[t].points, under: bags(game.bags[t]), me: t === 0 })),
    target: [`to ${game.rules.to}`],
  };
}
