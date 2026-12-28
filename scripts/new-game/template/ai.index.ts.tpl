/** __Label__'s AI, in the one shape the worker, the arena, the league and the tests find it by (engine/gameAi.ts). */
import { legalActions, __name__Spec, __name__View, type Action, type Seat, type __Name__State, type __Name__View } from '../../engine/__name__';
import type { GameAi } from '../engine/gameAi';
import { __CONST__, type __Name__Knobs } from './knobs';
import { __name__Player } from './player';

const ai: GameAi<__Name__State, __Name__View, Action, __Name__Knobs> = {
  key: '__key__',
  spec: __name__Spec,
  view: (state, seat) => __name__View(state, seat as Seat),
  legal: legalActions,
  knobs: __CONST__,
  player: __name__Player,
};
export default ai;
