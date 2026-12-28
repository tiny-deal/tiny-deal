// SPDX-License-Identifier: AGPL-3.0-or-later
/** Knockout Whist, told as events (events/model.ts): what the log and the strip's second line are drawn from. */
import { SEAT_COUNT, seatsAt, sizeOf, type Action, type KnockoutWhistState } from '../../engine/knockoutWhist';
import { verb, type Chip, type EventModel, type LogEvent, type Part } from '../events/model';

/** A hand's heading: who deals how many, the first hand's turned trump, and, where it was tied, who won the cut to name it. */
function heading(s: KnockoutWhistState, at: number): LogEvent[] {
  const size = sizeOf(s.handIndex);
  const deals: Part[] = [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal ', ' deals '), `${size} card${size === 1 ? '' : 's'}`];
  const out: LogEvent[] = [{ kind: 'hand', at, hand: s.handIndex, parts: s.trump ? [...deals, ' · ', { suit: s.trump }, ' trump'] : deals, brief: deals }];
  for (const seat of seatsAt(s.rules.seats)) if (s.dogs[seat]) out.push({ kind: 'chip', at, hand: s.handIndex, chip: { seat, parts: [verb(seat, 'have one card, on a dog’s life', 'has one card, on a dog’s life')], tone: 'quiet' } });
  if (s.chooser?.tied.length) out.push({ kind: 'chip', at, hand: s.handIndex, chip: { seat: s.chooser.seat, parts: [verb(s.chooser.seat, 'win the cut', 'wins the cut')], tone: 'quiet' } });
  return out;
}

function scored(s: KnockoutWhistState, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const chips: Chip[] = seatsAt(s.rules.seats).flatMap((seat): Chip[] => {
    const n = r.tricks[seat];
    return n === null ? [] : [{ seat, parts: [n === 0 ? (r.spared.includes(seat) ? 'spared' : 'out') : `${n} trick${n === 1 ? '' : 's'}`], tone: 'result' }];
  });
  for (const seat of s.winners) chips.push({ seat, parts: [verb(seat, 'win the game', 'wins the game')], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const knockoutWhistEvents: EventModel<KnockoutWhistState, Action> = {
  seats: SEAT_COUNT,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(before, action, after, at) {
    if (action.type === 'next') return heading(after, at);
    const hand = before.handIndex;
    if (action.type === 'trump') return [{ kind: 'chip', at, hand, chip: { seat: before.turn, parts: [{ suit: action.suit }, ' trump'] } }];
    const trick = before.tricks.length;
    const out: LogEvent[] = [
      action.type === 'knock' ? { kind: 'chip', at, hand, chip: { seat: before.turn, parts: [verb(before.turn, 'pass', 'passes')], tone: 'quiet' }, line2Only: true } : { kind: 'play', at, hand, trick, seat: before.turn, card: action.card },
    ];
    const done = after.tricks[trick];
    if (done) out.push({ kind: 'trick', at, hand, trick, leader: done.leader, plays: done.plays, winner: done.winner });
    if (after.results.length > before.results.length) out.push(scored(after, at));
    return out;
  },
};
