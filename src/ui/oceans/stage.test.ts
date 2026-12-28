// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { bothOwe, mayConcede } from '../../engine/oceans';
import { OCEANS_REFERENCE, OCEANS_SCENES, oceansReplay, oceansScene } from './stage';

describe('Ocean’s Eleven’s scenes and reference match', () => {
  it('builds every scene it names, and no other', () => {
    for (const name of OCEANS_SCENES) expect(oceansScene(name)).not.toBeNull();
    expect(oceansScene('nonsense')).toBeNull();
  });

  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= OCEANS_REFERENCE.steps; step++) oceansReplay(step, false);
    expect(oceansReplay(OCEANS_REFERENCE.steps, false).game.phase).toBe('over');
  });

  it('opens each decision of yours as you make it', () => {
    const at = (kind: string) => oceansReplay(OCEANS_REFERENCE.kinds.find((k) => k.kind === kind)!.step, false);
    const choice = at('Your choice: draw, or fold');
    expect(choice.yourTurn && mayConcede(choice.game)).toBe(true);
    const must = at('You must draw: Leslie is on five');
    expect(must.yourTurn && !mayConcede(must.game)).toBe(true);
    const ready = at('You say you are ready to flip');
    expect(bothOwe(ready.game.phase) && ready.game.turn === 0 && !ready.game.ready[0]).toBe(true);
  });

  it('is crowded at its most crowded step: both rows long, in play', () => {
    const { game } = oceansReplay(OCEANS_REFERENCE.crowded, false);
    expect(game.phase).toBe('play');
    expect(Math.min(game.rows[0].length, game.rows[1].length)).toBeGreaterThanOrEqual(6);
  });

  it('a room’s scene names its person at the longest a room allows', () => {
    const { names, people } = oceansScene('clutter-room')!;
    expect(people).toEqual([1]);
    expect(names![1]!.length).toBe(24);
  });
});
