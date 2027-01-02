// SPDX-License-Identifier: AGPL-3.0-or-later
/** Oh Sh*t, told as events (events/model.ts). Bids are said out loud, so every bid is everyone's to see. */
import { suitOf } from '../../engine/cards';
import { type Action, type OhShtState } from '../../engine/ohSht';
import { bidOutcome } from '../ohSht/narration';
import { signed, verb, type Chip, type EventModel, type LogEvent, type Part } from './model';

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function heading(s: OhShtState, at: number): LogEvent[] {
  const deals: Part[] = [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal ', ' deals '), plural(s.size, 'card')];
  return [
    // Trump is turned once the deal has landed: line 2 says only the deal while it is dealt.
    { kind: 'hand', at, hand: s.handIndex, parts: [...deals, ' · ', ...(s.trumpCard ? [{ suit: suitOf(s.trumpCard) }, ' trump'] : ['no trump'])], brief: deals },
    { kind: 'phase', at, hand: s.handIndex, name: 'Bidding' },
  ];
}

function scored(s: OhShtState, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const chips: Chip[] = r.seats.map((x, seat) => ({ seat, parts: [bidOutcome(x.bid, x.tricks).text, ' · ', signed(x.points)], tone: 'result' as const }));
  if (s.phase === 'over') for (const w of s.winners) chips.push({ seat: w, parts: [verb(w, s.winners.length > 1 ? 'share the win' : 'win the game', s.winners.length > 1 ? 'shares the win' : 'wins the game')], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const ohShtEvents: EventModel<OhShtState, Action> = {
  seats: 5,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(b, a, af, at) {
    const hand = b.handIndex;
    const seat = b.turn;
    const out: LogEvent[] = [];
    switch (a.type) {
      case 'bid':
        out.push({ kind: 'chip', at, hand, chip: { seat, parts: [verb(seat, 'bid', 'bids'), ` ${a.bid}`] } });
        if (af.phase === 'play') {
          const total = af.bids.reduce<number>((t, x) => t + (x ?? 0), 0);
          const over = total - af.size;
          out.push({ kind: 'chip', at, hand, chip: { parts: [`${total} bid for ${plural(af.size, 'trick')}`, over > 0 ? ` · ${over} over` : ` · ${-over} under`], tone: 'quiet' } });
          out.push({ kind: 'phase', at, hand, name: 'Play' });
        }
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
    if (a.type !== 'next' && af.results.length > b.results.length) out.push(scored(af, at));
    return out;
  },
};
