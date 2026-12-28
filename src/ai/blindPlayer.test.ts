// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { legalPlaysFromView, newGame, playCard, viewFor, type PlayerId } from '../engine/germanWhist';
import { blindChoice } from './blindPlayer';
import { heuristicChoice } from './heuristic';

describe('Bare(BlindCount)', () => {
  it('plays a legal card at every building decision, the same one each time it is asked', () => {
    for (let g = 0; g < 5; g++) {
      let s = newGame(700 + g, (g & 1) as PlayerId);
      while (s.phase === 'build') {
        const v = viewFor(s, s.turn);
        const c = blindChoice(v);
        expect(legalPlaysFromView(v)).toContain(c);
        expect(blindChoice(v)).toBe(c);
        s = playCard(s, c);
      }
      while (s.phase !== 'over') s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
    }
  });
});
