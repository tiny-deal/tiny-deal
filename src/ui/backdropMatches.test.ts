// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { GAME_UI } from './gameRegistry';
import { SPECS } from './games';
import { GAMES } from './gameList';
import { PREVIEW_GAMES } from '../rooms/protocol';

const BACKDROPS = GAMES.flatMap(({ key }) => (GAME_UI[key].backdrop ? [[key, GAME_UI[key].backdrop] as const] : []));

describe('the matches behind the splash', () => {
  it('every game on offer has one', () => {
    for (const g of GAMES.filter((g) => !PREVIEW_GAMES.includes(g.key))) expect(GAME_UI[g.key].backdrop, g.key).toBeDefined();
  });
  it.each(BACKDROPS)('%s plays through its table spec, move by move, to a finished game', (game, match) => {
    const spec = SPECS[game];
    let state = spec.replay({ seed: match.seed, dealer: match.dealer, actions: [] });
    for (const action of match.actions) state = spec.apply(state, action);
    expect(spec.winners(state).length).toBeGreaterThan(0);
  });
  it('Euchre never has you sit out, your hand greyed', async () => {
    const { applyAction, newEuchreGame } = await import('../engine/euchre');
    const match = GAME_UI.euchre.backdrop!;
    let state = newEuchreGame(match.seed, match.dealer as 0 | 1 | 2 | 3);
    for (const action of match.actions) {
      state = applyAction(state, action as Parameters<typeof applyAction>[1]);
      expect(state.sittingOut).not.toBe(0);
    }
  });
  it('Oh Sh*t is joined as a hand is dealt', () => {
    const match = GAME_UI['oh-sht'].backdrop!;
    expect(match.actions[match.from!]).toEqual({ type: 'next' });
  });
});
