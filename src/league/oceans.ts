// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean's Eleven in the league, by the standard roster (standard.ts). Nobody deals between its hands: both players say
 * they are ready, so the league's one `next` is a `flip` from each.
 */
import { legalFromView, oceansView, type Action, type OceansState, type OceansView, type Seat } from '../engine/oceans';
import { oceansSpec } from '../engine/specs';
import { levelPlayer, type GameAi } from '../ai/engine/gameAi';
import { OCEANS, type OceansKnobs } from '../ai/oceans/knobs';
import { oceansPlayer } from '../ai/oceans/player';
import { ordersPlayer, RELEASED } from '../ai/oceans/ordersPlayer';
import { agent, standardLeague } from './standard';
import type { League } from './types';

const ai: GameAi<OceansState, OceansView, Action, OceansKnobs> = {
  key: 'oceans-eleven',
  spec: { ...oceansSpec, apply: (s, a) => oceansSpec.apply(s, (a as { type: string }).type === 'next' ? { type: 'flip' } : a) },
  view: (state, seat) => oceansView(state, seat as Seat),
  legal: (view) => (view.phase === 'play' ? legalFromView(view).map((type) => ({ type }) as Action) : [{ type: 'flip' }]),
  knobs: OCEANS,
  player: oceansPlayer,
};

const levels = standardLeague(ai);

/** The levels as the game was released are @1; the player that replaced them (docs/decisions/0024) is @2. */
export const oceansLeague: League = {
  game: levels.game,
  agents: Object.fromEntries(
    [
      levels.agents['random@1']!,
      agent('easy@1', 'Easy to 2027-01-01: 6 imagined orders of the decks played out by the rule of thumb, the cards not counted, slips.', ordersPlayer('easy@1', RELEASED.easy), 2),
      agent('medium@1', 'Medium to 2027-01-01: 32 imagined orders, the cards counted, the odd slip.', ordersPlayer('medium@1', RELEASED.medium), 2),
      agent('hard@1', "Hard to 2027-01-01: 64 imagined orders, each to the hand's end and then judged by a value network.", ordersPlayer('hard@1', RELEASED.hard), 1),
      agent('easy@2', 'Easy: hard@2 misjudging, and the cards not counted.', levelPlayer(ai, 'easy')),
      agent('medium@2', 'Medium: hard@2 misjudging.', levelPlayer(ai, 'medium')),
      agent('hard@2', 'Hard: folding weighed against the average of every card that could come, by networks trained in self-play.', levelPlayer(ai, 'hard')),
    ].map((a) => [a.id, a]),
  ),
};
