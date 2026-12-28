// SPDX-License-Identifier: AGPL-3.0-or-later
/** Euchre, told as events (events/model.ts). */
import { suitOf } from '../../engine/cards';
import { partnerOf, type Action, type EuchreState, type Seat } from '../../engine/euchre';
import { signed, verb, type EventModel, type LogEvent, type Part } from './model';

const YOU = 0;

function heading(s: EuchreState, at: number): LogEvent[] {
  return [
    { kind: 'hand', at, hand: s.handIndex, parts: [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal · ', ' deals · '), { card: s.upcard }, ' up'], brief: [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal', ' deals')] },
    { kind: 'phase', at, hand: s.handIndex, name: 'Bidding' },
  ];
}

/** A team, by its two seats: *You & Bonnie*. */
const team = (t: 0 | 1): Part[] => [{ seat: t }, ' & ', { seat: t + 2 }];

function scored(s: EuchreState, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const makers = (r.maker % 2) as 0 | 1;
  const scorers = (r.euchred ? 1 - makers : makers) as 0 | 1;
  const took = r.tricks[makers] === 5 ? 'all five' : `${r.tricks[makers]} of 5`;
  const why: Part[] = r.laidDown ? [{ seat: r.maker }, ' laid down a loner'] : r.euchred ? ['Euchred'] : [{ seat: r.maker }, r.alone ? ' alone' : '', ' took ', took];
  const chips = [
    { parts: why, tone: 'result' as const },
    { parts: [...team(scorers), ' ', signed(r.points[scorers])], tone: 'result' as const },
  ];
  if (s.phase === 'over' && s.winner !== null) chips.push({ parts: [...team(s.winner), ' win the game'], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const euchreEvents: EventModel<EuchreState, Action> = {
  seats: 4,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(b, a, af, at) {
    const hand = b.handIndex;
    const seat = b.turn;
    const out: LogEvent[] = [];
    const chip = (parts: Part[], tone?: 'mine' | 'hidden' | 'quiet', who: number | undefined = seat) => out.push({ kind: 'chip', at, hand, chip: { seat: who, parts, tone } });
    switch (a.type) {
      case 'pass':
        chip(['pass']);
        if (af.upcardTurnedDown && !b.upcardTurnedDown) chip([{ card: b.upcard }, ' turned down'], 'quiet', undefined);
        break;
      case 'orderUp':
        chip(seat === b.dealer ? [verb(seat, 'pick it up', 'picks it up'), a.alone ? ', alone' : ''] : [verb(seat, 'order up ', 'orders up '), { suit: suitOf(b.upcard) }, a.alone ? ', alone' : '']);
        if (a.alone) chip([verb(partnerOf(seat as Seat), 'sit out', 'sits out')], 'quiet', partnerOf(seat as Seat));
        break;
      case 'call':
        chip([verb(seat, 'call ', 'calls '), { suit: a.suit }, a.alone ? ', alone' : '']);
        if (a.alone) chip([verb(partnerOf(seat as Seat), 'sit out', 'sits out')], 'quiet', partnerOf(seat as Seat));
        break;
      case 'discard':
        // The Dealer's discard is theirs alone to know.
        if (seat === YOU) chip(['discard ', { card: a.card }], 'mine');
        else chip(['discards'], 'hidden');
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
    if (a.type !== 'next' && af.phase === 'play' && b.phase !== 'play') out.push({ kind: 'phase', at, hand, name: 'Play' });
    if (a.type !== 'next' && af.results.length > b.results.length) out.push(scored(af, at));
    return out;
  },
};
