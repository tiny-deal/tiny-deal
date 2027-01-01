// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a pretend friend plays: each game's Easy, chosen on the spot (Ocean’s Eleven's rule of thumb). How well it plays is beside the point; that it
 * takes a person's time over it is the friend's own business (friend.ts).
 */
import { heuristicAgent } from '../../ai/agents';
import { levelPlayer, type AnyGameAi } from '../../ai/engine/gameAi';
import { easyAgent } from '../../ai/euchre/agent';
import { easyHearts } from '../../ai/hearts/agent';
import { easyNinetyNine } from '../../ai/ninetyNine/agent';
import { standIn as standInOceans } from '../../ai/oceans/heuristic';
import { ohShtLevel } from '../../ai/ohSht/agent';
import { easySchnapsen } from '../../ai/schnapsen/agent';
import { euchreView } from '../../engine/euchre';
import { viewFor } from '../../engine/germanWhist';
import { heartsView } from '../../engine/hearts';
import { ninetyNineView } from '../../engine/ninetyNine';
import { bothOwe, oceansView } from '../../engine/oceans';
import { ohShtView } from '../../engine/ohSht';
import { schnapsenView } from '../../engine/schnapsen';
import type { GameKey } from '../../rooms/protocol';

/* eslint-disable @typescript-eslint/no-explicit-any */
/** The next action for the seat to move, in the game's own terms. */
export type Brain = (state: any, rng: () => number) => unknown;

const BRAINS: Partial<Record<GameKey, Brain>> = {
  'german-whist': (s, rng) => ({ type: 'play', card: heuristicAgent.chooseCard(viewFor(s, s.turn), rng) }),
  hearts: (s, rng) => easyHearts.act(heartsView(s, s.turn), rng),
  euchre: (s, rng) => easyAgent.act(euchreView(s, s.turn), rng),
  'ninety-nine': (s, rng) => easyNinetyNine.act(ninetyNineView(s, s.turn), rng),
  'oh-sht': (s, rng) => ohShtLevel('easy').act(ohShtView(s, s.turn), rng),
  schnapsen: (s, rng) => easySchnapsen.act(schnapsenView(s, s.turn), rng),
  'oceans-eleven': (s, rng) => (bothOwe(s.phase) ? { type: 'flip' } : standInOceans.act(oceansView(s, s.turn), rng)),
};

/** A game made by `npm run new-game` brings its own AI (src/ai/<game>/index.ts), so it needs no line above. */
const NEWER = import.meta.glob<AnyGameAi>('../../ai/*/index.ts', { import: 'default' });

export async function brainFor(game: GameKey): Promise<Brain> {
  const known = BRAINS[game];
  if (known) return known;
  for (const load of Object.values(NEWER)) {
    const ai = await load();
    if (ai.key === game) {
      const easy = levelPlayer(ai, 'easy');
      return (s, rng) => easy.act(ai.view(s, s.turn), rng);
    }
  }
  throw new Error(`the pretend friend can't play ${game}`);
}
/* eslint-enable @typescript-eslint/no-explicit-any */
