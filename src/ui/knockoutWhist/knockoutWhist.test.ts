// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Knockout Whist holds every promise the platform makes of a game (src/testing/game.ts): its rotation, record, views and
 * story, its AI legal at every level. Its rules are tested beside the engine (src/engine/knockoutWhist.test.ts).
 */
import { describe, expect, it } from 'vitest';
import ai from '../../ai/knockoutWhist';
import { rotateKnockoutWhist, knockoutWhistSpec, type KnockoutWhistState, type KnockoutWhistTrick } from '../../engine/knockoutWhist';
import { checkTrickGame } from '../../testing/game';
import { replayScene } from '../replayScene';
import { knockoutWhistEvents } from './events';
import { KNOCKOUT_WHIST_REFERENCE } from './reference';

checkTrickGame({
  name: 'Knockout Whist',
  ai,
  rotate: rotateKnockoutWhist,
  events: knockoutWhistEvents,
  // Every field of the state: add one here once rotateKnockoutWhist has decided whether it carries a seat.
  keys: ['actions', 'chooser', 'dealer', 'dogs', 'firstDealer', 'handIndex', 'hands', 'knocked', 'leader', 'phase', 'playing', 'results', 'rules', 'score', 'seed', 'spares', 'trick', 'tricks', 'tricksWon', 'trump', 'turn', 'turned', 'winners'],
  // What each seat holds, which must follow it round the table.
  seatFacts: (s, seat) => ({
    hand: s.hands[seat],
    tricksWon: s.tricksWon[seat],
    score: s.score[seat],
    results: s.results.map((r) => [r.tricks[seat], r.dealer === seat, r.dogs.some((x) => x === seat), r.spared.some((x) => x === seat)]),
    playing: s.playing[seat],
    dog: [s.dogs[seat], s.knocked.some((x) => x === seat)],
    tied: s.chooser?.tied.some((x) => x === seat),
    is: [s.turn, s.dealer, s.firstDealer, s.leader, s.chooser?.seat].map((x) => x === seat),
    wins: s.winners.some((w) => w === seat),
    played: s.trick.filter((p) => p.seat === seat).map((p) => p.card),
    tricks: s.tricks.map((t) => [t.winner === seat, t.leader === seat]),
  }),
});

describe('Knockout Whist’s reference match', () => {
  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= KNOCKOUT_WHIST_REFERENCE.steps; step++) replayScene<KnockoutWhistState, (typeof KNOCKOUT_WHIST_REFERENCE)['actions'][number], KnockoutWhistTrick>(knockoutWhistSpec, KNOCKOUT_WHIST_REFERENCE, step);
    expect(knockoutWhistSpec.winners(knockoutWhistSpec.replay(KNOCKOUT_WHIST_REFERENCE)).length).toBeGreaterThan(0);
  });
});
