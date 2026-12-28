// SPDX-License-Identifier: AGPL-3.0-or-later
/** Spades's AI, in the one shape the worker, the arena, the league and the tests find it by (engine/gameAi.ts). */
import { legalActions, spadesSpec, spadesView, type Action, type Seat, type SpadesState, type SpadesView } from '../../engine/spades';
import type { GameAi } from '../engine/gameAi';
import { SPADES, type SpadesKnobs } from './knobs';
import { spadesPlayer } from './player';

const ai: GameAi<SpadesState, SpadesView, Action, SpadesKnobs> = {
  key: 'spades',
  spec: spadesSpec,
  view: (state, seat) => spadesView(state, seat as Seat),
  legal: legalActions,
  knobs: SPADES,
  player: spadesPlayer,
};
export default ai;
