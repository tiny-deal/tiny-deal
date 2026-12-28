// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Spades holds every promise the platform makes of a game (src/testing/game.ts): its rotation, record, views and
 * story, its AI legal at every level. Its rules are tested beside the engine (src/engine/spades.test.ts).
 */
import { describe, expect, it } from 'vitest';
import ai from '../../ai/spades';
import { rotateSpades, spadesSpec, teamOf, type SpadesState, type SpadesTrick } from '../../engine/spades';
import { checkTrickGame } from '../../testing/game';
import { replayScene } from '../replayScene';
import { spadesEvents } from './events';
import { SPADES_REFERENCE } from './reference';

checkTrickGame({
  name: 'Spades',
  ai,
  rotate: rotateSpades,
  events: spadesEvents,
  // Every field of the state: add one here once rotateSpades has decided whether it carries a seat.
  keys: ['actions', 'bags', 'bids', 'broken', 'dealer', 'hands', 'handIndex', 'leader', 'phase', 'results', 'rules', 'score', 'seed', 'trick', 'tricks', 'tricksWon', 'turn', 'winners'],
  // What each seat holds, which must follow it round the table.
  seatFacts: (s, seat) => ({
    hand: s.hands[seat],
    tricksWon: s.tricksWon[seat],
    bid: s.bids[seat],
    score: s.score[teamOf(seat)],
    bags: s.bags[teamOf(seat)],
    results: s.results.map((r) => [r.bids[seat], r.tricks[seat], r.teams[teamOf(seat)], r.dealer === seat]),
    is: [s.turn, s.dealer, s.leader].map((x) => x === seat),
    wins: s.winners.some((w) => w === seat),
    played: s.trick.filter((p) => p.seat === seat).map((p) => p.card),
    tricks: s.tricks.map((t) => [t.winner === seat, t.leader === seat]),
  }),
});

describe('Spades’s reference match', () => {
  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= SPADES_REFERENCE.steps; step++) replayScene<SpadesState, (typeof SPADES_REFERENCE)['actions'][number], SpadesTrick>(spadesSpec, SPADES_REFERENCE, step);
    expect(spadesSpec.winners(spadesSpec.replay(SPADES_REFERENCE)).length).toBeGreaterThan(0);
  });
});
