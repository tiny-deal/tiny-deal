// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { newGame, playCard, viewFor, type PlayerView } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';
import { countAgent } from './agents';
import { countChoice, COUNT } from './countSearch';
import { ENDGAME } from './endgame';
import { countEndChoice, inline } from './endPool';

describe('the end search on several cores', () => {
  it('chooses what count+end3 chooses, however the deals are split', async () => {
    const end = { ...ENDGAME, depth: 3 };
    const views: PlayerView[] = [];
    for (let g = 0; g < 4; g++) {
      let s = newGame(400 + g, (g & 1) as 0 | 1);
      const rng = mulberry32(g);
      while (s.phase === 'build') {
        const v = viewFor(s, s.turn);
        if (v.stockCount / 2 <= 2) views.push(v);
        s = playCard(s, countChoice(v, rng, COUNT));
      }
    }
    const one = countAgent(COUNT, end);
    for (const [i, v] of views.entries()) {
      const want = one.chooseCard(v, mulberry32(i));
      for (const size of [1, 3, 4]) expect(await countEndChoice(v, mulberry32(i), inline(size), end)).toBe(want);
    }
  }, 120_000);
});
