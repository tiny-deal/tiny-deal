/** __Label__, told as events (events/model.ts): what the log and the strip's second line are drawn from. */
import { SEAT_COUNT, SEATS, type Action, type __Name__State } from '../../engine/__name__';
import { signed, verb, type Chip, type EventModel, type LogEvent } from '../events/model';

/** A hand's heading. Say only what the table has shown: never a card another seat holds. */
function heading(s: __Name__State, at: number): LogEvent[] {
  const parts = [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal', ' deals')];
  return [{ kind: 'hand', at, hand: s.handIndex, parts, brief: parts }];
}

function scored(s: __Name__State, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const chips: Chip[] = SEATS.map((seat) => ({ seat, parts: [signed(r.seats[seat].points)], tone: 'result' }));
  for (const seat of s.winners) chips.push({ seat, parts: [verb(seat, 'win the game', 'wins the game')], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const __name__Events: EventModel<__Name__State, Action> = {
  seats: SEAT_COUNT,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(before, action, after, at) {
    if (action.type === 'next') return heading(after, at);
    const hand = before.handIndex;
    const trick = before.tricks.length;
    const out: LogEvent[] = [{ kind: 'play', at, hand, trick, seat: before.turn, card: action.card }];
    const done = after.tricks[trick];
    if (done) out.push({ kind: 'trick', at, hand, trick, leader: done.leader, plays: done.plays, winner: done.winner });
    if (after.results.length > before.results.length) out.push(scored(after, at));
    return out;
  },
};
