// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The DynamoDB store's key range, checked the way DynamoDB compares sort keys:
 * as strings. The in-memory store has no sort keys, so this is the only test
 * that can see the meta item leaking into a poll — which it did, live.
 */
import { describe, expect, it } from 'vitest';
import { actionRange, lookRange, readLook } from './dynamo';

const inRange = (sk: string, { from, to }: { from: string; to: string }) => sk >= from && sk <= to;

describe('actionRange', () => {
  it('never includes the meta item', () => {
    expect(inRange('meta', actionRange('ROOM01', 0, 0))).toBe(false);
    expect(inRange('meta', actionRange('ROOM01', 0, 41))).toBe(false);
  });

  it('includes the action at since and everything after', () => {
    const range = actionRange('ROOM01', 0, 41);
    expect(inRange('act#000#000041', range)).toBe(true);
    expect(inRange('act#000#000042', range)).toBe(true);
    expect(inRange('act#000#999999', range)).toBe(true);
  });

  it('keeps each game to its own log', () => {
    expect(inRange('act#001#000000', actionRange('ROOM01', 0, 0))).toBe(false);
    expect(inRange('act#000#000005', actionRange('ROOM01', 1, 0))).toBe(false);
    expect(inRange('act#001#000005', actionRange('ROOM01', 1, 0))).toBe(true);
  });

  it('excludes actions before since', () => {
    expect(inRange('act#000040', actionRange('ROOM01', 0, 41))).toBe(false);
  });
});

describe('a whole look in one read', () => {
  const act = (game: number, index: number) => ({ pk: 'room#R', sk: `act#00${game}#00000${index}`, index, seat: 0, action: { n: index }, at: 100 + index });
  const meta = (games: number) => ({ pk: 'room#R', sk: 'meta', room: 'R', people: [], games: Array.from({ length: games }, () => ({})) });
  /** What DynamoDB would hand back. */
  const read = (items: { sk: string }[], game: number, since: number) => readLook(items.filter((i) => inRange(i.sk, lookRange('R', game, since))), 'R', game, since);

  it('brings the room, what is new, and how far the log has got even when nothing is', () => {
    const items = [act(0, 0), act(0, 1), act(0, 2), meta(1)];
    expect(read(items, 0, 1)).toMatchObject({ room: { room: 'R' }, actions: [{ index: 1 }, { index: 2 }], last: { index: 2, at: 102 } });
    expect(read(items, 0, 3)).toMatchObject({ actions: [], last: { index: 2, at: 102 } });
    expect(read([meta(1)], 0, 0)).toMatchObject({ actions: [], last: null });
  });

  it('keeps a later game’s log out, and says nothing of how far that one has got', () => {
    const look = read([act(0, 0), act(1, 0), meta(2)], 0, 0)!;
    expect(look.actions.map((a) => a.at)).toEqual([100]);
    expect(look.last).toBeUndefined();
  });

  it('cannot answer without the room', () => {
    expect(read([act(0, 0)], 0, 0)).toBeNull();
  });
});
