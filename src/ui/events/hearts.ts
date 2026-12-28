// SPDX-License-Identifier: AGPL-3.0-or-later
/** Hearts, told as events (events/model.ts). */
import { suitOf } from '../../engine/cards';
import { JACK_OF_DIAMONDS, passTarget, QUEEN_OF_SPADES, type Action, type HeartsState, type Seat } from '../../engine/hearts';
import { signed, verb, type Chip, type EventModel, type LogEvent, type Part } from './model';

const YOU = 0;

function heading(s: HeartsState, at: number): LogEvent[] {
  const pass: Part = s.direction === 'hold' ? 'no pass' : `passing ${s.direction}`;
  return [
    { kind: 'hand', at, hand: s.handIndex, parts: [`Hand ${s.handIndex + 1}`, ' · ', pass, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal', ' deals')], brief: [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal', ' deals')] },
    { kind: 'phase', at, hand: s.handIndex, name: s.phase === 'pass' ? 'Pass' : 'Play' },
  ];
}

/** What a hand came to, each seat's points with what made them up: *+14 · 1♥ Q♠*. */
function scored(s: HeartsState, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const chips: Chip[] = [];
  if (r.shooter !== null) chips.push({ seat: r.shooter, parts: ['shot the moon'], tone: 'result' });
  for (const seat of [0, 1, 2, 3] as Seat[]) {
    const x = r.seats[seat]!;
    const why: Part[] = [];
    if (r.shooter === null) {
      if (x.hearts > 0) why.push(`${x.hearts}`, { suit: 'H' });
      if (x.queen) why.push(...(why.length ? [' '] : []), 'Q', { suit: 'S' });
    }
    if (x.jack && s.rules.jack) why.push(...(why.length ? [' '] : []), 'J', { suit: 'D' });
    chips.push({ seat, parts: [signed(x.points), ...(why.length ? [' · ', ...why] : [])], tone: 'result' });
  }
  if (s.phase === 'over' && s.winner !== null) chips.push({ seat: s.winner, parts: [verb(s.winner, 'win the game', 'wins the game')], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const heartsEvents: EventModel<HeartsState, Action> = {
  seats: 4,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(b, a, af, at) {
    const hand = b.handIndex;
    const seat = b.turn;
    const out: LogEvent[] = [];
    if (a.type === 'pass') {
      // Your three are yours to know. Another seat's pass isn't told: everyone chooses at once, so it is no news (the owner, 2026-12-22).
      if (seat === YOU) out.push({ kind: 'chip', at, hand, chip: { seat, parts: ['→', { seat: passTarget(YOU, b.direction) }, ...a.cards.flatMap((card) => [' ', { card }])], tone: 'mine' } });
      if (af.phase === 'play') {
        const from = ([0, 1, 2, 3] as Seat[]).find((x) => passTarget(x, b.direction) === YOU)!;
        out.push({ kind: 'chip', at, hand, chip: { seat: from, parts: ['→', { seat: YOU }, ...(af.received[YOU] ?? []).flatMap((card) => [' ', { card }])], tone: 'mine' } });
        out.push({ kind: 'phase', at, hand, name: 'Play' });
      }
    } else if (a.type === 'play') {
      const trick = b.tricks.length;
      out.push({ kind: 'play', at, hand, trick, seat, card: a.card });
      if (af.heartsBroken && !b.heartsBroken && suitOf(a.card) === 'H') out.push({ kind: 'chip', at, hand, chip: { parts: [{ suit: 'H' }, ' broken'], tone: 'quiet' }, line2Only: true });
      const done = af.tricks[trick];
      if (done) {
        const cards = done.plays.map((p) => p.card);
        const note: Part[] = done.points !== 0 ? [signed(done.points)] : [];
        out.push({ kind: 'trick', at, hand, trick, leader: done.leader, plays: done.plays, winner: done.winner, note });
        // The two cards that decide a hand are news as they go, on line 2.
        if (cards.includes(QUEEN_OF_SPADES)) out.push({ kind: 'chip', at, hand, chip: { seat: done.winner, parts: [verb(done.winner, 'take Q', 'takes Q'), { suit: 'S' }] }, line2Only: true });
        if (b.rules.jack && cards.includes(JACK_OF_DIAMONDS)) out.push({ kind: 'chip', at, hand, chip: { seat: done.winner, parts: [verb(done.winner, 'take J', 'takes J'), { suit: 'D' }] }, line2Only: true });
      }
      if (af.results.length > b.results.length) out.push(scored(af, at));
    } else if (a.type === 'next') {
      out.push(...heading(af, at));
    }
    return out;
  },
};
