// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen, told as events (events/model.ts). No trick says what it was
 * worth: real Schnapsen expects you to keep the card points in your head
 * (docs/design.md → the hand's points live on the piles). A marriage is
 * announced aloud, so it is told.
 */
import { rankOf, suitOf } from '../../engine/cards';
import { type Action, type SchnapsenState, type Seat } from '../../engine/schnapsen';
import { verb, type Chip, type EventModel, type LogEvent, type Part } from './model';

const YOU = 0;

function heading(s: SchnapsenState, at: number): LogEvent[] {
  return [{ kind: 'hand', at, hand: s.handIndex, parts: [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal · ', ' deals · '), { card: s.trumpCard }, ' trump'], brief: [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal', ' deals')] }];
}

function scored(s: SchnapsenState, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const why: Part[] = r.closerFailed
    ? [{ seat: r.closedBy! }, verb(r.closedBy!, ' fall short of a close', '’s close falls short')]
    : [{ seat: r.winner }, verb(r.winner, ' reach ', ' reaches '), `${r.points[r.winner]}`];
  const chips: Chip[] = [
    { parts: why, tone: 'result' },
    { seat: r.winner, parts: [`+${r.gamePoints[r.winner]}`], tone: 'result' },
  ];
  if (s.phase === 'over' && s.winner !== null) chips.push({ seat: s.winner, parts: [verb(s.winner, 'win the match', 'wins the match')], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const schnapsenEvents: EventModel<SchnapsenState, Action> = {
  seats: 2,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(b, a, af, at) {
    const hand = b.handIndex;
    const seat = b.turn;
    const out: LogEvent[] = [];
    const chip = (who: number | undefined, parts: Part[], tone?: Chip['tone'], line2Only = false) => out.push({ kind: 'chip', at, hand, chip: { seat: who, parts, tone }, line2Only });
    switch (a.type) {
      case 'exchangeTrump':
        chip(seat, [verb(seat, 'exchange', 'exchanges'), ' for ', { card: b.trumpCard }]);
        break;
      case 'close':
        chip(seat, [verb(seat, 'close', 'closes'), ' the talon']);
        break;
      case 'play': {
        if (a.marriage) {
          const suit = suitOf(a.card);
          const other = rankOf(a.card) === 12 ? 'K' : 'Q';
          chip(seat, [verb(seat, 'marry', 'marries'), ' ', other, { suit }, ' ', { card: a.card }, ' · ', suit === b.trumpSuit ? '40' : '20']);
        }
        const trick = b.tricks.length;
        out.push({ kind: 'play', at, hand, trick, seat, card: a.card });
        const done = af.tricks[trick];
        if (done) {
          const plays = done.cards.map((card, i) => ({ seat: i === 0 ? done.leader : 1 - done.leader, card }));
          out.push({ kind: 'trick', at, hand, trick, leader: done.leader, plays, winner: done.winner });
          // The draws: yours you see; theirs is a card from the talon, unless it was the trump on show.
          for (const s of [done.winner, 1 - done.winner] as Seat[]) {
            const drawn = af.hands[s].filter((c) => !b.hands[s].includes(c));
            if (drawn.length === 0) continue;
            const card = drawn[0]!;
            if (s === YOU) chip(s, ['draw ', { card }], 'mine', true);
            else if (card === b.trumpCard) chip(s, ['takes ', { card }], undefined, true);
            else chip(s, ['draws'], 'hidden', true);
          }
        }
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
