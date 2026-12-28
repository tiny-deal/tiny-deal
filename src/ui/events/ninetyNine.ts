// SPDX-License-Identifier: AGPL-3.0-or-later
/** Ninety-Nine, told as events (events/model.ts). A bid is secret until it is declared, revealed or scored. */
import { type Action, type NinetyNineState, type Seat } from '../../engine/ninetyNine';
import { bidResult } from '../ninetyNine/narration';
import { signed, verb, type Chip, type EventModel, type LogEvent, type Part } from './model';

const YOU = 0;

function heading(s: NinetyNineState, at: number): LogEvent[] {
  const trump: Part[] = s.trump === null ? ['no trump'] : [{ suit: s.trump }, ' trump'];
  return [
    { kind: 'hand', at, hand: s.handIndex, parts: [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal · ', ' deals · '), ...trump], brief: [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal', ' deals')] },
    { kind: 'phase', at, hand: s.handIndex, name: 'Bidding' },
  ];
}

function scored(s: NinetyNineState, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const chips: Chip[] = ([0, 1, 2] as Seat[]).map((seat) => {
    const x = r.seats[seat];
    return { seat, parts: [bidResult(x.tricks, x.bid), ' · ', signed(x.points)], tone: 'result' };
  });
  if (s.phase === 'over' && s.winner !== null) chips.push({ seat: s.winner, parts: [verb(s.winner, 'win the game', 'wins the game')], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const ninetyNineEvents: EventModel<NinetyNineState, Action> = {
  seats: 3,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(b, a, af, at) {
    const hand = b.handIndex;
    const seat = b.turn;
    const out: LogEvent[] = [];
    const chip = (who: number | undefined, parts: Part[], tone?: 'mine' | 'hidden' | 'quiet' | 'result') => out.push({ kind: 'chip', at, hand, chip: { seat: who, parts, tone } });
    switch (a.type) {
      case 'bid':
        // Yours you know; anyone else's is three cards face down.
        if (seat === YOU) chip(seat, [`bid ${af.bids[YOU]}`], 'mine');
        else chip(seat, ['bids'], 'hidden');
        if (af.phase === 'declare') out.push({ kind: 'phase', at, hand, name: 'Declarations' });
        // No premium bids at this table: the bids are followed by play.
        else if (af.phase === 'play') out.push({ kind: 'phase', at, hand, name: 'Play' });
        break;
      case 'offer':
        // An offer names trump where the table's premium bids call it, and in records from before 2026-10-24.
        chip(seat, [verb(seat, 'offer', 'offers'), a.declaration === 'reveal' ? ' to reveal' : ' to declare', ...(a.trump === undefined ? [] : [', ' as Part, { suit: a.trump }])]);
        break;
      case 'decline':
        chip(seat, [verb(seat, 'decline', 'declines')]);
        break;
      case 'play': {
        const trick = b.tricks.length;
        out.push({ kind: 'play', at, hand, trick, seat, card: a.card });
        const done = af.tricks[trick];
        if (done) out.push({ kind: 'trick', at, hand, trick, leader: done.leader, plays: done.plays, winner: done.winner });
        break;
      }
      case 'next':
        out.push(...heading(af, at));
        break;
    }
    // The declaration round settles: whoever stands has shown their bid.
    if ((a.type === 'offer' || a.type === 'decline') && af.phase === 'play') {
      if (af.declarer !== null) {
        const trump: Part[] = af.trump === null ? [] : [', ', { suit: af.trump }, ' trump'];
        chip(af.declarer, [af.declaration === 'reveal' ? verb(af.declarer, 'reveal', 'reveals') : verb(af.declarer, 'declare', 'declares'), ` ${af.bids[af.declarer]}`, ...trump], 'result');
      } else chip(undefined, ['Nobody declares'], 'quiet');
      out.push({ kind: 'phase', at, hand, name: 'Play' });
    }
    if (a.type !== 'next' && af.results.length > b.results.length) out.push(scored(af, at));
    return out;
  },
};
