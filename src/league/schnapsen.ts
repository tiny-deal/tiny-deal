// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen in the league (docs/backlog.md, phase A; docs/notebook.md, entry 178): a game is a whole **match** to 7
 * game points, its result the match won, its margin the game points between the two. A duplicate pair plays the
 * same deals twice with the seats swapped (play.ts). The first Dealer is drawn by the seed. Schnapsen is behind its
 * pre-release flag in the app; the league measures its players all the same.
 */
import { applyAction, newSchnapsenGame, schnapsenView, type Action, type SchnapsenState, type SchnapsenView, type Seat } from '../engine/schnapsen';
import { schnapsenAgentFor, type SchnapsenAgent } from '../ai/schnapsen/agent';
import { SCHNAPSEN } from '../ai/schnapsen/knobs';
import { schnapsenPlayer } from '../ai/schnapsen/player';
import type { League, LeagueAgent, LeagueGame } from './types';

export const schnapsenGame: LeagueGame<SchnapsenState, SchnapsenView, Action> = {
  key: 'schnapsen',
  seats: 2,
  deal: (seed) => newSchnapsenGame(seed, (seed % 2) as Seat),
  turn: (s) => s.turn,
  over: (s) => s.phase === 'over',
  view: (s, seat) => schnapsenView(s, seat as Seat),
  // Between hands nobody decides anything: the next hand is dealt at once.
  apply: (s, a) => {
    let t = applyAction(s, a);
    while (t.phase === 'handOver') t = applyAction(t, { type: 'next' });
    return t;
  },
  result: (s) => ({
    points: [0, 1].map((seat) => (s.winner === seat ? 1 : 0)),
    margin: [0, 1].map((seat) => s.score[seat]! - s.score[1 - seat]!),
  }),
  record: (a) => a,
};

function agent(id: string, about: string, a: SchnapsenAgent): LeagueAgent<SchnapsenState, SchnapsenView, Action> {
  return { id, about, frozen: true, privileged: false, act: ({ view, rng }) => a.act(view, rng) };
}

export const schnapsenLeague: League = {
  game: schnapsenGame,
  agents: Object.fromEntries(
    [
      agent('random@1', 'Bare-Random-1: legal cards at random, never a marriage, an exchange or a close.', schnapsenAgentFor('random')),
      agent('chart@1', "The app's Chart: wins it cheap if it is worth winning, otherwise throws the lowest card.", schnapsenAgentFor('chart')),
      agent('easy@1', "The app's Easy: the heuristic, a random card a fifth of the time, shy of marriages, the exchange and closing.", schnapsenAgentFor('easy')),
      agent('medium@1', "The app's Medium: the heuristic straight; closes at 40 points with two trumps.", schnapsenAgentFor('medium')),
      agent('hard@1', "The app's Hard until phase A: Medium's heuristic, closing at 33 points with one trump.", schnapsenAgentFor('hard')),
      agent('engine@1', "The shared engine (engine/pimc.ts) at Schnapsen's Hard preset (schnapsen/knobs.ts): 32 imagined deals an action, each played out by Medium for both seats, judged by the hand's game points.", schnapsenPlayer('engine@1', SCHNAPSEN.presets.hard!)),
      // Phase A, turn 3: Easy and Medium as presets of the same knobs, frozen: a change to a preset ships as a new version.
      agent('easy@2', 'Easy on the shared engine (schnapsen/knobs.ts): 2 deals an action, the table forgotten, closing and the exchange left to the heuristic, slips.', schnapsenPlayer('easy@2', SCHNAPSEN.presets.easy!)),
      agent('medium@2', 'Medium on the shared engine: 6 deals an action, the table remembered, closing and the exchange left to the heuristic, the odd slip.', schnapsenPlayer('medium@2', SCHNAPSEN.presets.medium!)),
    ].map((a) => [a.id, a]),
  ),
};
