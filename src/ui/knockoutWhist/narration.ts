// SPDX-License-Identifier: AGPL-3.0-or-later
/** What Knockout Whist says of itself: the line a screen reader hears, and the strip's scoreboard. */
import { cardName, SUIT_NAME } from '../../engine/cards';
import { HANDS, placeOf, sizeOf, spared, through, type KnockoutWhistState, type KnockoutWhistTrick, type Seat } from '../../engine/knockoutWhist';
import { seatText } from '../seatText';
import type { StripParts } from '../Strip';
import { SEAT_NAME, seatsOf, YOU, type KnockoutWhistController } from './useKnockoutWhist';

const { name, does } = seatText<Seat>(SEAT_NAME, YOU);

/** *You and Lori*, *You, Lori and Jim*. */
export function listed(seats: readonly Seat[]): string {
  const names = seats.map(name);
  return names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export const cards = (n: number) => `${n} card${n === 1 ? '' : 's'}`;

/** Whether `seat` is out, as far as the table has shown: once the hand that knocked it out has had its last trick swept, or its one card has gone. */
function isOut(game: KnockoutWhistState, seat: Seat, shownTrick: KnockoutWhistTrick | null): boolean {
  if (!game.playing[seat]) return true;
  // A dog's life whose card has gone without a trick: nothing can save it now.
  if (game.dogs[seat] && game.hands[seat].length === 0 && game.tricksWon[seat] === 0 && ![...game.trick, ...(shownTrick?.plays ?? [])].some((p) => p.seat === seat)) return true;
  return (game.phase === 'handOver' || game.phase === 'over') && !shownTrick && !through(game)[seat];
}

export const DOGS_LIFE = 'Dog’s Life';

/** How a seat stands, as far as the table has shown, where it is anything but simply in: out, spared, or on a dog's life until its card is lost or takes a trick. */
export function standing(game: KnockoutWhistState, seat: Seat, shownTrick: KnockoutWhistTrick | null): 'Out' | 'Spared' | typeof DOGS_LIFE | null {
  if (isOut(game, seat, shownTrick)) return 'Out';
  if (game.phase === 'handOver' && !shownTrick && spared(game, seat)) return game.rules.dog === 'card' ? DOGS_LIFE : 'Spared';
  return game.dogs[seat] && !game.tricks.some((t) => t.winner === seat && t !== shownTrick) ? DOGS_LIFE : null;
}

/** Whether a seat on a dog's life has passed, for as long as that trick is on the table. */
export function passed(game: KnockoutWhistState, seat: Seat, shownTrick: KnockoutWhistTrick | null): boolean {
  if (!shownTrick) return game.knocked.includes(seat);
  return game.dogs[seat] && game.hands[seat].length > 0 && !shownTrick.plays.some((p) => p.seat === seat);
}

/** Who acted last in the trick on the table, if anyone has: of those who played and those who passed, the furthest round from its leader. */
function lastToAct(game: KnockoutWhistState): Seat | undefined {
  const round = (s: Seat) => (s - game.leader + game.rules.seats) % game.rules.seats;
  return [...game.trick.map((p) => p.seat), ...game.knocked].sort((a, b) => round(b) - round(a))[0];
}

/** What just happened, or what is wanted now, in one line. */
export function knockoutWhistPrimary({ game, shownTrick, dealing, undealt, knocking }: KnockoutWhistController): { text: string; tone?: 'you' | 'quiet' } {
  if (undealt) return game.dealer === YOU ? { text: 'You deal first. Tap Deal to start.', tone: 'you' } : { text: `Waiting for ${name(game.dealer)} to deal.`, tone: 'quiet' };
  if (shownTrick) return { text: `${does(shownTrick.winner, 'take')} the trick with ${cardName(shownTrick.plays.find((p) => p.seat === shownTrick.winner)!.card)}.` };
  if (game.phase === 'over') return { text: `${does(game.winners[0]!, 'are', 'is')} the last one in, and ${game.winners[0] === YOU ? 'win' : 'wins'} the game.` };
  if (game.phase === 'handOver') {
    const none = seatsOf(game).filter((s) => game.playing[s] && game.tricksWon[s] === 0);
    if (none.length === 0) return { text: 'Everyone took a trick, and stays in.' };
    const be = (who: readonly Seat[]) => (who.length === 1 && who[0] !== YOU ? 'is' : 'are');
    const kept = none.filter((s) => spared(game, s));
    const gone = none.filter((s) => !spared(game, s));
    const said = [
      ...(gone.length > 0 ? [`${listed(gone)} ${be(gone)} out, with no tricks.`] : []),
      ...(kept.length > 0 ? [`${listed(kept)} took no tricks, and ${be(kept)} ${game.rules.dog === 'card' ? 'on a dog’s life: one card next hand' : 'spared: nobody goes out on the first hand'}.`] : []),
    ];
    return { text: said.join(' ') };
  }
  if (dealing) return { text: `${does(game.dealer, 'deal')} ${cards(sizeOf(game.handIndex))} each${game.dogs.includes(true) ? `, and one to ${listed(seatsOf(game).filter((s) => game.dogs[s]))}` : ''}.`, tone: 'quiet' };
  if (game.phase === 'trump') return game.turn === YOU ? { text: 'You took the most tricks: name trump.', tone: 'you' } : { text: `${does(game.turn, 'are', 'is')} naming trump…`, tone: 'quiet' };
  const latest = game.trick[game.trick.length - 1];
  const knocker = game.knocked[game.knocked.length - 1];
  const before = knocker !== undefined && knocker === lastToAct(game) ? `${does(knocker, 'pass', 'passes')}. ` : latest ? `${name(latest.seat)} played ${cardName(latest.card)}. ` : game.tricks.length === 0 ? `Trump is ${SUIT_NAME[game.trump!]}. ` : '';
  if (knocking) return { text: `${before}Play your one card, or pass and keep it.`, tone: 'you' };
  if (game.turn === YOU) return { text: `${before}${latest ? 'Your play.' : 'Your lead.'}`, tone: 'you' };
  return { text: `${before}${does(game.turn, 'are', 'is')} thinking…`, tone: 'quiet' };
}

const PLACE = ['1st', '2nd', '3rd', '4th', '5th', '6th'];

/**
 * The strip's columns: who is in, and who is out and where that leaves them, as far as the table has shown (rule 3). The
 * order of knockout is all the score this game has; the tricks of the hand lie on the table. On a dog's life you are in,
 * by one card, and *Out* once it is lost: its place waits for the hand's end, since others may go out with you.
 */
export function knockoutWhistStrip(game: KnockoutWhistState, { shownTrick, undealt }: KnockoutWhistController): StripParts {
  return {
    columns: seatsOf(game).map((s) => {
      const out = !undealt && isOut(game, s, shownTrick);
      const scored = (game.phase === 'handOver' || game.phase === 'over') && !shownTrick;
      const ended = game.phase === 'over' && scored;
      // Five and six columns have no room for it: the chip on the card says it.
      const dog = game.rules.seats === 4 && !undealt && standing(game, s, shownTrick) === DOGS_LIFE;
      return { name: name(s), total: out && game.playing[s] && !scored ? 'Out' : out || ended ? PLACE[placeOf(game, s) - 1] : 'In', under: dog ? '1 card' : '', me: s === YOU, out };
    }),
    target: [cards(sizeOf(game.handIndex)), `${game.handIndex + 1}/${HANDS}`],
  };
}
