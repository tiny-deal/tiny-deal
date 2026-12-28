// SPDX-License-Identifier: AGPL-3.0-or-later
/** Knockout Whist's AI, in the one shape the worker, the arena, the league and the tests find it by (engine/gameAi.ts). */
import { legalActions, knockoutWhistSpec, knockoutWhistView, type Action, type Seat, type KnockoutWhistState, type KnockoutWhistView } from '../../engine/knockoutWhist';
import type { GameAi } from '../engine/gameAi';
import { KNOCKOUT_WHIST, type KnockoutWhistKnobs } from './knobs';
import { knockoutWhistPlayer } from './player';

const ai: GameAi<KnockoutWhistState, KnockoutWhistView, Action, KnockoutWhistKnobs> = {
  key: 'knockout-whist',
  spec: knockoutWhistSpec,
  view: (state, seat) => knockoutWhistView(state, seat as Seat),
  legal: legalActions,
  knobs: KNOCKOUT_WHIST,
  player: knockoutWhistPlayer,
};
export default ai;
