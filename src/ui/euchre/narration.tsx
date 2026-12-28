// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardName, SUIT_SYMBOL, suitOf } from '../../engine/cards';
import { GAME_TO, type EuchreState, type EuchreTrick, type Seat } from '../../engine/euchre';
import { seatText } from '../seatText';
import type { ScoreColumn, StripParts } from '../Strip';
import { SEAT_NAME, YOU } from './useEuchre';

const { name, does, verb } = seatText<Seat>(SEAT_NAME, YOU);

/** A team by its players, as the felt names them: yours first, then the other. */
export function teamName(team: 0 | 1, joiner = ' & '): string {
  return team === 0 ? `You${joiner}${SEAT_NAME[2]}` : `${SEAT_NAME[1]}${joiner}${SEAT_NAME[3]}`;
}

/**
 * How the maker made trump: ordered the upcard into the Dealer's hand, or
 * (the Dealer themself) picked it up, in round one; or called a suit in
 * round two.
 */
export function howMade(game: EuchreState): 'ordered' | 'pickedUp' | 'called' {
  if (game.bids.find((b) => b.seat === game.maker && b.action !== 'pass')?.action !== 'orderUp') return 'called';
  return game.maker === game.dealer ? 'pickedUp' : 'ordered';
}

/** What just happened, in one line. */
export function euchrePrimary(
  game: EuchreState,
  shownTrick: EuchreTrick | null,
  thinking: boolean,
  dealing: boolean,
  /** Nothing has been dealt yet: the table is waiting on the Dealer. */
  undealt = false,
): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return waitingToDeal(game.dealer);
  if (game.phase === 'over') return { text: `${teamName(game.winner === 0 ? 0 : 1, ' and ')} win the game.` };
  if (game.phase === 'handOver') {
    const r = game.results[game.results.length - 1]!;
    const pts = Math.max(...r.points);
    const makersUs = r.maker % 2 === 0;
    if (r.laidDown) return { text: `${name(r.maker)} laid down a loner in ${SUIT_SYMBOL[r.trump]}: all five, nothing to play. ${teamName(r.maker % 2 === 0 ? 0 : 1, ' and ')} score 4.` };
    const who = `${name(r.maker)} made ${SUIT_SYMBOL[r.trump]}${r.alone ? ' on a loner' : ''}`;
    if (r.euchred) return { text: `${who} and took ${r.tricks[r.maker % 2]} of 5: euchred. ${teamName(makersUs ? 1 : 0, ' and ')} score ${pts}.` };
    return { text: `${who} and took ${r.tricks[r.maker % 2]} of 5. ${teamName(makersUs ? 0 : 1, ' and ')} score ${pts}.` };
  }
  if (shownTrick) {
    const winning = shownTrick.plays.find((p) => p.seat === shownTrick.winner)!;
    return { text: `${does(shownTrick.winner, 'take')} the trick with ${cardName(winning.card)}.` };
  }
  if (dealing) return { text: `${does(game.dealer, 'deal')}.`, tone: 'quiet' };
  const last = game.bids[game.bids.length - 1];
  if (game.phase === 'bid1' || game.phase === 'bid2') {
    if (game.turn === YOU) {
      if (game.phase === 'bid1') return { text: `${name(game.dealer)} turned ${cardName(game.upcard)}. Order it up, or pass?`, tone: 'you' };
      return { text: game.dealer === YOU ? 'Everyone passed twice: you must name a suit.' : 'Name a suit, or pass.', tone: 'you' };
    }
    if (last) return { text: bidSentence(game, last) + ` ${does(game.turn, 'are', 'is')} deciding…`, tone: 'quiet' };
    return { text: `${name(game.dealer)} turned ${cardName(game.upcard)}. ${does(game.turn, 'are', 'is')} deciding…`, tone: 'quiet' };
  }
  if (game.phase === 'discard') {
    if (game.turn === YOU) return { text: `You picked up ${cardName(game.upcard)}. Discard one card.`, tone: 'you' };
    return { text: `${does(game.dealer, 'pick')} up ${cardName(game.upcard)} and ${verb(game.dealer, 'discard')}…`, tone: 'quiet' };
  }
  // Play
  if (game.trick.length > 0) {
    const led = game.trick[0]!;
    const latest = game.trick[game.trick.length - 1]!;
    const lead = `${name(led.seat)} led ${cardName(led.card)}`;
    const follow = latest.seat === led.seat ? '' : `, ${name(latest.seat)} played ${cardName(latest.card)}`;
    if (game.turn === YOU) return { text: `${lead}${follow}. Your play.`, tone: 'you' };
    return { text: `${lead}${follow}. ${does(game.turn, 'are', 'is')} thinking…`, tone: 'quiet' };
  }
  if (game.turn === YOU) return { text: game.tricks.length === 0 ? `${SUIT_SYMBOL[game.trump!]} is trump. Your lead.` : 'Your lead.', tone: 'you' };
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

function bidSentence(game: EuchreState, b: EuchreState['bids'][number]): string {
  if (b.action === 'pass') return `${name(b.seat)} passed.`;
  if (b.action === 'orderUp') return `${name(b.seat)} ${b.seat === game.dealer ? 'picked it up' : 'ordered it up'}${b.alone ? ' and called a loner' : ''}.`;
  return `${name(b.seat)} named ${SUIT_SYMBOL[b.suit!]}${b.alone ? ' and called a loner' : ''}.`;
}

/** The bidding story of this hand, as a sentence fragment list. */
export function euchreBidStory(game: EuchreState): string {
  const parts: string[] = [`${name(game.dealer)} dealt`, `turned ${cardName(game.upcard)}`];
  let passes = 0;
  for (const b of game.bids) {
    if (b.action === 'pass') {
      passes++;
      parts.push(`${name(b.seat)} passed`);
      if (b.round === 1 && passes === 4) parts.push('turned down');
    } else if (b.action === 'orderUp') {
      parts.push(`${name(b.seat)} ${b.seat === game.dealer ? 'picked it up' : 'ordered it up'}${b.alone ? ' and called a loner' : ''}`);
    } else {
      parts.push(`${name(b.seat)} named ${SUIT_SYMBOL[b.suit!]}${b.alone ? ' and called a loner' : ''}`);
    }
  }
  if (game.maker !== null && game.trump === suitOf(game.upcard) && game.sittingOut !== game.dealer && game.phase !== 'discard' && game.phase !== 'bid1') {
    parts.push(`${name(game.dealer)} discarded`);
  }
  return parts.join(' · ');
}

const TARGET = [`to ${GAME_TO}`];

/**
 * The strip's columns, a team each, and the rest of the scoreboard. Each
 * seat's tricks this hand are on its pile, and the maker's chip says trump.
 */
export function euchreStrip(game: EuchreState): StripParts {
  // At a hand's end, and the game's, what that hand gave each team.
  const last = game.phase === 'handOver' || game.phase === 'over' ? game.results[game.results.length - 1] : undefined;
  const columns: ScoreColumn[] = ([0, 1] as const).map((t) => ({ name: teamName(t), total: game.score[t], delta: last?.points[t], me: t === 0 }));
  return { columns, target: TARGET };
}
