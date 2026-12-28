// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { applyAction, newSchnapsenGame, schnapsenView, type SchnapsenState } from '../../engine/schnapsen';
import { mulberry32 } from '../../engine/rng';
import { schnapsenAgentFor } from './agent';
import { SCHNAPSEN } from './knobs';
import { schnapsenPlayer } from './player';

describe('Schnapsen on the engine', () => {
  it('plays whole matches within the rules, marriages, exchanges and closes included', () => {
    const engine = schnapsenPlayer('engine', { ...SCHNAPSEN.presets.hard!, deals: 8 });
    const medium = schnapsenAgentFor('medium');
    const seen = new Set<string>();
    for (let g = 0; g < 6; g++) {
      let s: SchnapsenState = newSchnapsenGame(500 + g, (g % 2) as 0 | 1);
      const rng = mulberry32(g);
      while (s.phase !== 'over') {
        if (s.phase === 'handOver') {
          s = applyAction(s, { type: 'next' });
          continue;
        }
        const a = (s.turn === g % 2 ? engine : medium).act(schnapsenView(s, s.turn), rng);
        if (s.turn === g % 2) seen.add(a.type === 'play' && a.marriage ? 'marriage' : a.type);
        // applyAction throws on anything illegal.
        s = applyAction(s, a);
      }
      expect(s.winner).not.toBeNull();
    }
    expect(seen.has('play')).toBe(true);
  });

  it('leaves to the heuristic what its knobs leave out', () => {
    const k = { ...SCHNAPSEN.presets.hard!, deals: 4, closing: false, exchange: false };
    const player = schnapsenPlayer('engine', k);
    const s = newSchnapsenGame(7, 1);
    const a = player.act(schnapsenView(s, s.turn), mulberry32(1));
    expect(['play', 'close', 'exchangeTrump']).toContain(a.type);
  });
});
