// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The records logic, against the in-memory store, plus the two routes
 * through `handle()` the way `client.test.ts` exercises the rooms ones.
 *
 * Three properties carry most of the weight, because they are what makes the
 * archive trustworthy: a stored game only ever carries on, nothing illegal ever
 * gets replayed into it, and nothing that
 * `docs/records.md` rules out — names, tokens, room codes, exact times, a raw
 * player id — ever reaches storage.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { legalPlays, newGame as newWhistGame, other, playCard, type Action as WhistAction, type PlayerId } from '../engine/germanWhist';
import { applyAction as applyOhSht, legalBids as ohShtBids, legalCards as ohShtCards, newOhShtGame, type Action as OhShtAction, type Seat as OhShtSeat } from '../engine/ohSht';
import { handle } from './api';
import type { Ids } from './rooms';
import { memoryStore } from './memory';
import { MAX_ACTIONS } from './protocol';
import { deleteRecords, getMine, listMine, memoryRecordsStore, unlinkRecords, writeRecord, RecordError, type RecordStore } from './records';

/**
 * Deterministic ids, so the tests read the same every run. The stub hash, as
 * in `rooms.test.ts`, has to *not contain its input* the way a real digest
 * does not — otherwise "never stores the raw id" would pass by accident.
 */
function testIds(): Ids {
  let n = 0;
  return {
    roomId: () => `ROOM${(++n).toString().padStart(2, '0')}`,
    token: () => `tok-${++n}`,
    hash: (v) => `sha:${[...v].map((c) => c.charCodeAt(0).toString(16)).join('')}`,
    random: () => 0.5,
  };
}

let store: RecordStore;
let ids: Ids;
const T0 = 1_700_000_000_000; // 2023-11-14T22:13:20.000Z

beforeEach(() => {
  store = memoryRecordsStore();
  ids = testIds();
});

/** Plays a whole, legal German Whist game with the simplest possible agent —
 *  always the first legal card — and returns it as a record write's log.
 *  `steps` truncates it, for tests that want a game still in progress. */
function whistLog(seed: number, dealer: number, steps = Infinity): { seat: number; action: unknown }[] {
  const firstLeader = other(dealer as PlayerId);
  let state = newWhistGame(seed, firstLeader);
  const log: { seat: number; action: unknown }[] = [];
  while (state.phase !== 'over' && log.length < steps) {
    const seat = state.turn;
    const card = legalPlays(state, seat)[0]!;
    const action: WhistAction = { type: 'play', card };
    state = playCard(state, card);
    log.push({ seat, action });
  }
  return log;
}

function seats(playerId: string | null = null) {
  return [
    { kind: 'human', playerId },
    { kind: 'ai', difficulty: 'medium' },
  ];
}

describe('writing a record', () => {
  it('stores a valid record and reports it complete', async () => {
    const log = whistLog(42, 1);
    const r = await writeRecord(store, ids, T0, { id: 'game-0001', game: 'german-whist', seed: 42, dealer: 1, actions: log, seats: seats() });
    expect(r.complete).toBe(true);
    expect(r.index).toBe(log.length);

    const stored = (await store.get('game-0001'))!;
    expect(stored.result.winner).not.toBeNull();
    expect(stored.date).toBe('2023-11-14');
  });

  it('keeps the site it was played on, and nothing it does not know (the owner, 2026-10-24)', async () => {
    const log = whistLog(42, 1);
    await writeRecord(store, ids, T0, { id: 'game-ch01', game: 'german-whist', seed: 42, dealer: 1, actions: log, seats: seats(), channel: 'pre' });
    expect((await store.get('game-ch01'))!.channel).toBe('pre');
    await writeRecord(store, ids, T0, { id: 'game-ch02', game: 'german-whist', seed: 42, dealer: 1, actions: log, seats: seats(), channel: 'staging-x' });
    expect((await store.get('game-ch02'))!.channel).toBeUndefined();
  });

  it('keeps the algorithm that chose each AI move (plan 17), and refuses one it does not know', async () => {
    const log = whistLog(42, 1).map((a) => (a.seat === 1 ? { ...a, by: 'chart' } : a));
    await writeRecord(store, ids, T0, { id: 'game-by01', game: 'german-whist', seed: 42, dealer: 1, actions: log, seats: seats() });
    const stored = (await store.get('game-by01'))!;
    expect(stored.actions.filter((a) => a.seat === 1).every((a) => a.by === 'chart')).toBe(true);
    expect(stored.actions.filter((a) => a.seat === 0).every((a) => a.by === undefined)).toBe(true);
    const bad = log.map((a, i) => (i === 1 ? { ...a, by: 'grandmaster' } : a));
    await expect(writeRecord(store, ids, T0, { id: 'game-by02', game: 'german-whist', seed: 42, dealer: 1, actions: bad, seats: seats() })).rejects.toMatchObject({ status: 400 });
  });

  it('still accepts a game played against Random or Chart, which the app no longer offers (2026-10-14)', async () => {
    for (const old of ['random', 'chart']) {
      const log = whistLog(44, 1).map((a) => (a.seat === 1 ? { ...a, by: old } : a));
      const oldSeats = [{ kind: 'human', playerId: null }, { kind: 'ai', difficulty: old }];
      await writeRecord(store, ids, T0, { id: `game-old-${old}`, game: 'german-whist', seed: 44, dealer: 1, actions: log, seats: oldSeats });
      const stored = (await store.get(`game-old-${old}`))!;
      expect(stored.seats[1]).toEqual({ kind: 'ai', difficulty: old });
      expect(stored.actions.filter((a) => a.seat === 1).every((a) => a.by === old)).toBe(true);
    }
  });

  it('keeps a lab engine as the algorithm and the seat (notebook 104), and still refuses a name it does not know', async () => {
    const log = whistLog(43, 1).map((a) => (a.seat === 1 ? { ...a, by: 'mo-ismcts/medium' } : a));
    const labSeats = [{ kind: 'human', playerId: null }, { kind: 'ai', difficulty: 'mo-ismcts/medium' }];
    await writeRecord(store, ids, T0, { id: 'game-lab1', game: 'german-whist', seed: 43, dealer: 1, actions: log, seats: labSeats });
    const stored = (await store.get('game-lab1'))!;
    expect(stored.actions.filter((a) => a.seat === 1).every((a) => a.by === 'mo-ismcts/medium')).toBe(true);
    expect(stored.seats[1]).toEqual({ kind: 'ai', difficulty: 'mo-ismcts/medium' });
    const bad = log.map((a, i) => (i === 1 ? { ...a, by: 'mo-ismcts/blind' } : a));
    await expect(writeRecord(store, ids, T0, { id: 'game-lab2', game: 'german-whist', seed: 43, dealer: 1, actions: bad, seats: labSeats })).rejects.toMatchObject({ status: 400 });
  });

  it('rejects an action the engine says is illegal', async () => {
    const log = whistLog(42, 1, 3);
    // Whatever seat 0 holds, the ace of spades is unlikely to be legal on an
    // arbitrary trick — and if it ever were, replay would just accept it, so
    // this also has to check the write is refused for the *right* reason.
    const tampered = [...log.slice(0, 2), { seat: log[2]!.seat, action: { type: 'play', card: 'AS' } }];
    await expect(
      writeRecord(store, ids, T0, { id: 'game-0002', game: 'german-whist', seed: 42, dealer: 1, actions: tampered, seats: seats() }),
    ).rejects.toMatchObject({ status: 400 });
    expect(await store.get('game-0002')).toBeNull();
  });

  it('keeps a game as it goes, and lets it only carry on (records.md rule 6)', async () => {
    const full = whistLog(7, 0);
    const part = full.slice(0, 10);
    const first = await writeRecord(store, ids, T0, { id: 'game-0003', game: 'german-whist', seed: 7, dealer: 0, actions: part, seats: seats() });
    expect(first).toMatchObject({ index: 10, complete: false });
    expect((await store.get('game-0003'))!.complete).toBe(false);
    // Further along: accepted, and finished at the end.
    const done = await writeRecord(store, ids, T0, { id: 'game-0003', game: 'german-whist', seed: 7, dealer: 0, actions: full, seats: seats() });
    expect(done).toMatchObject({ index: full.length, complete: true });
    // Never backwards, and a finished game never changes.
    await expect(
      writeRecord(store, ids, T0, { id: 'game-0003', game: 'german-whist', seed: 7, dealer: 0, actions: part, seats: seats() }),
    ).rejects.toThrow(/does not match/);
    expect((await store.get('game-0003'))!.actions).toHaveLength(full.length);
  });

  it('carries a game on when the algorithm behind a stored move is named only later, and keeps one once named', async () => {
    const bare = whistLog(7, 0);
    const named = bare.map((a) => (a.seat === 1 ? { ...a, by: 'medium' } : a));
    const last = named.findIndex((a, i) => i > 8 && a.seat === 1);
    const write = (actions: unknown) => writeRecord(store, ids, T0, { id: 'game-late', game: 'german-whist', seed: 7, dealer: 0, actions, seats: seats() });
    // A hand ended by an AI's card whose algorithm the browser had not heard yet.
    await write([...named.slice(0, last), bare[last]]);
    expect(await write(named)).toMatchObject({ index: named.length, complete: true });
    expect((await store.get('game-late'))!.actions[last]).toMatchObject({ by: 'medium' });
    await write(bare);
    expect((await store.get('game-late'))!.actions[last]).toMatchObject({ by: 'medium' });
  });

  it('dates a game by the day in US Eastern time, in winter and in summer', async () => {
    const dated = async (id: string, at: string) => {
      await writeRecord(store, ids, Date.parse(at), { id, game: 'german-whist', seed: 7, dealer: 0, actions: whistLog(7, 0), seats: seats() });
      const r = (await store.get(id))!;
      expect(r.zone).toBe('America/New_York');
      return r.date;
    };
    expect(await dated('game-day1', '2026-12-30T04:59:00Z')).toBe('2026-12-29');
    expect(await dated('game-day2', '2026-12-30T05:00:00Z')).toBe('2026-12-30');
    expect(await dated('game-day3', '2026-07-02T03:59:00Z')).toBe('2026-07-01');
    expect(await dated('game-day4', '2026-07-02T04:00:00Z')).toBe('2026-07-02');
  });

  it('leaves an older record in UTC, as it was dated', async () => {
    const log = whistLog(7, 0);
    const write = (actions: unknown) => writeRecord(store, ids, T0, { id: 'game-old1', game: 'german-whist', seed: 7, dealer: 0, actions, seats: seats() });
    await write(log.slice(0, 10));
    const { zone: _zone, ...old } = (await store.get('game-old1'))!;
    await store.put({ ...old, date: '2023-11-15' }, [], []);
    await write(log);
    const r = (await store.get('game-old1'))!;
    expect(r).toMatchObject({ date: '2023-11-15', complete: true });
    expect(r.zone).toBeUndefined();
  });

  it('refuses a write that rewrites what is stored', async () => {
    const log = whistLog(7, 0, 10);
    await writeRecord(store, ids, T0, { id: 'game-0013', game: 'german-whist', seed: 7, dealer: 0, actions: log.slice(0, 6), seats: seats() });
    const other = whistLog(8, 0, 10);
    await expect(
      writeRecord(store, ids, T0, { id: 'game-0013', game: 'german-whist', seed: 7, dealer: 0, actions: other, seats: seats() }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('refuses an empty game', async () => {
    await expect(writeRecord(store, ids, T0, { id: 'game-0023', game: 'german-whist', seed: 7, dealer: 0, actions: [], seats: seats() })).rejects.toThrow(/nothing/);
  });

  it('accepts the same finished game again, keeping its first date', async () => {
    const log = whistLog(7, 0);
    await writeRecord(store, ids, T0, { id: 'game-0004', game: 'german-whist', seed: 7, dealer: 0, actions: log, seats: seats() });
    const r = await writeRecord(store, ids, T0 + 86_400_000, { id: 'game-0004', game: 'german-whist', seed: 7, dealer: 0, actions: log, seats: seats() });
    expect(r.index).toBe(log.length);
    expect((await store.get('game-0004'))!.date).toBe('2023-11-14');
  });

  it('refuses a different game under a stored id', async () => {
    await writeRecord(store, ids, T0, { id: 'game-0014', game: 'german-whist', seed: 7, dealer: 0, actions: whistLog(7, 0), seats: seats() });
    await expect(
      writeRecord(store, ids, T0, { id: 'game-0014', game: 'german-whist', seed: 7, dealer: 1, actions: whistLog(7, 1), seats: seats() }),
    ).rejects.toThrow(/does not match/);
    const other = whistLog(8, 0);
    await expect(
      writeRecord(store, ids, T0, { id: 'game-0014', game: 'german-whist', seed: 7, dealer: 0, actions: other, seats: seats() }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('never stores names, tokens, room codes or exact times', async () => {
    const log = whistLog(1, 1);
    await writeRecord(store, ids, T0, {
      id: 'game-0005',
      game: 'german-whist',
      seed: 1,
      dealer: 1,
      actions: log,
      seats: seats('a-players-secret-id'),
      assisted: false,
    });
    const dump = JSON.stringify(await store.get('game-0005'));
    expect(dump).not.toMatch(/token|room|name/i);
    // T0 has a real hour and minute in it; the record must not carry them.
    expect(dump).not.toContain('22:13');
  });

  it('stores only the hash of a linked player, never the id itself', async () => {
    const log = whistLog(2, 1);
    await writeRecord(store, ids, T0, { id: 'game-0006', game: 'german-whist', seed: 2, dealer: 1, actions: log, seats: seats('secret-abc') });
    const dump = JSON.stringify(await store.get('game-0006'));
    expect(dump).not.toContain('secret-abc');
    expect(dump).toContain(ids.hash('secret-abc'));
  });

  it('stores an unlinked seat with no player at all', async () => {
    const log = whistLog(3, 1);
    await writeRecord(store, ids, T0, { id: 'game-0007', game: 'german-whist', seed: 3, dealer: 1, actions: log, seats: seats(null) });
    const stored = (await store.get('game-0007'))!;
    expect(stored.seats[0]).toEqual({ kind: 'human', playerHash: null });
    expect(await store.listLinked(ids.hash('secret-abc'))).toEqual([]);
  });

  it('marks a game assisted for good once any write says so', async () => {
    const log = whistLog(4, 1);
    await writeRecord(store, ids, T0, {
      id: 'game-0008',
      game: 'german-whist',
      seed: 4,
      dealer: 1,
      actions: log,
      seats: seats(),
      assisted: true,
    });
    await writeRecord(store, ids, T0, { id: 'game-0008', game: 'german-whist', seed: 4, dealer: 1, actions: log, seats: seats(), assisted: false });
    expect((await store.get('game-0008'))!.assisted).toBe(true);
  });

  it('refuses a game it has never heard of', async () => {
    await expect(writeRecord(store, ids, T0, { id: 'game-0009', game: 'bridge', seed: 1, dealer: 0, actions: [], seats: [] })).rejects.toThrow(
      /unknown game/,
    );
  });

  // Oh Sh*t (plan 20, turn 3): five seats, ten hands, written as a room writes it, hand by hand.
  it('stores a whole game of Oh Sh*t, written after every hand, and names a winner', async () => {
    const dealer: OhShtSeat = 2;
    let state = newOhShtGame(77, dealer);
    const log: { seat: number; action: OhShtAction }[] = [];
    const ends: number[] = [];
    while (state.phase !== 'over') {
      const seat = state.phase === 'handOver' ? state.dealer : state.turn;
      // The simplest legal agent: the last bid it may make (never the Dealer's forbidden one), the first card it may play.
      const action: OhShtAction =
        state.phase === 'handOver' ? { type: 'next' } : state.phase === 'bid' ? { type: 'bid', bid: ohShtBids(state, seat).at(-1)! } : { type: 'play', card: ohShtCards(state, seat)[0]! };
      state = applyOhSht(state, action);
      log.push({ seat, action });
      if (state.phase === 'handOver' || state.phase === 'over') ends.push(log.length);
    }
    expect(ends).toHaveLength(10);
    const five = [{ kind: 'human', playerId: null }, ...Array.from({ length: 4 }, () => ({ kind: 'ai', difficulty: 'medium' }))];
    for (const end of ends) {
      const r = await writeRecord(store, ids, T0, { id: 'game-oh01', game: 'oh-sht', seed: 77, dealer, actions: log.slice(0, end), seats: five });
      expect(r.index).toBe(end);
      expect(r.complete).toBe(end === log.length);
    }
    const stored = (await store.get('game-oh01'))!;
    expect(stored.result.score).toEqual([...state.score]);
    expect(stored.result.winner).toBe(state.winners[0]);
    expect(state.winners.every((w) => state.score[w] === Math.max(...state.score))).toBe(true);
  });

  it('refuses the Dealer\'s forbidden bid in Oh Sh*t', async () => {
    const dealer: OhShtSeat = 4;
    let state = newOhShtGame(5, dealer);
    const log: { seat: number; action: OhShtAction }[] = [];
    for (let i = 0; i < 4; i++) {
      const seat = state.turn;
      const action: OhShtAction = { type: 'bid', bid: 0 };
      state = applyOhSht(state, action);
      log.push({ seat, action });
    }
    // Hand 1 is one card each. Four bids of 0: a fifth of 1 would make the bids add up to the hand, so the Dealer may not say it.
    log.push({ seat: dealer, action: { type: 'bid', bid: 1 } });
    const five = [{ kind: 'human', playerId: null }, ...Array.from({ length: 4 }, () => ({ kind: 'ai', difficulty: 'medium' }))];
    await expect(writeRecord(store, ids, T0, { id: 'game-oh02', game: 'oh-sht', seed: 5, dealer, actions: log, seats: five })).rejects.toThrow(/illegal/);
  });

  it('caps how many actions a single write may carry', async () => {
    const huge = Array.from({ length: MAX_ACTIONS + 1 }, (_, i) => ({ seat: i % 2, action: { type: 'play', card: 'AS' } }));
    await expect(
      writeRecord(store, ids, T0, { id: 'game-0010', game: 'german-whist', seed: 1, dealer: 0, actions: huge, seats: seats() }),
    ).rejects.toThrow(/too many actions/);
  });
});

describe('deleting a player', () => {
  async function seeded() {
    const alice = whistLog(10, 1);
    const bob = whistLog(11, 1);
    const unlinked = whistLog(12, 1);
    await writeRecord(store, ids, T0, { id: 'alice-0001', game: 'german-whist', seed: 10, dealer: 1, actions: alice, seats: seats('alice') });
    await writeRecord(store, ids, T0, { id: 'bob-00001', game: 'german-whist', seed: 11, dealer: 1, actions: bob, seats: seats('bob') });
    await writeRecord(store, ids, T0, { id: 'nobody-001', game: 'german-whist', seed: 12, dealer: 1, actions: unlinked, seats: seats(null) });
  }

  it('removes exactly that player, leaving others and unlinked games in place', async () => {
    await seeded();
    const r = await deleteRecords(store, ids, { playerId: 'alice' });
    expect(r.deleted).toBe(1);
    expect(await store.get('alice-0001')).toBeNull();
    expect(await store.get('bob-00001')).not.toBeNull();
    expect(await store.get('nobody-001')).not.toBeNull();
    expect(await store.listLinked(ids.hash('alice'))).toEqual([]);
  });

  it('does nothing to a player with no records', async () => {
    await seeded();
    const r = await deleteRecords(store, ids, { playerId: 'carol' });
    expect(r.deleted).toBe(0);
    expect(await store.get('alice-0001')).not.toBeNull();
  });

  it('insists on a player id', async () => {
    await expect(deleteRecords(store, ids, {})).rejects.toThrow(RecordError);
    await expect(deleteRecords(store, ids, { playerId: '' })).rejects.toThrow(/player id/);
  });
});

describe('reading your own games back (the lab)', () => {
  const DAY = 24 * 3600 * 1000;
  /** Two people at the table: you, and a friend, both Keep stats. */
  const together = (a: string, b: string) => [
    { kind: 'human', playerId: a },
    { kind: 'human', playerId: b },
  ];

  it('lists your games, newest first, with your seat marked and nobody’s hash', async () => {
    await writeRecord(store, ids, T0, { id: 'old-game-1', game: 'german-whist', seed: 30, dealer: 1, actions: whistLog(30, 1), seats: seats('alice') });
    await writeRecord(store, ids, T0 + 3 * DAY, { id: 'new-game-1', game: 'german-whist', seed: 31, dealer: 1, actions: whistLog(31, 1), seats: together('bob', 'alice') });
    await writeRecord(store, ids, T0, { id: 'bobs-game1', game: 'german-whist', seed: 32, dealer: 1, actions: whistLog(32, 1), seats: seats('bob') });
    const { games } = await listMine(store, ids, T0 + 4 * DAY, { playerId: 'alice' });
    expect(games.map((g) => g.id)).toEqual(['new-game-1', 'old-game-1']);
    expect(games[0]!.seats).toEqual([
      { kind: 'human', you: false },
      { kind: 'human', you: true },
    ]);
    expect(games[1]!.moves).toBe(52);
    expect(JSON.stringify(games)).not.toMatch(/sha:|playerHash|alice|bob/);
  });

  it('gives back one of your games whole, and nobody else’s', async () => {
    const log = whistLog(33, 1);
    await writeRecord(store, ids, T0, { id: 'mine-0001', game: 'german-whist', seed: 33, dealer: 1, actions: log, seats: seats('alice') });
    await writeRecord(store, ids, T0, { id: 'theirs-001', game: 'german-whist', seed: 34, dealer: 1, actions: whistLog(34, 1), seats: seats('bob') });
    await writeRecord(store, ids, T0, { id: 'anon-0001', game: 'german-whist', seed: 35, dealer: 1, actions: whistLog(35, 1), seats: seats(null) });
    const { game } = await getMine(store, ids, T0, { playerId: 'alice', id: 'mine-0001' });
    expect(game.seed).toBe(33);
    expect(game.actions.length).toBe(log.length);
    expect(game.seats[0]).toEqual({ kind: 'human', you: true });
    expect(JSON.stringify(game)).not.toMatch(/sha:|playerHash/);
    // Not yours and not there answer the same.
    await expect(getMine(store, ids, T0, { playerId: 'alice', id: 'theirs-001' })).rejects.toThrow(/no such game/);
    await expect(getMine(store, ids, T0, { playerId: 'alice', id: 'anon-0001' })).rejects.toThrow(/no such game/);
    await expect(getMine(store, ids, T0, { playerId: 'alice', id: 'nowhere-01' })).rejects.toThrow(/no such game/);
  });

  it('holds back an unfinished game with other people in it until it cannot still be being played', async () => {
    // The seed deals every hand to come: read mid-game, it would show the others' hands.
    await writeRecord(store, ids, T0, { id: 'live-room1', game: 'german-whist', seed: 36, dealer: 1, actions: whistLog(36, 1, 10), seats: together('alice', 'bob') });
    // Alone with the AIs, unfinished is fine: the seed is yours anyway.
    await writeRecord(store, ids, T0, { id: 'solo-part1', game: 'german-whist', seed: 37, dealer: 1, actions: whistLog(37, 1, 10), seats: seats('alice') });
    let { games } = await listMine(store, ids, T0, { playerId: 'alice' });
    expect(games.map((g) => g.id)).toEqual(['solo-part1']);
    await expect(getMine(store, ids, T0, { playerId: 'alice', id: 'live-room1' })).rejects.toThrow(/no such game/);
    ({ games } = await listMine(store, ids, T0 + 3 * DAY, { playerId: 'alice' }));
    expect(games.map((g) => g.id).sort()).toEqual(['live-room1', 'solo-part1']);
  });

  it('insists on a player id', async () => {
    await expect(listMine(store, ids, T0, {})).rejects.toThrow(/player id/);
    await expect(getMine(store, ids, T0, { id: 'mine-0001' })).rejects.toThrow(/player id/);
  });
});

describe('unlinking a player', () => {
  it('keeps their games but strips the link, leaving other seats alone', async () => {
    const log = whistLog(20, 1);
    const both = [
      { kind: 'human', playerId: 'alice' },
      { kind: 'human', playerId: 'bob' },
    ];
    await writeRecord(store, ids, T0, { id: 'pair-00001', game: 'german-whist', seed: 20, dealer: 1, actions: log, seats: both });
    await writeRecord(store, ids, T0, { id: 'alice-0002', game: 'german-whist', seed: 21, dealer: 1, actions: whistLog(21, 1), seats: seats('alice') });

    const r = await unlinkRecords(store, ids, { playerId: 'alice' });
    expect(r.unlinked).toBe(2);

    const pair = (await store.get('pair-00001'))!;
    expect(pair.actions).toHaveLength(log.length);
    expect(pair.seats).toEqual([
      { kind: 'human', playerHash: null },
      { kind: 'human', playerHash: ids.hash('bob') },
    ]);
    expect((await store.get('alice-0002'))!.seats[0]).toEqual({ kind: 'human', playerHash: null });
    expect(await store.listLinked(ids.hash('alice'))).toEqual([]);
    expect(await store.listLinked(ids.hash('bob'))).toEqual(['pair-00001']);

    // Unlinked games are anonymous now: deleting under the old id finds nothing.
    expect((await deleteRecords(store, ids, { playerId: 'alice' })).deleted).toBe(0);
    expect(await store.get('alice-0002')).not.toBeNull();
  });

  it('insists on a player id', async () => {
    await expect(unlinkRecords(store, ids, { playerId: '' })).rejects.toThrow(/player id/);
  });
});

describe('through the API', () => {
  it('answers 503 while records are switched off', async () => {
    const res = await handle(memoryStore(), testIds(), T0, { method: 'POST', path: 'records', query: {}, body: {} }, null);
    expect(res.status).toBe(503);
  });

  it('writes and deletes a record end to end', async () => {
    const records = memoryRecordsStore();
    const rooms = memoryStore();
    const apiIds = testIds();
    const log = whistLog(5, 1);

    const write = await handle(
      rooms,
      apiIds,
      T0,
      {
        method: 'POST',
        path: 'records',
        query: {},
        body: { id: 'api-000001', game: 'german-whist', seed: 5, dealer: 1, actions: log, seats: seats('via-api') },
      },
      records,
    );
    expect(write.status).toBe(200);
    expect((write.body as { index: number }).index).toBe(log.length);

    const unlink = await handle(rooms, apiIds, T0, { method: 'POST', path: 'records/unlink', query: {}, body: { playerId: 'nobody' } }, records);
    expect(unlink.status).toBe(200);
    expect((unlink.body as { unlinked: number }).unlinked).toBe(0);

    const del = await handle(rooms, apiIds, T0, { method: 'POST', path: 'records/delete', query: {}, body: { playerId: 'via-api' } }, records);
    expect(del.status).toBe(200);
    expect((del.body as { deleted: number }).deleted).toBe(1);
    expect(await records.get('api-000001')).toBeNull();
  });

  it('reads your games back through the two lab routes', async () => {
    const records = memoryRecordsStore();
    const rooms = memoryStore();
    await handle(rooms, ids, T0, { method: 'POST', path: 'records', query: {}, body: { id: 'lab-game-01', game: 'german-whist', seed: 40, dealer: 1, actions: whistLog(40, 1), seats: seats('alice') } }, records);
    const list = await handle(rooms, ids, T0, { method: 'POST', path: 'records/mine', query: {}, body: { playerId: 'alice' } }, records);
    expect(list.status).toBe(200);
    expect((list.body as { games: { id: string }[] }).games.map((g) => g.id)).toEqual(['lab-game-01']);
    const one = await handle(rooms, ids, T0, { method: 'POST', path: 'records/mine/game', query: {}, body: { playerId: 'alice', id: 'lab-game-01' } }, records);
    expect(one.status).toBe(200);
    expect((one.body as { game: { seed: number } }).game.seed).toBe(40);
    const theirs = await handle(rooms, ids, T0, { method: 'POST', path: 'records/mine/game', query: {}, body: { playerId: 'bob', id: 'lab-game-01' } }, records);
    expect(theirs.status).toBe(404);
  });

  it('refuses anything but POST', async () => {
    const res = await handle(memoryStore(), testIds(), T0, { method: 'GET', path: 'records', query: {}, body: {} }, memoryRecordsStore());
    expect(res.status).toBe(405);
  });
});
