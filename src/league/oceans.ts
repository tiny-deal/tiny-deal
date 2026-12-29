// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean's Eleven in the league, by the standard roster (standard.ts). Nobody deals between its hands: both players say
 * they are ready, so the league's one `next` is a `flip` from each.
 */
import { legalFromView, oceansView, type Action, type OceansState, type OceansView, type Seat } from '../engine/oceans';
import { oceansSpec } from '../engine/specs';
import type { GameAi } from '../ai/engine/gameAi';
import { OCEANS, type OceansKnobs } from '../ai/oceans/knobs';
import { oceansPlayer } from '../ai/oceans/player';
import { standardLeague } from './standard';

const ai: GameAi<OceansState, OceansView, Action, OceansKnobs> = {
  key: 'oceans-eleven',
  spec: { ...oceansSpec, apply: (s, a) => oceansSpec.apply(s, (a as { type: string }).type === 'next' ? { type: 'flip' } : a) },
  view: (state, seat) => oceansView(state, seat as Seat),
  legal: (view) => (view.phase === 'play' ? legalFromView(view).map((type) => ({ type }) as Action) : [{ type: 'flip' }]),
  knobs: OCEANS,
  player: oceansPlayer,
};

export const oceansLeague = standardLeague(ai);
