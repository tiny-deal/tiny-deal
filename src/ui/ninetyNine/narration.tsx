// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardName } from '../../engine/cards';
import { GAME_TO, type NinetyNineState, type NinetyNineTrick, type Seat } from '../../engine/ninetyNine';
import { seatText } from '../seatText';
import type { ScoreColumn, StripParts } from '../Strip';
import { SEAT_NAME, YOU } from './useNinetyNine';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);

/** What just happened, or what is wanted now, in one line. */
/** What the premium asks of you, whoever's answer the engine is taking. */
export const premiumAsk = (game: NinetyNineState) =>
  ({ text: `Declare for 30, reveal for 60, or pass? ${game.rules.premium === 'calls' ? 'The bid that stands calls trump.' : 'Everyone answers at once.'}`, tone: 'you' }) as const;

export function ninetyNinePrimary(
  game: NinetyNineState,
  shownTrick: NinetyNineTrick | null,
  thinking: boolean,
  dealing: boolean,
  picked: number,
  /** Nothing has been dealt yet: the table is waiting on the Dealer. */
  undealt = false,
): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return waitingToDeal(game.dealer);
  if (game.phase === 'over') {
    const w = game.winner!;
    return { text: `${does(w, 'win')} the game on ${game.score[w]}.` };
  }
  if (game.phase === 'handOver') {
    const r = game.results[game.results.length - 1]!;
    const parts = ([0, 1, 2] as Seat[]).map((s) => {
      const x = r.seats[s];
      return `${name(s)}: ${bidResult(x.tricks, x.bid)}${x.made ? ` for ${x.points}` : ''}`;
    });
    return { text: `${parts.join(' · ')}.` };
  }
  if (dealing) return { text: `${does(game.dealer, 'deal')}.`, tone: 'quiet' };

  if (game.phase === 'bid') {
    if (game.turn === YOU) {
      const need = 3 - picked;
      if (need === 0) return { text: 'Three set aside. Confirm the bid, or tap a card to change it.', tone: 'you' };
      return {
        text: `Set ${need} more card${need === 1 ? '' : 's'} aside. Their suits are your bid: ♦0 ♠1 ♥2 ♣3.`,
        tone: 'you',
      };
    }
    return { text: `${does(game.turn, 'are', 'is')} choosing three cards…`, tone: 'quiet' };
  }

  if (game.phase === 'declare') {
    // Everyone answers at once (the owner's ruling, 2026-10-16): nobody hears another's answer until all are in.
    const mine = game.offers.find((o) => o.seat === YOU);
    if (game.turn === YOU) return premiumAsk(game);
    const said = mine ? `You ${mine.declaration === null ? 'passed' : mine.declaration === 'reveal' ? 'revealed' : 'declared'}. ` : '';
    return { text: `${said}Waiting for everyone's answer…`, tone: 'quiet' };
  }

  if (shownTrick) {
    const winning = shownTrick.plays.find((p) => p.seat === shownTrick.winner)!;
    return { text: `${does(shownTrick.winner, 'take')} the trick with ${cardName(winning.card)}.` };
  }

  // Play
  const need = (game.bids[YOU] ?? 0) - game.tricksWon[YOU];
  const left = game.hands[YOU].length;
  const mine = `You need ${need} more from ${left}.`;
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

/**
 * Before a room's first hand is dealt, the table is waiting on the Dealer
 * (docs/flows.md: the Dealer). The action slot has the Deal, or who deals;
 * the strip says why nothing is happening.
 */
function waitingToDeal(dealer: Seat): { text: string; tone: 'you' | 'quiet' } {
  return dealer === YOU ? { text: 'You deal first. Tap Deal to start.', tone: 'you' } : { text: `Waiting for ${name(dealer)} to deal.`, tone: 'quiet' };
}

/**
 * A bid's result, the one way the app says it (the owner, 2026-10-03):
 * *Made 4* when the tricks hit the bid exactly, *5 / 4* (tricks over bid)
 * when they missed it either way.
 */
export function bidResult(tricks: number, bid: number): string {
  return tricks === bid ? `Made ${bid}` : `${tricks} / ${bid}`;
}

const TARGET = [`to ${GAME_TO}`];

/**
 * The strip's columns, and the rest of the scoreboard. Each seat's tricks so
 * far, over its bid where you know it, are on its pile; its result at the
 * hand's end is on its bid cards.
 */
export function ninetyNineStrip(game: NinetyNineState): StripParts {
  // At a hand's end, and the game's, what that hand gave each seat.
  const last = game.phase === 'handOver' || game.phase === 'over' ? game.results[game.results.length - 1] : undefined;
  const columns: ScoreColumn[] = ([0, 1, 2] as Seat[]).map((s) => ({ name: name(s), total: game.score[s], delta: last?.seats[s].points, me: s === YOU }));
  return { columns, target: TARGET };
}
