// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rooms, end to end against the in-memory store: arriving, readying, the
 * draw, playing, losing a player and getting them back, and the next game.
 *
 * The properties multiplayer rests on get the most attention: an append at a
 * taken index fails rather than overwriting, nobody can play someone else's
 * seat, and the table moves on without anyone who has gone quiet.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { legalPlays, newGame as newWhistGame, other, playCard, type Action as WhistAction, type PlayerId } from '../engine/germanWhist';
import { memoryStore } from './memory';
import { CAST_SIZE, GAME_OVER_MS, LOST_AFTER_MS, LOST_WARNING_MS, RESOLVE_MS, type GameKey, type RoomView, type TableMove } from './protocol';
import { memoryRecordsStore, type RecordStore } from './records';
import { appendAction, createRoom, joinRoom, moveRoom, pollRoom, RoomError, type Ids, type RoomStore } from './rooms';
import { LIMITS_MS } from './pace';
import { drawCast } from './table';

/**
 * Deterministic ids, so the tests read the same every run. The stub hash has
 * to *not contain its input*, the way a real digest does not — otherwise the
 * "never stores the token" test passes by accident.
 */
function testIds(): Ids {
  let n = 0;
  let r = 0.123;
  return {
    roomId: () => `ROOM${(++n).toString().padStart(2, '0')}`,
    token: () => `tok-${++n}`,
    hash: (v) => `sha:${[...v].map((c) => c.charCodeAt(0).toString(16)).join('')}`,
    random: () => (r = (r * 9301 + 0.49297) % 1),
  };
}

let store: RoomStore & { rooms: Map<string, unknown> };
let ids: Ids;
let now: number;

beforeEach(() => {
  store = memoryStore();
  ids = testIds();
  now = 1_700_000_000_000;
});

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RoomError) return e.status;
    throw e;
  }
  return 200;
};

/** A table: the host and `guests` more, all present. */
async function sitDown(game: GameKey, guests: string[] = []) {
  const host = await createRoom(store, ids, now, { game, name: 'Host', seed: 42, channel: 'pre' });
  const id = host.room.room;
  const people = [{ you: host.you, token: host.token }];
  for (const name of guests) {
    const g = await joinRoom(store, ids, now, id, { name });
    people.push({ you: g.you, token: g.token });
  }
  return { id, people };
}

const move = (id: string, token: string, m: TableMove, records?: RecordStore) => moveRoom(store, ids, now, id, { token, ...m }, records);
const poll = (id: string, token?: string, game?: number, since = 0) => pollRoom(store, ids, now, id, { token, game, since });
const at = (room: RoomView, you: number) => room.people.find((p) => p.id === you)!;

/** A browser reports the game over, and the gloat runs its course: back to seating. */
async function finish(id: string, token: string, game: number, winners: number[], lastDealer: number) {
  await move(id, token, { type: 'over', game, winners, lastDealer });
  now += GAME_OVER_MS;
  return (await poll(id, token)).room;
}

/** Everyone readies, the clock passes the resolving window, and a poll deals the game. */
async function playTheNextGame(id: string, people: { token: string }[]) {
  for (const p of people) await move(id, p.token, { type: 'ready', ready: true });
  now += RESOLVE_MS;
  return (await poll(id, people[0]!.token)).room;
}

describe('arriving', () => {
  it('opens a room with you seated at it, and never stores your token', async () => {
    const r = await createRoom(store, ids, now, { game: 'hearts', name: 'Remy' });
    expect(r.you).toBe(0);
    expect(at(r.room, 0)).toMatchObject({ name: 'Remy', role: 'seated', ready: false });
    expect(r.room.phase).toBe('seating');
    expect(JSON.stringify([...store.rooms.values()])).not.toContain(r.token);
  });

  it('seats you when you follow the link — no picking a chair', async () => {
    const { id } = await sitDown('hearts');
    const g = await joinRoom(store, ids, now, id, { name: 'Miriam' });
    expect(at(g.room, g.you)).toMatchObject({ name: 'Miriam', role: 'seated' });
    expect(g.room.seating.filter((s) => s !== null)).toHaveLength(2);
  });

  it('knows you when you come back with your token', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const again = await joinRoom(store, ids, now, id, { name: 'Rach', token: people[1]!.token });
    expect(again.you).toBe(people[1]!.you);
    expect(again.room.people).toHaveLength(2);
    expect(at(again.room, again.you).name).toBe('Rach');
  });

  it('makes a late arrival watch, then seats them at the next seating', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await playTheNextGame(id, people);
    const late = await joinRoom(store, ids, now, id, { name: 'Sam' });
    expect(at(late.room, late.you).role).toBe('watching');
    await finish(id, people[0]!.token, 0, [0], 3);
    expect(at((await poll(id, late.token)).room, late.you).role).toBe('seated');
  });

  it('refuses a game it does not know and a room that does not exist', async () => {
    expect(await refusal(createRoom(store, ids, now, { game: 'bridge' }))).toBe(400);
    expect(await refusal(pollRoom(store, ids, now, 'NOPE00', {}))).toBe(404);
  });
});

describe('seeded creation (docs/plans/02-unify.md)', () => {
  /** A real-seat German Whist log for seed/dealer, to splice straight in. */
  function whistActions(seed: number, dealer: number): { seat: number; action: WhistAction }[] {
    let state = newWhistGame(seed, other(dealer as PlayerId));
    const log: { seat: number; action: WhistAction }[] = [];
    while (state.phase !== 'over') {
      const seat = state.turn;
      const action: WhistAction = { type: 'play', card: legalPlays(state, seat)[0]! };
      state = playCard(state, action.card);
      log.push({ seat, action });
    }
    return log;
  }

  it('opens already playing the seeded deal, with its log in place', async () => {
    const actions = whistActions(42, 1).slice(0, 3);
    const r = await createRoom(store, ids, now, { game: 'german-whist', name: 'You', seed: 42, dealer: 1, actions });
    expect(r.room.phase).toBe('playing');
    const game = r.room.games[0]!;
    expect(game).toMatchObject({ number: 0, seed: 42, dealer: 1, dealt: true, over: false });
    expect(game.seats).toContain(r.you);
    const polled = await poll(r.room.room, r.token, 0, 0);
    expect(polled.actions.map((a) => ({ seat: a.seat, action: a.action }))).toEqual(actions);
  });

  it('leaves you in the seat you were dealt, whatever the draw', async () => {
    for (const game of ['german-whist', 'hearts'] as const) {
      for (let i = 0; i < 20; i++) {
        const r = await createRoom(store, ids, now, { game, name: 'You', seed: 42, dealer: 1, actions: [] });
        expect(r.room.games[0]!.seats.indexOf(r.you)).toBe(0);
      }
    }
  });

  it('refuses a seat out of range, or an action missing from the body', async () => {
    expect(await refusal(createRoom(store, ids, now, { game: 'german-whist', seed: 42, dealer: 1, actions: [{ seat: 5, action: { type: 'play', card: 'AS' } }] }))).toBe(400);
    expect(await refusal(createRoom(store, ids, now, { game: 'german-whist', seed: 42, dealer: 1, actions: [{ seat: 0 }] }))).toBe(400);
  });

  it('a second person joining mid-hand watches, and is seated at the next seating', async () => {
    const log = whistActions(42, 1);
    const r = await createRoom(store, ids, now, { game: 'german-whist', name: 'You', seed: 42, dealer: 1, actions: log.slice(0, 4) });
    const id = r.room.room;
    const guest = await joinRoom(store, ids, now, id, { name: 'Miriam' });
    expect(at(guest.room, guest.you).role).toBe('watching');

    // The seeded hand plays out and ends; the winner reports it.
    const winner = (() => {
      let state = newWhistGame(42, other(1 as PlayerId));
      for (const { action } of log) state = playCard(state, action.card);
      return state.winner!;
    })();
    const game = r.room.games[0]!;
    const winnerToken = game.seats[winner] === guest.you ? guest.token : r.token;
    await finish(id, winnerToken, 0, [winner], 1);
    expect(at((await poll(id, guest.token)).room, guest.you).role).toBe('seated');
  });
});

describe('seating', () => {
  it('deals once everyone is Ready and the resolving window has passed', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[0]!.token, { type: 'ready', ready: true });
    expect((await poll(id)).room.resolveIn).toBeNull();
    const all = await move(id, people[1]!.token, { type: 'ready', ready: true });
    expect(all.resolveIn).toBe(RESOLVE_MS);
    now += RESOLVE_MS - 1;
    expect((await poll(id)).room.phase).toBe('seating');
    now += 1;
    const r = (await poll(id)).room;
    expect(r.phase).toBe('playing');
    expect(r.games).toHaveLength(1);
    expect(r.games[0]!.seats.filter((s) => s === null)).toHaveLength(2);
  });

  it('deals at once for one player: Ready is Deal', async () => {
    const { id, people } = await sitDown('euchre');
    const r = await move(id, people[0]!.token, { type: 'ready', ready: true });
    expect(r.phase).toBe('playing');
    expect(r.games[0]!.game).toBe('euchre');
  });

  it('un-readies you when you change your vote, but not when someone shuffles', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[0]!.token, { type: 'ready', ready: true });
    await move(id, people[1]!.token, { type: 'ready', ready: true });
    let r = await move(id, people[1]!.token, { type: 'shuffle' });
    expect(r.people.every((p) => p.ready)).toBe(true);
    r = await move(id, people[0]!.token, { type: 'vote', vote: 'euchre' });
    expect(at(r, people[0]!.you).ready).toBe(false);
    expect(r.resolveIn).toBeNull();
  });

  it('keeps shuffling open during the resolving window', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    for (const p of people) await move(id, p.token, { type: 'ready', ready: true });
    const before = (await poll(id)).room.seating;
    const after = await move(id, people[1]!.token, { type: 'shuffle' });
    expect(after.phase).toBe('seating');
    expect(after.seating).not.toEqual(before);
  });

  it('keeps every vote secret but your own until the draw', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[1]!.token, { type: 'vote', vote: 'euchre' });
    const host = await move(id, people[0]!.token, { type: 'shuffle' });
    const miriam = await move(id, people[1]!.token, { type: 'shuffle' });
    // The host can't tell Miriam voted, nor for what; Miriam sees her own vote.
    expect(host.people.every((p) => p.vote === null)).toBe(true);
    expect(host.ballot.find((o) => o.game === 'euchre')!.votes).toEqual([]);
    expect(host.ballot.flatMap((o) => o.votes)).toEqual([people[0]!.you]);
    expect(at(miriam, people[1]!.you).vote).toBe('euchre');
    expect(miriam.ballot.find((o) => o.game === 'euchre')!.votes).toEqual([people[1]!.you]);
    expect(miriam.ballot.flatMap((o) => o.votes)).toEqual([people[1]!.you]);
  });

  it('draws a disputed game, the same way every time, and says it was a draw', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[1]!.token, { type: 'vote', vote: 'euchre' });
    const r = await playTheNextGame(id, people);
    expect(r.games[0]!.draw.disputed).toBe(true);
    expect(r.games[0]!.draw.options).toEqual([
      { game: 'hearts', votes: 1 },
      { game: 'euchre', votes: 1 },
    ]);
    expect(['hearts', 'euchre']).toContain(r.games[0]!.game);
  });

  it('keeps a latecomer with no chair watching, game after game, and never changes the game for them (ADR 0011)', async () => {
    const { id, people } = await sitDown('german-whist', ['Miriam']);
    await playTheNextGame(id, people);
    const late = await joinRoom(store, ids, now, id, { name: 'Sam' });
    expect(at(late.room, late.you).role).toBe('watching');
    const seating = await finish(id, people[0]!.token, 0, [0], 0);
    expect(at(seating, late.you).role).toBe('watching');
    const r = await playTheNextGame(id, people);
    expect(r.games[1]!.game).toBe('german-whist');
    expect(at(r, late.you).role).toBe('watching');
  });

  it('lets a Ghost watch instead of play, until they choose otherwise', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[1]!.token, { type: 'ghost', ghost: true });
    const r = await playTheNextGame(id, people.slice(0, 1));
    expect(r.games[0]!.seats).not.toContain(people[1]!.you);
    expect(at(r, people[1]!.you).role).toBe('ghost');
  });
});

describe('playing', () => {
  it('lets the Dealer deal, and anyone report the game over', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    let r = await playTheNextGame(id, people);
    expect(r.games[0]!.dealt).toBe(false);
    r = await move(id, people[0]!.token, { type: 'deal', game: 0 });
    expect(r.games[0]!.dealt).toBe(true);
    r = await move(id, people[1]!.token, { type: 'over', game: 0, winners: [1], lastDealer: 0 });
    expect(r.phase).toBe('over');
    expect(r.games[0]!.over).toBe(true);
    // A second report, from the other browser, changes nothing.
    r = await move(id, people[0]!.token, { type: 'over', game: 0, winners: [2], lastDealer: 0 });
    expect(r.phase).toBe('over');
    expect(r.games[0]!.winners).toEqual([r.games[0]!.seats[1]]);
  });

  it('holds a finished game for the winners to gloat, then moves on by itself', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await playTheNextGame(id, people);
    let r = await move(id, people[0]!.token, { type: 'over', game: 0, winners: [0], lastDealer: 0 });
    expect(r.phase).toBe('over');
    expect(r.overIn).toBe(GAME_OVER_MS);
    expect(await refusal(move(id, people[0]!.token, { type: 'ready', ready: true }))).toBe(409);
    now += GAME_OVER_MS - 1;
    expect((await poll(id, people[0]!.token)).room.phase).toBe('over');
    now += 1;
    r = (await poll(id, people[0]!.token)).room;
    expect(r.phase).toBe('seating');
    expect(r.overIn).toBeNull();
  });

  it('moves on early when most of those who played vote to', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam', 'Sam']);
    await playTheNextGame(id, people);
    await move(id, people[0]!.token, { type: 'over', game: 0, winners: [0], lastDealer: 0 });
    let r = await move(id, people[0]!.token, { type: 'onward', onward: true });
    expect(r.phase).toBe('over');
    expect(r.people.find((p) => p.id === people[0]!.you)!.onward).toBe(true);
    r = await move(id, people[1]!.token, { type: 'onward', onward: true });
    expect(r.phase).toBe('seating');
    expect(r.people.every((p) => !p.onward)).toBe(true);
  });

  it('goes straight to seating when a game is stopped early: nobody won', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await playTheNextGame(id, people);
    await move(id, people[0]!.token, { type: 'stop', stop: true });
    const r = await move(id, people[1]!.token, { type: 'stop', stop: true });
    expect(r.phase).toBe('seating');
  });

  it('seats the winner of the last game as the next Dealer', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    let r = await playTheNextGame(id, people);
    const miriamSat = r.games[0]!.seats.indexOf(people[1]!.you);
    await finish(id, people[0]!.token, 0, [miriamSat], 0);
    r = await playTheNextGame(id, people);
    expect(r.games[1]!.seats[r.games[1]!.dealer]).toBe(people[1]!.you);
    expect(r.games[0]!.winners).toEqual([people[1]!.you]);
  });

  it('stops a game early only when most of its players say so', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam', 'Sam']);
    await playTheNextGame(id, people);
    let r = await move(id, people[0]!.token, { type: 'stop', stop: true });
    expect(r.phase).toBe('playing');
    r = await move(id, people[1]!.token, { type: 'stop', stop: true });
    expect(r.phase).toBe('seating');
  });

  it('takes an index once: a second write to it is refused', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const [mine, theirs] = [0, 1].map((i) => r.games[0]!.seats.indexOf(people[i]!.you));
    await appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 0, seat: mine, action: { type: 'play', card: 'AS' } });
    expect(await refusal(appendAction(store, ids, now, id, { token: people[1]!.token, game: 0, index: 0, seat: theirs, action: { type: 'play', card: 'KS' } }))).toBe(409);
    const polled = await poll(id, people[1]!.token, 0);
    expect(polled.actions).toEqual([{ index: 0, seat: mine, action: { type: 'play', card: 'AS' } }]);
    expect(polled.room.index).toBe(1);
  });

  it('lets you move an AI seat, but not another player’s', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const seats = r.games[0]!.seats;
    const ai = seats.indexOf(null);
    const miriam = seats.indexOf(people[1]!.you);
    expect(await refusal(appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 0, seat: ai, action: { x: 1 } }))).toBe(200);
    expect(await refusal(appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 1, seat: miriam, action: { x: 1 } }))).toBe(403);
    expect(await refusal(appendAction(store, ids, now, id, { token: 'guessed', game: 0, index: 1, seat: ai, action: { x: 1 } }))).toBe(401);
    expect(await refusal(appendAction(store, ids, now, id, { token: people[0]!.token, game: 3, index: 1, seat: ai, action: { x: 1 } }))).toBe(409);
  });

  it('keeps each game’s moves to its own log', async () => {
    const { id, people } = await sitDown('euchre');
    await playTheNextGame(id, people);
    await appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 0, seat: 1, action: { g: 0 } });
    await finish(id, people[0]!.token, 0, [], 0);
    await playTheNextGame(id, people);
    expect((await poll(id, people[0]!.token, 1)).actions).toEqual([]);
    expect((await poll(id, people[0]!.token, 0)).actions).toHaveLength(1);
  });
});

describe('losing a player', () => {
  it('loses someone quiet for thirty seconds, and lets the table play their seat', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const miriam = r.games[0]!.seats.indexOf(people[1]!.you);
    now += LOST_AFTER_MS + 1;
    const seen = (await poll(id, people[0]!.token)).room;
    expect(at(seen, people[1]!.you).role).toBe('lapsed');
    expect(await refusal(appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 0, seat: miriam, action: { x: 1 } }))).toBe(200);
  });

  it('warns the table in the last ten seconds, never of you, and never of somebody still heard from', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await playTheNextGame(id, people);
    await poll(id, people[1]!.token);
    now += 15_000;
    const early = await poll(id, people[0]!.token);
    expect(at(early.room, people[1]!.you).lostIn).toBeNull();
    // When to look again: as Miriam comes within ten seconds of being lost.
    now += early.warnIn!;
    const { room } = await poll(id, people[0]!.token);
    expect(at(room, people[1]!.you).lostIn).toBe(LOST_WARNING_MS);
    const theirs = (await poll(id, people[1]!.token)).room;
    expect(theirs.people.map((p) => p.lostIn)).toEqual([null, null]);
    expect(at((await poll(id, people[0]!.token)).room, people[1]!.you).lostIn).toBeNull();
  });

  describe('time for a move', () => {
    const limit = LIMITS_MS.medium;
    /** Miriam's turn, `index` moves in, as anyone at the table may say it. */
    const claim = async (id: string, by: string, more: Partial<{ index: number; game: number; owed: 'deal' | 'play' | 'choose' }> = {}) => {
      const { room } = await poll(id, by);
      const seat = room.games[0]!.seats.indexOf(1);
      return at(await move(id, by, { type: 'timeup', game: 0, index: room.index, seat, owed: 'play', ...more }), 1).role;
    };
    /** Everyone's phone goes on polling, so nobody is lost for being quiet. */
    const pass = async (id: string, people: { token: string }[], ms: number) => {
      for (let t = 0; t < ms; t += 5000) {
        now += Math.min(5000, ms - t);
        for (const p of people) await poll(id, p.token);
      }
    };

    it('says how long ago the table last moved on, and only while a game is played', async () => {
      const { id, people } = await sitDown('hearts', ['Miriam']);
      expect((await poll(id, people[0]!.token)).movedAgo).toBeNull();
      await playTheNextGame(id, people);
      now += 4000;
      expect((await poll(id, people[0]!.token)).movedAgo).toBeGreaterThanOrEqual(4000);
      const { room } = await poll(id, people[0]!.token);
      await appendAction(store, ids, now, id, { game: 0, index: 0, seat: room.games[0]!.seats.indexOf(0), token: people[0]!.token, action: { type: 'x' } });
      now += 700;
      const after = await poll(id, people[0]!.token);
      expect(after.movedAgo).toBe(700);
      expect(after.actions[0]).not.toHaveProperty('at');
    });

    it('gives the seat to the AI once the limit has passed, and not before', async () => {
      const { id, people } = await sitDown('hearts', ['Miriam']);
      await playTheNextGame(id, people);
      await move(id, people[0]!.token, { type: 'deal', game: 0 });
      await pass(id, people, limit.play - 1);
      expect(await claim(id, people[0]!.token)).toBe('seated');
      now += 1;
      expect(await claim(id, people[0]!.token, { owed: 'choose' })).toBe('seated');
      expect(await claim(id, people[0]!.token, { index: 5 })).toBe('seated');
      expect(await claim(id, people[0]!.token)).toBe('lapsed');
      // Said again by somebody else, it changes nothing.
      expect(await claim(id, people[0]!.token)).toBe('lapsed');
    });

    it('starts again with every move, and when they take their seat back', async () => {
      const { id, people } = await sitDown('hearts', ['Miriam']);
      await playTheNextGame(id, people);
      await pass(id, people, limit.play);
      const { room } = await poll(id, people[0]!.token);
      await appendAction(store, ids, now, id, { game: 0, index: 0, seat: room.games[0]!.seats.indexOf(0), token: people[0]!.token, action: { type: 'x' } });
      expect(await claim(id, people[0]!.token)).toBe('seated');
      await pass(id, people, limit.play);
      expect(await claim(id, people[0]!.token)).toBe('lapsed');
      await move(id, people[1]!.token, { type: 'rejoin' });
      expect(await claim(id, people[0]!.token)).toBe('seated');
    });

    it('goes by the pace the table chose, which stays when the game changes', async () => {
      const { id, people } = await sitDown('hearts', ['Miriam']);
      await move(id, people[0]!.token, { type: 'rule', key: 'pace', value: 'fast' });
      await move(id, people[0]!.token, { type: 'rule', key: 'to', value: 100 });
      for (const p of people) await move(id, p.token, { type: 'vote', vote: 'euchre' });
      const r = await playTheNextGame(id, people);
      expect(r.games[0]).toMatchObject({ game: 'euchre', rules: { pace: 'fast' } });
      await pass(id, people, LIMITS_MS.fast.play);
      expect(await claim(id, people[0]!.token)).toBe('lapsed');
    });

    it('waits for ever for somebody alone with the AIs', async () => {
      const { id, people } = await sitDown('hearts', ['Miriam']);
      await playTheNextGame(id, people);
      await pass(id, people, limit.play);
      expect(await claim(id, people[0]!.token)).toBe('lapsed');
      await pass(id, people, limit.choose);
      const { room } = await poll(id, people[0]!.token);
      const mine = await move(id, people[0]!.token, { type: 'timeup', game: 0, index: room.index, seat: room.games[0]!.seats.indexOf(0), owed: 'play' });
      expect(at(mine, 0).role).toBe('seated');
    });

    describe('in a round everyone answers at once', () => {
      /** Four at Hearts, dealt, with one limit for the pass that began `from` moves in. */
      const passing = async () => {
        const { id, people } = await sitDown('hearts', ['Miriam', 'Jo']);
        await playTheNextGame(id, people);
        await move(id, people[0]!.token, { type: 'deal', game: 0 });
        const { room } = await poll(id, people[0]!.token);
        const seat = (person: number) => room.games[0]!.seats.indexOf(person);
        const act = (index: number, person: number) => appendAction(store, ids, now, id, { game: 0, index, seat: seat(person), token: people[person]!.token, action: { type: 'pass' } });
        const chosen = (person: number, is = true) => move(id, people[person]!.token, { type: 'chosen', game: 0, from: 0, chosen: is });
        const timeup = async (more: object = {}) => {
          const v = await move(id, people[0]!.token, { type: 'timeup', game: 0, index: 0, seat: seat(1), owed: 'choose', from: 0, ...more });
          return v.people.map((p) => p.role);
        };
        return { id, people, seat, act, chosen, timeup };
      };

      it('counts one limit from its start, and takes everyone who has not chosen together', async () => {
        const t = await passing();
        await pass(t.id, t.people, limit.choose - 1000);
        // A choice in the log doesn't give the others longer.
        await t.act(0, 0);
        expect(await t.timeup()).toEqual(['seated', 'seated', 'seated']);
        now += 1000;
        expect(await t.timeup()).toEqual(['seated', 'lapsed', 'lapsed']);
      });

      it('spares whoever has said they have chosen, unless they take it back', async () => {
        const t = await passing();
        const { room } = { room: await t.chosen(1) };
        expect(room.games[0]!.chosen).toEqual({ from: 0, seats: [t.seat(1)] });
        await t.chosen(2);
        await t.chosen(2, false);
        await pass(t.id, t.people, limit.choose);
        expect(await t.timeup()).toEqual(['lapsed', 'seated', 'lapsed']);
      });

      it('starts again when somebody takes their seat back, and is over once the round is', async () => {
        const t = await passing();
        await t.chosen(0);
        await pass(t.id, t.people, limit.choose);
        await t.timeup();
        await move(t.id, t.people[1]!.token, { type: 'rejoin' });
        expect((await t.timeup())[1]).toBe('seated');
        for (let i = 0; i < 4; i++) await store.append(t.id, 0, { index: i, seat: i, action: { type: 'pass' }, at: now }, 0);
        await pass(t.id, t.people, limit.choose);
        expect((await t.timeup())[1]).toBe('seated');
        // News of a round that is over changes nothing.
        await move(t.id, t.people[0]!.token, { type: 'chosen', game: 0, from: 9, chosen: true });
        const after = await t.chosen(1);
        expect(after.games[0]!.chosen).toEqual({ from: 9, seats: [t.seat(0)] });
      });

      it('says how long ago each move landed', async () => {
        const t = await passing();
        await t.act(0, 0);
        now += 300;
        const res = await poll(t.id, t.people[0]!.token);
        expect(res.landedAgo).toEqual([300]);
        expect(res.openedAgo).toBeGreaterThanOrEqual(300);
      });
    });

    it('takes nobody’s word but a player’s', async () => {
      const { id, people } = await sitDown('hearts', ['Miriam']);
      await playTheNextGame(id, people);
      const watcher = await joinRoom(store, ids, now, id, { name: 'Jo' });
      await pass(id, people, limit.play);
      expect(await refusal(claim(id, watcher.token))).toBe(403);
    });
  });

  it('keeps them lost until they tap to come back, even if they poll', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await playTheNextGame(id, people);
    now += LOST_AFTER_MS + 1;
    await poll(id, people[0]!.token);
    expect(at((await poll(id, people[1]!.token)).room, people[1]!.you).role).toBe('lapsed');
    const back = await move(id, people[1]!.token, { type: 'rejoin' });
    expect(at(back, people[1]!.you).role).toBe('seated');
  });

  it('seats someone who comes back during a later game at the next seating, not before', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await playTheNextGame(id, people);
    now += LOST_AFTER_MS + 1;
    await poll(id, people[0]!.token);
    await finish(id, people[0]!.token, 0, [0], 0);
    const r = await playTheNextGame(id, people.slice(0, 1));
    expect(r.games[1]!.seats).not.toContain(people[1]!.you);
    const back = await move(id, people[1]!.token, { type: 'rejoin' });
    expect(at(back, people[1]!.you).role).toBe('watching');
  });

  it('does not hold up seating for someone who has gone', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[0]!.token, { type: 'ready', ready: true });
    now += LOST_AFTER_MS + 1;
    await poll(id, people[0]!.token);
    now += RESOLVE_MS;
    const r = (await poll(id, people[0]!.token)).room;
    expect(r.phase).toBe('playing');
    expect(r.games[0]!.seats).not.toContain(people[1]!.you);
  });
});

describe('recording (docs/records.md)', () => {
  /** Plays out a whole, legal German Whist game with the simplest possible
   *  agent. German Whist is never rotated by the room, so the engine's own
   *  seats are already the room's real seats. */
  function whistLog(seed: number, dealer: number): { log: { seat: number; action: WhistAction }[]; winner: number } {
    const firstLeader = other(dealer as PlayerId);
    let state = newWhistGame(seed, firstLeader);
    const log: { seat: number; action: WhistAction }[] = [];
    while (state.phase !== 'over') {
      const seat = state.turn;
      const action: WhistAction = { type: 'play', card: legalPlays(state, seat)[0]! };
      state = playCard(state, action.card);
      log.push({ seat, action });
    }
    return { log, winner: state.winner! };
  }

  /** Whoever's token belongs to the person the room sat at real `seat`. */
  const tokenAt = (people: { you: number; token: string }[], seats: (number | null)[], seat: number) => people.find((p) => p.you === seats[seat])!.token;

  it('records a finished game once at game over, linking only the Keep-stats seat', async () => {
    const { id, people } = await sitDown('german-whist', ['Miriam']);
    await move(id, people[0]!.token, { type: 'privacy', privacy: 'keep', statsId: 'host-secret' });
    const r = await playTheNextGame(id, people);
    const game = r.games[0]!;
    const { log, winner } = whistLog(game.seed, game.dealer);
    for (const [index, { seat, action }] of log.entries()) {
      await appendAction(store, ids, now, id, { token: tokenAt(people, game.seats, seat), game: 0, index, seat, action });
    }

    const records = memoryRecordsStore();
    const over = await move(id, tokenAt(people, game.seats, winner), { type: 'over', game: 0, winners: [winner], lastDealer: game.dealer }, records);
    expect(over.phase).toBe('over');
    expect(records.records.size).toBe(1);

    const stored = [...records.records.values()][0]!;
    const keepSeat = game.seats.indexOf(people[0]!.you);
    const otherSeat = game.seats.indexOf(people[1]!.you);
    expect(stored.seats[keepSeat]).toEqual({ kind: 'human', playerHash: ids.hash('host-secret') });
    expect(stored.seats[otherSeat]).toEqual({ kind: 'human', playerHash: null });
    expect(stored.complete).toBe(true);
    // The site of the browser that opened the room (records.md rule 5).
    expect(stored.channel).toBe('pre');

    const dump = JSON.stringify(stored);
    expect(dump).not.toContain(id);
    expect(dump).not.toMatch(/Host|Miriam/);
  });

  it('records the game so far when a hand ends, then carries the same record on at game over', async () => {
    const { id, people } = await sitDown('german-whist', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const game = r.games[0]!;
    const { log, winner } = whistLog(game.seed, game.dealer);
    const records = memoryRecordsStore();
    const half = Math.floor(log.length / 2);
    for (const [index, { seat, action }] of log.slice(0, half).entries()) {
      await appendAction(store, ids, now, id, { token: tokenAt(people, game.seats, seat), game: 0, index, seat, action });
    }
    await move(id, people[0]!.token, { type: 'hand', game: 0 }, records);
    expect(records.records.size).toBe(1);
    const sofar = [...records.records.values()][0]!;
    expect(sofar).toMatchObject({ complete: false });
    expect(sofar.actions).toHaveLength(half);
    // A report about another game changes nothing.
    await move(id, people[0]!.token, { type: 'hand', game: 3 }, records);
    expect([...records.records.values()][0]!.actions).toHaveLength(half);

    for (const [i, { seat, action }] of log.slice(half).entries()) {
      await appendAction(store, ids, now, id, { token: tokenAt(people, game.seats, seat), game: 0, index: half + i, seat, action });
    }
    await move(id, tokenAt(people, game.seats, winner), { type: 'over', game: 0, winners: [winner], lastDealer: game.dealer }, records);
    expect(records.records.size).toBe(1);
    const done = [...records.records.values()][0]!;
    expect(done.id).toBe(sofar.id);
    expect(done).toMatchObject({ complete: true });
    expect(done.actions).toHaveLength(log.length);
  });

  it('does not record, and says so, when at least half the table is Private', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[1]!.token, { type: 'privacy', privacy: 'private' });
    expect((await poll(id)).room.recorded).toBe(false);

    const r = await playTheNextGame(id, people);
    expect(r.recorded).toBe(false);

    const records = memoryRecordsStore();
    const over = await move(id, people[0]!.token, { type: 'over', game: 0, winners: [0], lastDealer: 0 }, records);
    expect(over.phase).toBe('over');
    expect(records.records.size).toBe(0);
  });

  it('does not fail the move when recording throws, and never records the same game twice', async () => {
    const { id, people } = await sitDown('german-whist', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const game = r.games[0]!;
    const { log, winner } = whistLog(game.seed, game.dealer);
    for (const [index, { seat, action }] of log.entries()) {
      await appendAction(store, ids, now, id, { token: tokenAt(people, game.seats, seat), game: 0, index, seat, action });
    }

    const throwing: RecordStore = {
      get: () => Promise.reject(new Error('boom')),
      put: () => Promise.reject(new Error('boom')),
      listLinked: () => Promise.reject(new Error('boom')),
      remove: () => Promise.reject(new Error('boom')),
    };
    const winnerToken = tokenAt(people, game.seats, winner);
    const over = await move(id, winnerToken, { type: 'over', game: 0, winners: [winner], lastDealer: game.dealer }, throwing);
    expect(over.phase).toBe('over');

    // A second report of the same game over — the other browser's copy —
    // changes nothing, and does not try to record again.
    const records = memoryRecordsStore();
    const again = await move(id, winnerToken, { type: 'over', game: 0, winners: [winner], lastDealer: game.dealer }, records);
    expect(again.phase).toBe('over');
    expect(records.records.size).toBe(0);
  });

  it('never exposes a privacy level or a stats hash on PersonView', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[0]!.token, { type: 'privacy', privacy: 'keep', statsId: 'a-very-secret-id' });
    const view = (await poll(id)).room;
    const dump = JSON.stringify(view.people);
    expect(dump).not.toMatch(/privacy|statsHash|secret/i);
  });
});

describe('the table’s rules, by anarchy (ADR 0010)', () => {
  it('anyone playing may change one between games: it clears every Ready and says who did it', async () => {
    const { id, people } = await sitDown('hearts', ['Sam']);
    const [miriam, sam] = [people[0]!, people[1]!];
    await move(id, sam.token, { type: 'ready', ready: true });
    const r = await move(id, miriam.token, { type: 'rule', key: 'to', value: 100 });
    expect(r.rules).toEqual({ to: 100 });
    expect(r.people.map((p) => p.ready)).toEqual([false, false]);
    expect(r.ruleNews).toMatchObject({ by: miriam.you, key: 'to', value: 100 });
    // Saying the same again changes nothing, so it costs nobody their Ready.
    await move(id, miriam.token, { type: 'ready', ready: true });
    expect(at(await move(id, sam.token, { type: 'rule', key: 'to', value: 100 }), miriam.you).ready).toBe(true);
  });

  it('remembers who changed each rule last, and says nobody did the ones it opened with', async () => {
    const { id, people } = await sitDown('hearts', ['Sam']);
    const [miriam, sam] = [people[0]!, people[1]!];
    expect((await poll(id)).room.ruleBy ?? {}).toEqual({});
    await move(id, miriam.token, { type: 'rule', key: 'to', value: 100 });
    await move(id, sam.token, { type: 'rule', key: 'jack', value: false });
    expect((await poll(id)).room.ruleBy).toEqual({ to: miriam.you, jack: sam.you });
    expect((await move(id, sam.token, { type: 'rule', key: 'to', value: 50 })).ruleBy).toEqual({ to: sam.you, jack: sam.you });
  });

  it('stops the countdown, and the game drawn carries the rules; the next one keeps them', async () => {
    const { id, people } = await sitDown('hearts', ['Sam']);
    for (const p of people) await move(id, p.token, { type: 'ready', ready: true });
    expect((await poll(id, people[0]!.token)).room.resolveIn).not.toBeNull();
    expect((await move(id, people[0]!.token, { type: 'rule', key: 'jack', value: false })).resolveIn).toBeNull();
    expect((await playTheNextGame(id, people)).games[0]!.rules).toEqual({ jack: false });
    await finish(id, people[0]!.token, 0, [0], 0);
    const r = await playTheNextGame(id, people);
    expect(r.games[1]!.rules).toEqual({ jack: false });
  });

  it('is refused to a watcher, once the game is on, and for what is no rule at all', async () => {
    const { id, people } = await sitDown('hearts', ['Sam']);
    await move(id, people[1]!.token, { type: 'ghost', ghost: true });
    await expect(move(id, people[1]!.token, { type: 'rule', key: 'to', value: 100 })).rejects.toMatchObject({ status: 409 });
    for (const m of [{ key: '__proto__', value: 1 }, { key: 'to', value: { a: 1 } }, { key: 'to', value: 'x'.repeat(99) }, { key: 7, value: 1 }])
      await expect(move(id, people[0]!.token, { type: 'rule', ...m } as never)).rejects.toMatchObject({ status: 400 });
    await playTheNextGame(id, [people[0]!]);
    await expect(move(id, people[0]!.token, { type: 'rule', key: 'to', value: 100 })).rejects.toMatchObject({ status: 409 });
  });

  it('comes with the table a browser opens', async () => {
    const { room } = await createRoom(store, ids, now, { game: 'hearts', name: 'Miriam', rules: { to: 27, bad: {} } });
    expect(room.rules).toEqual({ to: 27 });
  });
});

describe('how many sit, the one rule the server reads (ADR 0014)', () => {
  const seats = (id: string, token: string, value: number) => move(id, token, { type: 'rule', key: 'seats', value });

  it('puts out the chairs the table asks for, and the game drawn has them', async () => {
    const { id, people } = await sitDown('oh-sht', ['Sam']);
    expect((await poll(id)).room.seating).toHaveLength(5);
    for (const n of [6, 4]) expect((await seats(id, people[0]!.token, n)).seating).toHaveLength(n);
    const g = (await playTheNextGame(id, people)).games[0]!;
    expect(g).toMatchObject({ rules: { seats: 4 } });
    for (const list of [g.seats, g.levels, g.names]) expect(list).toHaveLength(4);
    expect(g.dealer).toBeLessThan(4);
  });

  it('names five AIs at a table of six', async () => {
    const { id, people } = await sitDown('oh-sht');
    await seats(id, people[0]!.token, 6);
    const g = (await playTheNextGame(id, people)).games[0]!;
    expect(new Set(g.names.filter((n) => n !== null)).size).toBe(5);
  });

  it('never takes a chair from somebody sitting in it, and gives one more to somebody waiting', async () => {
    const { id, people } = await sitDown('oh-sht', ['Sam', 'Jo', 'Al', 'Bea']);
    await expect(seats(id, people[0]!.token, 4)).rejects.toMatchObject({ status: 409 });
    const sixth = await joinRoom(store, ids, now, id, { name: 'Cy' });
    expect(at(sixth.room, sixth.you).role).toBe('watching');
    expect(at(await seats(id, people[0]!.token, 6), sixth.you).role).toBe('seated');
    await expect(seats(id, people[0]!.token, 5)).rejects.toMatchObject({ status: 409 });
    // A watcher has no chair to lose.
    await move(id, sixth.token, { type: 'ghost', ghost: true });
    expect((await seats(id, people[0]!.token, 5)).seating).toHaveLength(5);
  });

  it('holds when somebody arrives in the middle of it: whichever is written first, nobody loses a chair', async () => {
    const { id, people } = await sitDown('oh-sht', ['Sam', 'Jo', 'Al']);
    // Four sit at five. Both read the room before either writes: one lowers it to four, one arrives.
    const put = store.put.bind(store);
    const race = async (first: () => Promise<unknown>, second: () => Promise<unknown>) => {
      let once = true;
      store.put = async (room) => {
        if (once) {
          once = false;
          await first();
        }
        return put(room);
      };
      try {
        return await second();
      } finally {
        store.put = put;
      }
    };
    const arrive = () => joinRoom(store, ids, now, id, { name: 'Bea' });
    // The arrival lands first: the lowering reads again, finds five, and is refused.
    await expect(race(arrive, () => seats(id, people[0]!.token, 4))).rejects.toMatchObject({ status: 409 });
    let room = (await poll(id)).room;
    expect(room.seating).toHaveLength(5);
    expect(room.people.filter((p) => p.role === 'seated')).toHaveLength(5);

    // The lowering lands first: the arrival finds the table full, and watches.
    const other = await sitDown('oh-sht', ['Sam', 'Jo', 'Al']);
    await race(() => seats(other.id, other.people[0]!.token, 4), () => joinRoom(store, ids, now, other.id, { name: 'Bea' }));
    room = (await poll(other.id)).room;
    expect(room.seating).toHaveLength(4);
    expect(room.people.map((p) => p.role)).toEqual(['seated', 'seated', 'seated', 'seated', 'watching']);
  });

  it('a watcher who sits down at a full table takes nobody’s chair', async () => {
    const { id, people } = await sitDown('oh-sht', ['Sam', 'Jo', 'Al', 'Bea']);
    await move(id, people[0]!.token, { type: 'ghost', ghost: true });
    await seats(id, people[1]!.token, 4);
    const r = await move(id, people[0]!.token, { type: 'ghost', ghost: false });
    expect(people.map((p) => at(r, p.you).role)).toEqual(['watching', 'seated', 'seated', 'seated', 'seated']);
    // The first chair to come free is theirs.
    expect(at(await seats(id, people[1]!.token, 5), people[0]!.you).role).toBe('seated');
  });

  it('nor does somebody lost, coming back between games', async () => {
    const { id, people } = await sitDown('oh-sht', ['Sam', 'Jo', 'Al', 'Bea']);
    now += LOST_AFTER_MS + 1;
    // Everyone but the first is still here.
    for (const p of people.slice(1)) await poll(id, p.token);
    for (const p of people.slice(1)) await move(id, p.token, { type: 'rejoin' });
    await seats(id, people[1]!.token, 4);
    const r = await move(id, people[0]!.token, { type: 'rejoin' });
    expect(people.map((p) => at(r, p.you).role)).toEqual(['watching', 'seated', 'seated', 'seated', 'seated']);
  });

  it('is refused where the game cannot, and ignored where a table is opened asking for it', async () => {
    const { id, people } = await sitDown('oh-sht');
    for (const n of [3, 7, 4.5]) await expect(seats(id, people[0]!.token, n)).rejects.toMatchObject({ status: 400 });
    const hearts = await sitDown('hearts');
    await expect(seats(hearts.id, hearts.people[0]!.token, 5)).rejects.toMatchObject({ status: 400 });
    expect((await createRoom(store, ids, now, { game: 'oh-sht', name: 'R', rules: { seats: 9 } })).room.seating).toHaveLength(5);
  });

  it('a game carried into a room keeps its table’s size, however few AIs the browser kept', async () => {
    const cast = drawCast(3).slice(0, 4);
    const { room } = await createRoom(store, ids, now, { game: 'oh-sht', name: 'R', seed: 9, dealer: 5, actions: [], rules: { seats: 6 }, cast });
    expect(room.phase).toBe('playing');
    expect(room.games[0]!.seats).toHaveLength(6);
    expect(room.games[0]!.names.filter((n) => n !== null)).toHaveLength(5);
  });
});

describe('the cast, and AI levels by anarchy (plan 17)', () => {
  const aiSeats = (r: RoomView) => r.seating.map((s, i) => (s === null ? i : -1)).filter((i) => i >= 0);
  const gameAi = (r: RoomView) => r.games[r.games.length - 1]!.seats.map((s, i) => (s === null ? i : -1)).filter((i) => i >= 0);

  it('keeps the same five agents as the AI, in the same order, and offers three of them', async () => {
    const { LEVELS, APP_LEVELS } = await import('../ai/types');
    const { LEVEL_KEYS, APP_LEVEL_KEYS } = await import('./protocol');
    expect([...LEVEL_KEYS]).toEqual([...LEVELS]);
    expect([...APP_LEVEL_KEYS]).toEqual(['easy', 'medium', 'hard']);
    expect([...APP_LEVELS]).toEqual([...APP_LEVEL_KEYS]);
  });

  it('names every game’s AIs afresh, from its seed, and keeps each seat’s level game after game', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const seating = (await poll(id, people[0]!.token)).room;
    // At seating nobody has a name yet: each AI seat is just an AI.
    expect(aiSeats(seating).map((seat) => seating.names[seat])).toEqual(['AI', 'AI']);
    await move(id, people[0]!.token, { type: 'level', seat: aiSeats(seating)[0]!, level: 'hard' });
    const firsts = new Set<string>();
    for (let n = 0; n < 8; n++) {
      const r = await playTheNextGame(id, people);
      const g = r.games[n]!;
      const names = gameAi(r).map((seat) => g.names[seat]!);
      // Two people at Hearts: two different names, the ones this game's seed draws, and the cast says so.
      expect(names).toEqual(drawCast(g.seed).slice(0, 2).map((m) => m.name));
      expect(new Set(names).size).toBe(2);
      expect(r.cast.slice(0, 2).map((m) => m.name)).toEqual(names);
      // The level stays with the seat, whoever sits in it.
      expect(gameAi(r).map((seat) => g.levels[seat])).toEqual(['hard', 'medium']);
      firsts.add(names[0]!);
      const back = await finish(id, people[0]!.token, n, [0], 0);
      expect(aiSeats(back).map((seat) => back.names[seat])).toEqual(['AI', 'AI']);
    }
    // Not the same people every game.
    expect(firsts.size).toBeGreaterThan(1);
  });

  it('seats a person’s partner at Hard and the opponents at their own level, and anyone may change either (phase A)', async () => {
    const { id, people } = await sitDown('euchre');
    const seating = (await poll(id, people[0]!.token)).room;
    const me = seating.seating.indexOf(people[0]!.you);
    const partner = (me + 2) % 4;
    const opponents = aiSeats(seating).filter((s) => s !== partner);
    expect(seating.levels[partner]).toBe('hard');
    expect(opponents.map((s) => seating.levels[s])).toEqual(['medium', 'medium']);
    // The partner's level is its own to change; the opponents keep theirs.
    await move(id, people[0]!.token, { type: 'level', seat: partner, level: 'easy' });
    await move(id, people[0]!.token, { type: 'level', seat: opponents[0]!, level: 'hard' });
    const after = (await poll(id, people[0]!.token)).room;
    expect([after.levels[partner], after.levels[opponents[0]!], after.levels[opponents[1]!]]).toEqual(['easy', 'hard', 'medium']);
    const r = await playTheNextGame(id, people);
    const g = r.games[0]!;
    expect([g.levels[partner], g.levels[opponents[0]!], g.levels[opponents[1]!]]).toEqual(['easy', 'hard', 'medium']);
  });

  it('starts only an untouched partner at Hard: a level someone chose holds in every game, partner or not', async () => {
    const { id, people } = await sitDown('euchre');
    const seating = (await poll(id, people[0]!.token)).room;
    const partner = (seating.seating.indexOf(people[0]!.you) + 2) % 4;
    const member = aiSeats(seating).indexOf(partner);
    // Untouched: Hard as a person's partner, its own Medium in a game where it partners nobody.
    expect(seating.levels[partner]).toBe('hard');
    expect(seating.cast[member]!.level).toBe('medium');
    // Chosen: the same level wherever it sits, so the next game, whatever it is, plays what was set.
    await move(id, people[0]!.token, { type: 'level', seat: partner, level: 'easy' });
    const cast = (await poll(id, people[0]!.token)).room.cast;
    expect([cast[member]!.level, cast[member]!.partner]).toEqual(['easy', 'easy']);
  });

  it('plays every AI at Medium until someone says otherwise', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    expect(r.games[0]!.levels.filter((l) => l !== null)).toEqual(['medium', 'medium']);
  });

  it('lets any player set a level at seating, for everyone at once, with no vote and no draw', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const seat = aiSeats((await poll(id, people[0]!.token)).room)[0]!;
    await move(id, people[0]!.token, { type: 'ready', ready: true });
    await move(id, people[1]!.token, { type: 'level', seat, level: 'easy' });
    const host = (await poll(id, people[0]!.token)).room;
    expect(host.levels[seat]).toBe('easy');
    expect(host.cast[0]!.level).toBe('easy');
    expect(host.levelNews).toMatchObject({ n: 1, by: people[1]!.you, name: 'an AI', level: 'easy' });
    // It clears nobody's Ready: like the shuffle, it isn't a vote.
    expect(at(host, people[0]!.you).ready).toBe(true);
    // The last tap stands.
    await move(id, people[0]!.token, { type: 'level', seat, level: 'hard' });
    const r = await playTheNextGame(id, people);
    expect(r.games[0]!.levels[seat]).toBe('hard');
  });

  it('lets a player change an AI mid-game, for this game and the ones after', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const seat = gameAi(r)[1]!;
    const name = r.games[0]!.names[seat]!;
    await move(id, people[1]!.token, { type: 'level', seat, level: 'easy' });
    const host = (await poll(id, people[0]!.token)).room;
    expect(host.games[0]!.levels[seat]).toBe('easy');
    expect(host.levelNews).toMatchObject({ by: people[1]!.you, name, level: 'easy' });
    const back = await finish(id, people[0]!.token, 0, [0], 0);
    expect(back.cast[gameAi(r).indexOf(seat)]!.level).toBe('easy');
  });

  it('takes a retired Random or Chart from an older client as Medium, not as an error', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const seat = aiSeats((await poll(id, people[0]!.token)).room)[0]!;
    await move(id, people[0]!.token, { type: 'level', seat, level: 'hard' });
    for (const old of ['random', 'chart']) {
      await move(id, people[0]!.token, { type: 'level', seat, level: 'hard' });
      await move(id, people[1]!.token, { type: 'level', seat, level: old as never });
      const host = (await poll(id, people[0]!.token)).room;
      expect(host.levels[seat]).toBe('medium');
      expect(host.cast[0]!.level).toBe('medium');
      expect(host.levelNews).toMatchObject({ level: 'medium' });
    }
    expect(await refusal(move(id, people[1]!.token, { type: 'level', seat, level: 'grandmaster' as never }))).toBe(400);
  });

  it('changes only the games after at game over: a finished game is history', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const seat = gameAi(r)[0]!;
    await move(id, people[0]!.token, { type: 'over', game: 0, winners: [0], lastDealer: 0 });
    const over = await move(id, people[0]!.token, { type: 'level', seat, level: 'easy' });
    expect(over.phase).toBe('over');
    expect(over.games[0]!.levels[seat]).toBe('medium');
    expect(over.cast[0]!.level).toBe('easy');
  });

  it('takes a level only from a player, for a real AI and a real level', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const seating = (await poll(id, people[0]!.token)).room;
    const person = seating.seating.indexOf(people[1]!.you);
    expect(await refusal(move(id, people[0]!.token, { type: 'level', seat: 9, level: 'hard' }))).toBe(400);
    expect(await refusal(move(id, people[0]!.token, { type: 'level', seat: aiSeats(seating)[0]!, level: 'grandmaster' as never }))).toBe(400);
    expect(await refusal(move(id, people[0]!.token, { type: 'level', seat: person, level: 'hard' }))).toBe(409);
    // A Ghost watches: "Watchers don't have skin in the game."
    await move(id, people[1]!.token, { type: 'ghost', ghost: true });
    expect(await refusal(move(id, people[1]!.token, { type: 'level', seat: aiSeats((await poll(id)).room)[0]!, level: 'hard' }))).toBe(403);
  });

  it('refuses a watcher mid-game, and a player who has been lost', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const seat = gameAi(r)[0]!;
    const late = await joinRoom(store, ids, now, id, { name: 'Sam' });
    expect(await refusal(move(id, late.token, { type: 'level', seat, level: 'hard' }))).toBe(403);
    now += LOST_AFTER_MS + 1;
    await poll(id, people[0]!.token);
    expect(await refusal(move(id, people[1]!.token, { type: 'level', seat, level: 'hard' }))).toBe(409);
  });

  it('keeps a cast a browser brings, and draws a fresh one for anything else', async () => {
    const mine = [
      { name: 'Gary', level: 'hard' },
      { name: 'Lori', level: 'medium' },
      { name: 'Joey', level: 'easy' },
    ] as const;
    // A cast of three, from before Oh Sh*t's five seats: kept as it is, and a fourth drawn to fill it.
    const kept = await createRoom(store, ids, now, { game: 'hearts', name: 'Remy', cast: mine });
    expect(kept.room.cast.slice(0, 3)).toEqual(mine);
    expect(kept.room.cast).toHaveLength(CAST_SIZE);
    expect(new Set(kept.room.cast.map((m) => m.name)).size).toBe(CAST_SIZE);
    expect(kept.room.cast[3]!.level).toBe('medium');
    // A cast an older browser brings with a retired level keeps its people, at Medium.
    const old = await createRoom(store, ids, now, { game: 'hearts', name: 'Remy', cast: [mine[0], { name: 'Lori', level: 'chart' }, { name: 'Joey', level: 'random' }] });
    expect(old.room.cast.slice(0, 3)).toEqual([mine[0], mine[1], { name: 'Joey', level: 'medium' }]);
    const twice = await createRoom(store, ids, now, { game: 'hearts', name: 'Remy', cast: [mine[0], mine[0], mine[1]] });
    expect(new Set(twice.room.cast.map((m) => m.name)).size).toBe(CAST_SIZE);
    const strangers = await createRoom(store, ids, now, { game: 'hearts', name: 'Remy', cast: [{ name: 'Zeus', level: 'hard' }, mine[1], mine[2]] });
    expect(strangers.room.cast.map((m) => m.name)).not.toContain('Zeus');
  });

  it('logs which algorithm chose an AI move, and never claims one for a person', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    const r = await playTheNextGame(id, people);
    const ai = gameAi(r)[0]!;
    const mine = r.games[0]!.seats.indexOf(people[0]!.you);
    await appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 0, seat: ai, action: { x: 1 }, by: 'chart' });
    await appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 1, seat: mine, action: { x: 2 }, by: 'hard' });
    await appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 2, seat: ai, action: { x: 3 }, by: 'grandmaster' });
    const log = (await poll(id, people[0]!.token, 0)).actions;
    expect(log.map((a) => a.by)).toEqual(['chart', undefined, undefined]);
  });
});

describe('watching the AIs, and taking a seat (the owner, 2026-10-26)', () => {
  it('lets a lone watcher deal the AIs in with Ready, and records nothing of a game nobody plays', async () => {
    const { id, people } = await sitDown('hearts');
    await move(id, people[0]!.token, { type: 'ghost', ghost: true });
    await move(id, people[0]!.token, { type: 'ready', ready: true });
    const r = (await poll(id, people[0]!.token)).room;
    expect(r.phase).toBe('playing');
    expect(r.games[0]!.seats.every((s) => s === null)).toBe(true);
    expect(at(r, people[0]!.you).role).toBe('ghost');
  });

  it.each(['german-whist', 'euchre', 'ninety-nine', 'oh-sht', 'hearts'] as const)('deals the AIs a game of %s for a lone watcher', async (game) => {
    const { id, people } = await sitDown(game);
    await move(id, people[0]!.token, { type: 'ghost', ghost: true });
    await move(id, people[0]!.token, { type: 'ready', ready: true });
    const r = (await poll(id, people[0]!.token)).room;
    expect(r.phase).toBe('playing');
    expect(r.games[0]!.game).toBe(game);
    expect(r.games[0]!.seats.every((s) => s === null)).toBe(true);
  });

  it('lets a watcher move the AI seats, as anyone present may', async () => {
    const { id, people } = await sitDown('german-whist');
    await move(id, people[0]!.token, { type: 'ghost', ghost: true });
    await move(id, people[0]!.token, { type: 'ready', ready: true });
    const r = (await poll(id, people[0]!.token)).room;
    const g = r.games[0]!;
    await move(id, people[0]!.token, { type: 'deal', game: 0 });
    const state = newWhistGame(g.seed, other(g.dealer as PlayerId));
    const card = legalPlays(state, state.turn)[0]!;
    expect(await appendAction(store, ids, now, id, { token: people[0]!.token, game: 0, index: 0, seat: state.turn, action: { type: 'play', card } })).toEqual({ index: 0 });
  });

  it('lets a watcher take an AI seat mid-game, at once, and nobody else’s', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    await move(id, people[1]!.token, { type: 'ghost', ghost: true });
    let r = await playTheNextGame(id, people.slice(0, 1));
    const ai = r.games[0]!.seats.findIndex((s) => s === null);
    const host = r.games[0]!.seats.indexOf(people[0]!.you);
    expect(await refusal(move(id, people[1]!.token, { type: 'take', seat: host }))).toBe(409);
    r = await move(id, people[1]!.token, { type: 'take', seat: ai });
    expect(r.games[0]!.seats[ai]).toBe(people[1]!.you);
    expect(at(r, people[1]!.you).role).toBe('seated');
    expect(await refusal(move(id, people[1]!.token, { type: 'take', seat: r.games[0]!.seats.findIndex((s) => s === null) }))).toBe(409);
  });

  it('has no seat to take between games', async () => {
    const { id, people } = await sitDown('hearts', ['Miriam']);
    expect(await refusal(move(id, people[1]!.token, { type: 'take', seat: 1 }))).toBe(409);
  });
});

