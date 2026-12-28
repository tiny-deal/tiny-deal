// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The smoke suite's list of games (scripts/smoke/games.mjs) is the app's: a probe that loops over the games covers
 * every one, so a new game is one entry there, and this fails until it has it.
 */
import { describe, expect, it } from 'vitest';
import { GAME_KEYS, PREVIEW_GAMES } from '../rooms/protocol';
// @ts-expect-error: a plain script, no types
import { GAMES } from '../../scripts/smoke/games.mjs';

describe('the smoke suite knows every game', () => {
  it('has one entry per game, in no particular order', () => {
    const keys = (GAMES as { key: string }[]).map((g) => g.key);
    expect([...keys].sort()).toEqual([...GAME_KEYS].sort());
  });
  it('knows which are behind the pre-release flag', () => {
    const preview = (GAMES as { key: string; preview?: boolean }[]).filter((g) => g.preview).map((g) => g.key);
    expect(preview.sort()).toEqual([...PREVIEW_GAMES].sort());
  });
});
