// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The lab's opponents (docs/notebook.md, entry 104): German Whist only, for a
 * player who has switched them on at `/lab`, to measure people against the
 * engines. One engine from each family the ingredients tournament found
 * strong (entry 97), each playing exactly as it did there:
 *
 * - `hard@4`: Hard v4 (the app's Hard until Hard v6, notebook 131), with its 1.5 s end-search limit.
 * - `mo-ismcts/medium`: ISMCTS(Playout(Medium); 2000, 0.7, multi), +28 in
 *   entry 97, level with the winner and fast enough for a phone; stopped at
 *   2.5 s on one too slow to finish (a laptop never is).
 * - `hard@2+settled`: Hard v2, PIMC(32, Playout(Medium)).
 * - `bare/blind`: Bare(BlindCount), the one-trick player level with Hard v2.
 *
 * The game's seed picks the opponent, so a resumed game keeps it and nobody
 * chooses it; the table shows only "Lab" until the game is over, and every
 * move's `by` in the record names the engine that chose it.
 */
import type { WhistLabKey } from '../rooms/protocol';
import { hardFourAgent, hardTwoAgent, ismctsAgent, solverChoice } from './agents';
import { blindChoice } from './blindPlayer';
import { heuristicChoice } from './heuristic';
import { ISMCTS } from './ismcts';
import { SETTLED } from './sampling';
import type { Agent } from './types';

export { labOpponent } from './labDraw';

/** The lab engines this module builds; the network Hard (gsearch@2XL+d1) waits on its download, in the worker. */
type BuiltHere = Exclude<WhistLabKey, 'gsearch@2XL+d1'>;
let agents: Record<BuiltHere, Agent> | null = null;

/** The agent behind a lab engine, built on first use (the worker asks only for its own). */
export function labAgent(key: BuiltHere): Agent {
  agents ??= {
    'hard@4': hardFourAgent({ timeLimitMs: 1500 }),
    'mo-ismcts/medium': ismctsAgent({ ...ISMCTS, observer: 'multi', leaf: (v) => heuristicChoice(v), timeLimitMs: 2500 }),
    'hard@2+settled': hardTwoAgent(SETTLED),
    'bare/blind': {
      name: 'bare/blind',
      chooseCard: (view) => (view.phase === 'build' ? blindChoice(view) : (solverChoice(view) ?? heuristicChoice(view))),
    },
  };
  return agents[key];
}
