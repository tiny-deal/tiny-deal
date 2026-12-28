// SPDX-License-Identifier: AGPL-3.0-or-later
/** German Whist, told as events (events/model.ts). One deal is the whole game. */
import { type Action, type GameState } from '../../engine/germanWhist';
import { verb, type EventModel, type LogEvent, type Part } from './model';

const YOU = 0;

export const whistEvents: EventModel<GameState, Action> = {
  seats: 2,
  opening: (s) => [
    { kind: 'hand', at: -1, hand: 0, parts: ['The deal · ', { seat: s.firstLeader }, verb(s.firstLeader, ' lead · ', ' leads · '), { card: s.stock[0]! }, ' up'], brief: ['The deal · ', { seat: s.firstLeader }, verb(s.firstLeader, ' lead', ' leads')] },
    { kind: 'phase', at: -1, hand: 0, name: 'Building' },
  ],
  actor: (before) => before.turn,
  describe(b, a, af, at) {
    const seat = b.turn;
    const trick = b.tricks.length;
    const out: LogEvent[] = [{ kind: 'play', at, hand: 0, trick, seat, card: a.card }];
    const done = af.tricks[trick];
    if (!done) return out;
    const plays = done.cards.map((card, i) => ({ seat: i === 0 ? done.leader : 1 - done.leader, card }));
    const loser = 1 - done.winner;
    // Building: the winner takes the card on offer, the loser the one under it, which only the loser sees.
    const note: Part[] = [];
    if (done.faceUp !== undefined) {
      note.push('takes ', { card: done.faceUp });
      if (loser === YOU && done.faceDown !== undefined) note.push('; you drew ', { card: done.faceDown });
    }
    out.push({ kind: 'trick', at, hand: 0, trick, leader: done.leader, plays, winner: done.winner, note, brief: [] });
    if (done.faceUp !== undefined) {
      out.push({ kind: 'chip', at, hand: 0, chip: { seat: done.winner, parts: [verb(done.winner, 'take ', 'takes '), { card: done.faceUp }] }, line2Only: true });
      if (loser === YOU && done.faceDown !== undefined) out.push({ kind: 'chip', at, hand: 0, chip: { seat: YOU, parts: ['draw ', { card: done.faceDown }], tone: 'mine' }, line2Only: true });
      else out.push({ kind: 'chip', at, hand: 0, chip: { seat: loser, parts: ['draws'], tone: 'hidden' }, line2Only: true });
      const offer = af.phase === 'build' ? af.stock[0] : undefined;
      if (offer !== undefined) out.push({ kind: 'chip', at, hand: 0, chip: { parts: [{ card: offer }, ' up'], tone: 'quiet' }, line2Only: true });
    }
    if (b.phase === 'build' && af.phase === 'score') out.push({ kind: 'phase', at, hand: 0, name: 'Scoring', line2: true });
    if (af.phase === 'over' && b.phase !== 'over') {
      const w = af.winner ?? (af.score[0] > af.score[1] ? 0 : 1);
      out.push({
        kind: 'scored',
        at,
        hand: 0,
        chips: [
          { seat: 0, parts: [`${af.score[0]} tricks`], tone: 'result' },
          { seat: 1, parts: [`${af.score[1]} tricks`], tone: 'result' },
          { seat: w, parts: [verb(w, 'win the deal', 'wins the deal')], tone: 'result' },
        ],
      });
    }
    return out;
  },
};
