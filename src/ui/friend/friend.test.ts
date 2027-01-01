// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { roomsClient } from '../../rooms/client';
import { GAME_KEYS, LOST_AFTER_MS, type GameKey, type RoomView, type TableMove } from '../../rooms/protocol';
import { LIMITS_MS } from '../../rooms/pace';
import { Friend } from './friend';
import { parseScript, SCRIPTS } from './script';
import { FRIEND_ROOM, pretendServer, type Line } from './server';

/** A table with two pretend friends at it, one in your place, on a clock the test turns. */
async function table(game: GameKey) {
  let now = 1_000_000;
  const clock = () => now;
  const server = pretendServer(clock);
  const lines: [Line, Line] = [{ down: false, lag: 0 }, { down: false, lag: 0 }];
  const [a, b] = lines.map((l) => roomsClient('/', server.fetchOver(l))) as [ReturnType<typeof roomsClient>, ReturnType<typeof roomsClient>];
  const you = await a.open(game, 'You', 5);
  const sam = await b.join(FRIEND_ROOM, 'Sam');
  const mid = () => 0.5;
  const friends = [
    new Friend(a, { room: FRIEND_ROOM, id: you.you, token: you.token, name: 'You' }, lines[0], lines[1], clock, mid),
    new Friend(b, { room: FRIEND_ROOM, id: sam.you, token: sam.token, name: 'Sam' }, lines[1], lines[0], clock, mid),
  ] as const;
  const watcher = roomsClient('/', server.fetchOver({ down: false, lag: 0 }));
  return {
    you: friends[0],
    sam: friends[1],
    see: async () => (await watcher.poll(FRIEND_ROOM, { since: 0 })) as { room: RoomView; actions: { seat: number; by?: string }[] },
    say: (m: TableMove) => a.move(FRIEND_ROOM, you.token, m),
    async pass(ms: number) {
      for (let t = 0; t < ms; t += 250) {
        now += 250;
        for (const f of friends) await f.tick();
      }
    },
  };
}

const sam = (room: RoomView) => room.people[1]!;

describe('the pretend friend', () => {
  it('knows every step of its own scripts, and names one it does not', () => {
    for (const name of Object.keys(SCRIPTS)) expect(parseScript(name).length).toBeGreaterThan(0);
    expect(parseScript('wait 2; rule to 100, ready')).toEqual([{ do: 'wait', ms: 2000 }, { do: 'rule', asked: 'to:100' }, { do: 'ready' }]);
    expect(() => parseScript('ready;juggle')).toThrow('juggle');
    expect(() => parseScript('wait')).toThrow('wait');
  });

  it.each(GAME_KEYS)('plays %s with somebody, past the opening deal', async (game) => {
    const t = await table(game);
    t.you.run('think 0.2');
    t.sam.run('think 0.2');
    await t.you.tell('ready');
    await t.pass(90_000);
    const { room, actions } = await t.see();
    // Dealt (and, for the short games, already over). Both people have moved, for themselves.
    expect(room.games.length).toBeGreaterThan(0);
    const seats = room.games[0]!.seats;
    for (const id of [0, 1]) expect(actions.some((a) => a.seat === seats.indexOf(id) && a.by === undefined)).toBe(true);
  });

  it('stays away once out of time, until told to come back', async () => {
    const t = await table('german-whist');
    t.you.run('think 0.2');
    t.sam.run('until turn;hold;until away;wait 3;go');
    await t.you.tell('ready');
    let away = 0;
    for (let i = 0; i < 400 && away === 0; i++) {
      await t.pass(250);
      const { room, actions } = await t.see();
      const seat = room.games[0]?.seats.indexOf(1) ?? 0;
      // Your browser's part (turnClock.ts), which no friend plays.
      await t.say({ type: 'timeup', game: 0, index: actions.length, seat, owed: 'play' });
      if (sam(room).role === 'lapsed') away = i;
    }
    expect(away).toBeGreaterThan(LIMITS_MS.medium.play / 250);
    await t.pass(1500);
    expect(sam((await t.see()).room).role).toBe('lapsed');
    await t.pass(4000);
    expect(sam((await t.see()).room).role).toBe('seated');
  });

  it('says it has chosen before the game reaches it, and never what', async () => {
    const t = await table('hearts');
    t.you.run('hold');
    t.sam.run('think 0.2');
    await t.you.tell('ready');
    let seen: { from: number; seats: number[] } | null = null;
    for (let i = 0; i < 200 && !seen; i++) {
      await t.pass(250);
      const { room } = await t.see();
      // A table whose Dealer is you waits for your deal.
      if (room.phase === 'playing' && !room.games[0]!.dealt) await t.say({ type: 'deal', game: 0 });
      seen = room.games[0]?.chosen ?? null;
      const sams = room.games[0]?.seats.indexOf(1);
      if ((await t.see()).actions.some((a) => a.seat === sams)) break;
    }
    const { room, actions } = await t.see();
    const seat = room.games[0]!.seats.indexOf(1);
    expect(seen?.seats.includes(seat) || actions.some((a) => a.seat === seat)).toBe(true);
  });

  it('is Ready once you are, and takes it back when told', async () => {
    const t = await table('hearts');
    await t.pass(3000);
    expect(sam((await t.see()).room).ready).toBe(false);
    await t.sam.tell('ready');
    await t.pass(500);
    expect(sam((await t.see()).room).ready).toBe(true);
    await t.sam.tell('unready');
    await t.you.tell('ready');
    await t.pass(10_000);
    expect((await t.see()).room.phase).toBe('seating');
  });

  it('changes a rule, which clears your Ready', async () => {
    const t = await table('hearts');
    await t.sam.tell('unready');
    await t.you.tell('ready');
    await t.pass(500);
    await t.sam.tell('rule to 100');
    const { room } = await t.see();
    expect(room.rules).toEqual({ to: 100 });
    expect(room.ruleNews?.by).toBe(1);
    expect(room.people[0]!.ready).toBe(false);
  });

  it('is lost once quiet for long enough, not before, and comes back to its seat', async () => {
    const t = await table('hearts');
    await t.you.tell('ready');
    await t.pass(8000);
    await t.sam.tell('quiet');
    await t.pass(LOST_AFTER_MS - 12_000);
    expect(sam((await t.see()).room).role).toBe('seated');
    await t.pass(14_000);
    expect(sam((await t.see()).room).role).toBe('lapsed');
    await t.sam.tell('back');
    await t.pass(1000);
    expect(sam((await t.see()).room).role).toBe('seated');
  });

  it('invited to a hand being played, takes an AI’s seat; leaves it for the AI, and the table knows at once', async () => {
    let now = 1_000_000;
    const clock = () => now;
    const server = pretendServer(clock);
    const line: Line = { down: false, lag: 0 };
    const client = roomsClient('/', server.fetchOver({ down: false, lag: 0 }));
    const theirs = roomsClient('/', server.fetchOver(line));
    const you = await client.open('hearts', 'You', 5);
    await client.move(FRIEND_ROOM, you.token, { type: 'ready', ready: true });
    const look = async () => (await client.poll(FRIEND_ROOM, { since: 0, token: you.token })).room as RoomView;
    for (let i = 0; i < 40 && (await look()).phase !== 'playing'; i++) now += 500;
    const joined = await theirs.join(FRIEND_ROOM, 'Sam');
    const f = new Friend(theirs, { room: FRIEND_ROOM, id: joined.you, token: joined.token, name: 'Sam' }, line, { down: false, lag: 0 }, clock, () => 0.5, () => server.heard(FRIEND_ROOM, joined.you, LOST_AFTER_MS + 1));
    expect((await look()).games[0]!.seats).not.toContain(joined.you);
    const pass = async () => {
      for (let i = 0; i < 8; i++) {
        now += 250;
        await f.tick();
      }
    };
    await pass();
    await f.tell('take');
    await pass();
    expect((await look()).games[0]!.seats).toContain(joined.you);
    await f.tell('leave');
    await f.tick();
    expect((await look()).people.find((p) => p.id === joined.you)?.role).toBe('lapsed');
  });

  it('holds its move until told to go', async () => {
    const t = await table('german-whist');
    await t.sam.tell('hold');
    await t.you.tell('ready');
    await t.pass(60_000);
    const before = (await t.see()).actions.length;
    await t.pass(20_000);
    expect((await t.see()).actions.length).toBe(before);
    await t.sam.tell('go');
    await t.pass(20_000);
    expect((await t.see()).actions.length).toBeGreaterThan(before);
  });

  it('runs a script to its end, then follows along', async () => {
    const t = await table('hearts');
    t.sam.run('dither');
    const said = new Set<string>();
    for (let i = 0; i < 60; i++) {
      await t.pass(250);
      said.add(String(sam((await t.see()).room).ready));
    }
    expect([...said].sort()).toEqual(['false', 'true']);
    expect(sam((await t.see()).room).ready).toBe(true);
  });
});
