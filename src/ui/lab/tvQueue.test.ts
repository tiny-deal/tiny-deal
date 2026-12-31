// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { GAME_UI } from '../gameRegistry';
import type { LiveGame, LiveReplay } from './liveFeed';
import { beginning, handStarts, pickUp, waiting } from './tvQueue';

const game = (key: string, last: string | null, over: Partial<LiveGame> = {}) => ({ key, last, moves: 50, ready: true, now: false, ...over }) as LiveGame;
// The latest first, as the feed has them.
const games = [game('d', '19:59', { now: true }), game('c', '19:00'), game('b', '18:00'), game('a', null)];
const { seed, dealer, actions } = GAME_UI.hearts.backdrop!;
const hearts: LiveReplay = { game: 'hearts', seed, dealer, actions: [...actions] };

describe('the TV page’s queue', () => {
  it('begins with what is going on, and nothing that was over before', () => {
    expect(waiting(games, beginning(games, {})).map((g) => g.key)).toEqual(['d']);
  });

  it('then takes whatever comes in, the longest waiting first, each once', () => {
    const shown = beginning(games.slice(1), {});
    const later = [game('f', '20:10'), game('e', '20:05'), ...games];
    expect(waiting(later, shown).map((g) => g.key)).toEqual(['d', 'e', 'f']);
    expect(waiting(later, { ...shown, d: 50, e: 50 }).map((g) => g.key)).toEqual(['f']);
    expect(waiting([game('c', '20:20', { moves: 80 })], shown).map((g) => g.key)).toEqual(['c']);
  });

  it('knows where each hand starts', () => {
    const starts = handStarts(hearts);
    expect(starts.length).toBeGreaterThan(2);
    // Four pass, fifty-two play, and somebody deals on.
    expect(starts[1]).toBe(56);
  });

  it('picks up a game going on at its latest hand, and one that is over where it was left', () => {
    const last = handStarts(hearts).at(-1)!;
    const g = game('h', '20:00', { moves: actions.length });
    expect(pickUp({ ...g, now: true }, hearts, {})).toBe(last);
    expect(pickUp({ ...g, now: true }, hearts, { h: last + 3 })).toBe(last + 3);
    expect(pickUp(g, hearts, { h: 56 })).toBe(56);
  });
});
