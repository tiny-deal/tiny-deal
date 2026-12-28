/**
 * __Label__ holds every promise the platform makes of a game (src/testing/game.ts): its rotation, record, views and
 * story, its AI legal at every level. Its rules are tested beside the engine (src/engine/__name__.test.ts).
 */
import { describe, expect, it } from 'vitest';
import ai from '../../ai/__name__';
import { rotate__Name__, __name__Spec, type __Name__State, type __Name__Trick } from '../../engine/__name__';
import { checkTrickGame } from '../../testing/game';
import { replayScene } from '../replayScene';
import { __name__Events } from './events';
import { __CONST___REFERENCE } from './reference';

checkTrickGame({
  name: '__Label__',
  ai,
  rotate: rotate__Name__,
  events: __name__Events,
  // Every field of the state: add one here once rotate__Name__ has decided whether it carries a seat.
  keys: ['actions', 'dealer', 'hands', 'handIndex', 'leader', 'phase', 'results', 'rules', 'score', 'seed', 'trick', 'tricks', 'tricksWon', 'turn', 'winners'],
  // What each seat holds, which must follow it round the table.
  seatFacts: (s, seat) => ({
    hand: s.hands[seat],
    tricksWon: s.tricksWon[seat],
    score: s.score[seat],
    results: s.results.map((r) => [r.seats[seat], r.dealer === seat]),
    is: [s.turn, s.dealer, s.leader].map((x) => x === seat),
    wins: s.winners.some((w) => w === seat),
    played: s.trick.filter((p) => p.seat === seat).map((p) => p.card),
    tricks: s.tricks.map((t) => [t.winner === seat, t.leader === seat]),
  }),
});

describe('__Label__’s reference match', () => {
  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= __CONST___REFERENCE.steps; step++) replayScene<__Name__State, (typeof __CONST___REFERENCE)['actions'][number], __Name__Trick>(__name__Spec, __CONST___REFERENCE, step);
    expect(__name__Spec.winners(__name__Spec.replay(__CONST___REFERENCE)).length).toBeGreaterThan(0);
  });
});
