// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { LiveGame } from './liveFeed';
import { nextTurn, waiting } from './liveQueue';

const game = (key: string, last: string | null, over: Partial<LiveGame> = {}) => ({ key, last, moves: 50, ready: true, now: false, ...over }) as LiveGame;
// The latest first, as the feed has them.
const games = [game('d', '19:59', { ready: false, now: true }), game('c', '19:00'), game('b', '18:00'), game('a', null)];

describe('the live page’s queue', () => {
  it('plays each finished game once, the oldest first, and never one still going on', () => {
    expect(waiting(games, {}).map((g) => g.key)).toEqual(['b', 'c']);
    expect(nextTurn(games, {}, null)).toEqual({ key: 'b', from: 0, again: false });
    expect(nextTurn(games, { b: 50 }, 'b')).toEqual({ key: 'c', from: 0, again: false });
  });

  it('with nothing waiting, plays the recent ones again in turn', () => {
    const shown = { b: 50, c: 50 };
    expect(nextTurn(games, shown, 'c')).toEqual({ key: 'b', from: 0, again: true });
    expect(nextTurn(games, shown, 'b')).toMatchObject({ key: 'a', again: true });
    expect(nextTurn(games, shown, 'a')).toMatchObject({ key: 'c', again: true });
  });

  it('carries on a game that was left and come back to', () => {
    expect(nextTurn(games, { b: 50, c: 30 }, 'b')).toEqual({ key: 'c', from: 30, again: false });
  });

  it('has nothing to play when there are no games', () => {
    expect(nextTurn([games[0]!], {}, null)).toBeNull();
  });
});
