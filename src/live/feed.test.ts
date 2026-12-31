// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { StoredRecord } from '../rooms/records';
import { roomRecordId, type StoredRoom } from '../rooms/rooms';
import type { StoredPerson } from '../rooms/table';
import { liveProblems } from '../ui/lab/privacy';
import { liveFeed, type Change, type LiveSource } from './feed';
import { follow } from './stream';

const NOW = Date.parse('2026-12-29T20:00:30Z');
const MIN = 60_000;
const ids = { hash: (v: string) => `h${[...v].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)}` };
const human = (playerHash: string | null = null) => ({ kind: 'human' as const, playerHash });
const ai = { kind: 'ai' as const, difficulty: 'easy' as const };
const record = (id: string, over: Partial<StoredRecord> = {}): StoredRecord => ({
  id, game: 'hearts', seed: 123456, dealer: 0, actions: [], seats: [human(), ai, ai, ai], result: { score: [0, 0, 0, 0], winner: null }, complete: false, date: '2026-12-29', appVersion: 'x', channel: 'prod', assisted: false, ...over,
});
const person = (id: number, over: Partial<StoredPerson> = {}): StoredPerson => ({ id, name: 'Robin', tokenHash: 't', seenAt: NOW - 5000, ready: false, vote: null, ghost: false, lapsed: false, stop: false, onward: false, ...over });
const room = (code: string, over: Partial<StoredRoom> = {}): StoredRoom => ({ room: code, seed: 1, createdAt: 1, resolveAt: null, version: 1, expiresAt: 0, phase: 'seating', people: [person(1), person(2)], games: [], statusQuo: 'spades', arrangement: 1, channel: 'prod', ...over });
const playing = (code: string, people?: StoredPerson[]) =>
  room(code, { phase: 'playing', ...(people ? { people } : {}), games: [{ number: 0, game: 'spades', seed: 9, seats: [1, null, 2, null], dealer: 0, dealt: true, draw: { options: [], winner: 'spades', disputed: false }, over: false, winners: null, lastDealer: null }] });

function setup(records: StoredRecord[], rooms: StoredRoom[] = [], othersSince: string | null = '') {
  const waiting: Record<'records' | 'rooms', Change[]> = { records: [], rooms: [] };
  const calls = { everyone: 0, record: 0 };
  const source: LiveSource = {
    changes: async (t) => waiting[t].splice(0),
    record: async (id) => (calls.record++, records.find((r) => r.id === id) ?? null),
    room: async (code) => rooms.find((r) => r.room === code) ?? null,
    everyone: async () => (calls.everyone++, records),
  };
  const wrote = (id: string, minutesAgo: number, gone = false) => waiting.records.push({ pk: `rec#${id}`, sk: 'v', at: NOW - minutesAgo * MIN, gone });
  const moved = (code: string, minutesAgo = 0) => waiting.rooms.push({ pk: `room#${code}`, sk: 'meta', at: NOW - minutesAgo * MIN, gone: false });
  const live = liveFeed(source, ids, (h) => (h === 'mine' ? 0 : -1), othersSince);
  return { ask: live.now, replay: live.replay, wrote, moved, waiting, calls, records };
}

describe('the live feed', () => {
  it('has the last day of games, the latest first, and says which are going on', async () => {
    const s = setup([record('a'), record('b', { complete: true }), record('c')]);
    s.wrote('a', 40);
    s.wrote('a', 3);
    s.wrote('b', 1);
    s.wrote('c', 200);
    s.waiting.records.push({ pk: 'visits#prod', sk: 'day', at: NOW, gone: false }, { pk: 'player#x', sk: 'rec#a', at: NOW, gone: false });
    const feed = await s.ask(NOW);
    expect(feed.games.map((g) => [g.last, g.now])).toEqual([
      ['2026-12-29T19:59:00.000Z', false],
      ['2026-12-29T19:57:00.000Z', true],
      ['2026-12-29T16:40:00.000Z', false],
    ]);
    expect(feed.games[1]!.first).toBe('2026-12-29T19:20:00.000Z');
  });

  it('says what the owner calls a player, by their number', async () => {
    const all = [record('a', { seats: [human('one'), ai, ai, ai] }), record('b', { seats: [human('two'), ai, ai, ai] })];
    const live = liveFeed({ changes: async () => [], record: async (id) => all.find((r) => r.id === id) ?? null, room: async () => null, everyone: async () => all }, ids, () => -1, '', (h) => (h === 'two' ? '#1 User' : undefined));
    expect((await live.now(NOW)).names).toEqual({ 2: '#1 User' });
  });

  it('forgets when a game was after a day, a game its player deleted at once, and leaves out local and old ones', async () => {
    const s = setup([record('a'), record('b'), record('dev', { channel: 'dev' }), record('old', { date: '2026-11-02' })]);
    s.wrote('a', 1);
    s.wrote('b', 2);
    s.wrote('dev', 1);
    s.wrote('old', 1);
    s.records.splice(3, 1);
    expect((await s.ask(NOW)).games).toHaveLength(2);
    s.wrote('b', 0, true);
    expect((await s.ask(NOW)).games).toHaveLength(1);
    expect((await s.ask(NOW + 25 * 60 * MIN)).games.map((g) => [g.first, g.last, g.now])).toEqual([[null, null, false]]);
  });

  it('numbers players as the usage dashboard does, and reads everybody only when it meets somebody new', async () => {
    const s = setup([record('z', { seats: [human('second'), ai, ai, ai] }), record('y', { date: '2026-11-01', seats: [human('first'), ai, ai, ai] }), record('m', { seats: [human('mine'), ai, ai, ai] })]);
    s.wrote('z', 1);
    s.wrote('m', 2);
    const feed = await s.ask(NOW);
    expect(feed.games.map((g) => g.seats[0])).toEqual([2, 'me', 1]);
    await s.ask(NOW + 5 * MIN);
    expect(s.calls).toEqual({ everyone: 1, record: 3 });
  });

  it('shows a table somebody is at, without its code or anybody’s name', async () => {
    const s = setup([], [room('ABCDEF'), playing('GHJKLM')]);
    s.moved('ABCDEF');
    s.moved('GHJKLM');
    const feed = await s.ask(NOW);
    expect(feed.tables).toEqual(expect.arrayContaining([{ game: 'spades', phase: 'seating', people: 2, seats: 4 }, { game: 'spades', phase: 'playing', people: 2, seats: 4 }]));
    expect(JSON.stringify(feed)).not.toMatch(/ABCDEF|GHJKLM|Robin|123456/);
  });

  it('shows a table and its record once, as a game going on for as long as somebody is at it', async () => {
    const r = playing('GHJKLM');
    const id = roomRecordId(r, 0, ids);
    const s = setup([record(id, { game: 'spades', seats: [human(), ai, human(), ai], result: { score: [40, 31], winner: null } })], [r]);
    s.wrote(id, 40);
    s.moved('GHJKLM');
    const feed = await s.ask(NOW);
    expect([feed.tables.length, feed.games.map((g) => g.now)]).toEqual([0, [true]]);
    expect((await s.ask(NOW + 3 * MIN)).games[0]!.now).toBe(false);
  });

  it('leaves out a table that would not be recorded, and one nobody is at', async () => {
    const s = setup([], [playing('PRVATE', [person(1, { privacy: 'private' }), person(2)]), room('EMPTYY', { people: [person(1, { seenAt: NOW - 10 * MIN })] })]);
    s.moved('PRVATE');
    s.moved('EMPTYY');
    expect((await s.ask(NOW)).tables).toEqual([]);
  });

  it('has the games before the last day too, by their dates', async () => {
    const s = setup([record('old', { date: '2026-11-02', complete: true }), record('new')]);
    s.wrote('new', 3);
    expect((await s.ask(NOW)).games.map((g) => [g.date, g.last !== null])).toEqual([['2026-12-29', true], ['2026-11-02', false]]);
  });

  it('gives any game to play back, going on or not, that today’s rules still play', async () => {
    const s = setup([record('on'), record('left'), record('done', { complete: true }), record('broken', { complete: true, actions: [{ seat: 0, action: { type: 'nonsense' } }] as never })]);
    s.wrote('on', 3);
    s.wrote('left', 20);
    s.wrote('done', 1);
    s.wrote('broken', 30);
    const { games } = await s.ask(NOW);
    expect(games.map((g) => g.ready)).toEqual([true, true, true, false]);
    expect(await Promise.all(games.map(async (g) => (await s.replay(g.key, NOW))?.seed ?? null))).toEqual([123456, 123456, 123456, null]);
    expect(await s.replay('nothere', NOW)).toBeNull();
    expect(new Set(games.map((g) => g.key)).size).toBe(4);
  });

  it('has only the owner’s own games, and no tables, before the day others’ may be shown', async () => {
    const all = [
      record('mine', { seats: [human('mine'), ai, ai, ai] }),
      record('other', { seats: [human('other'), ai, ai, ai] }),
      record('nobody'),
      record('both', { seats: [human('mine'), human(), ai, ai] }),
    ];
    const s = setup(all, [room('ABCDEF')], null);
    for (const r of all) s.wrote(r.id, 1);
    s.moved('ABCDEF');
    const feed = await s.ask(NOW);
    expect([feed.games.map((g) => g.seats[0]), feed.tables]).toEqual([['me'], []]);
    const early = setup(all, [room('ABCDEF')], '2026-12-30');
    early.moved('ABCDEF');
    expect((await early.ask(NOW)).tables).toEqual([]);
    const later = setup([...all, record('before', { date: '2026-12-20' })], [], '2026-12-29');
    expect((await later.ask(NOW)).games).toHaveLength(4);
  });

  it('never shows a table’s game with somebody Private at it, or one it can’t tell about', async () => {
    const at = (code: string, first: Partial<StoredPerson>) => {
      const r = playing(code, [person(1, first), person(2), person(3)]);
      return { ...r, games: r.games.map((g) => ({ ...g, seats: [1, 2, 3, null] })) };
    };
    const [hidden, plain, gone] = [at('HDDDDD', { privacy: 'private' }), at('PLAAAA', {}), at('GNNNNN', {})];
    const rec = (r: StoredRoom, seats = [human(), human(), human(), ai]) => record(roomRecordId(r, 0, ids), { game: 'spades', complete: true, seats, result: { score: [0, 0], winner: null } });
    const linked = rec(at('LNKKKK', {}), [human('a'), human('b'), human('c'), ai]);
    const all = [rec(hidden), rec(plain), rec(gone), linked];
    const s = setup(all, [hidden, plain]);
    for (const r of all) s.wrote(r.id, 100);
    // Both were left long ago, and are looked at once for this.
    s.moved('HDDDDD', 90);
    s.moved('PLAAAA', 90);
    for (const r of [hidden, plain]) for (const p of r.people) p.seenAt = NOW - 90 * MIN;
    const feed = await s.ask(NOW);
    expect(feed.tables).toEqual([]);
    expect(feed.games).toHaveLength(2);
    // Whoever Keeps stats is not Private, so a table of them needs no telling.
    expect(feed.games.filter((g) => g.seats.every((x) => x !== 0))).toHaveLength(1);
    // Still remembered once the room itself is gone.
    expect((await s.ask(NOW + 7 * 60 * MIN)).games).toHaveLength(2);
    hidden.people[0]!.seenAt = NOW;
    s.moved('HDDDDD');
    expect((await s.ask(NOW)).tables).toEqual([]);
  });

  it('is refused if it says more than it may', async () => {
    const s = setup([record('a')]);
    s.wrote('a', 1);
    const feed = await s.ask(NOW);
    expect(liveProblems(feed)).toEqual([]);
    expect(liveProblems({ ...feed, games: [{ ...feed.games[0], seed: 5 }] })).not.toEqual([]);
    expect(liveProblems({ ...feed, games: [{ ...feed.games[0], last: '2026-12-29T19:57:12.345Z' }] })).not.toEqual([]);
  });
});

describe('following a stream', () => {
  /** One finished shard of two pages, and an open one. */
  function stream() {
    const asked: string[] = [];
    let expired = false;
    const change = (pk: string) => ({ eventName: 'MODIFY', dynamodb: { Keys: { pk: { S: pk }, sk: { S: 'v' } }, ApproximateCreationDateTime: new Date(NOW) } });
    const send = async (c: { constructor: { name: string }; input: { ShardId?: string; ShardIterator?: string } }) => {
      if (c.constructor.name === 'DescribeStreamCommand') return { StreamDescription: { Shards: [{ ShardId: 'done' }, { ShardId: 'open' }] } };
      if (c.constructor.name === 'GetShardIteratorCommand') return { ShardIterator: `${c.input.ShardId}-0` };
      const at = c.input.ShardIterator!;
      asked.push(at);
      if (at === 'done-0') return { Records: [change('a')], NextShardIterator: 'done-1' };
      if (at === 'done-1') return { Records: [change('b')] };
      if (at === 'open-3' && !expired) {
        expired = true;
        throw Object.assign(new Error(), { name: 'ExpiredIteratorException' });
      }
      const n = Number(at.split('-')[1]);
      return { Records: n === 0 ? [change('c')] : [], NextShardIterator: `open-${n + 1}` };
    };
    return { client: { send } as never, asked };
  }

  it('reads every shard through, then only what is new, and starts one again when its place has gone', async () => {
    const { client, asked } = stream();
    const read = follow(client, 'arn');
    expect((await read()).map((c) => c.pk).sort()).toEqual(['a', 'b', 'c']);
    asked.length = 0;
    expect(await read()).toEqual([]);
    expect(asked.some((a) => a.startsWith('done'))).toBe(false);
    expect(asked[0]).toBe('open-4');
  });

  it('starts a shard again when its place has gone', async () => {
    const { client } = stream();
    const read = follow(client, 'arn');
    const all = await read();
    expect(all.filter((c) => c.pk === 'c')).toHaveLength(1);
  });
});
