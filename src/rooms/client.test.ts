// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The browser client against the real router and the in-memory store, joined
 * by a `fetch` that calls `handle()` directly. Nothing is mocked on either
 * side, so a route or a field renamed on one side fails here.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { handle } from './api';
import { roomsClient, RoomsHttpError, type RoomsClient } from './client';
import { nodeIds } from './ids';
import { memoryStore } from './memory';
import { LOST_AFTER_MS, RESOLVE_MS, type GameView, type LoggedAction, type PersonView, type RoomView } from './protocol';
import { isUnattended, keepRoom, mergeLog, nextLook, pollDelay, POLL_CHOSEN_MS, POLL_COLLECTING_MS, POLL_FAST_MS, POLL_SLOW_MS, reconcile, roundDelay, runnerSeat, shouldPlay, wasAway, watcherRunner } from './sync';

let now = 1_700_000_000_000;

function inProcessFetch(): typeof fetch {
  const store = memoryStore();
  return async (input, init) => {
    const url = new URL(String(input));
    const raw = init?.body as string | undefined;
    const { status, body } = await handle(store, nodeIds, now, {
      method: init?.method ?? 'GET',
      path: url.pathname.replace(/^\/+/, ''),
      query: Object.fromEntries(url.searchParams),
      body: raw ? JSON.parse(raw) : undefined,
    });
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
}

describe('roomsClient', () => {
  let api: RoomsClient;
  beforeEach(() => {
    api = roomsClient('http://rooms.test/', inProcessFetch());
  });

  it('opens a room, seats a guest, readies both, deals, appends and polls', async () => {
    const host = await api.open('hearts', 'Remy', 42);
    const code = host.room.room;
    expect(host.you).toBe(0);
    const guest = await api.join(code, 'Miriam');
    expect(guest.room.people.map((p) => p.role)).toEqual(['seated', 'seated']);

    await api.move(code, host.token, { type: 'ready', ready: true });
    const all = await api.move(code, guest.token, { type: 'ready', ready: true });
    expect(all.resolveIn).toBe(RESOLVE_MS);
    now += RESOLVE_MS;
    const dealt = (await api.poll(code, { since: 0, token: host.token })).room;
    expect(dealt.phase).toBe('playing');
    const seats = dealt.games[0]!.seats;

    await api.append(code, host.token, 0, 0, seats.indexOf(host.you), { type: 'pass' });
    await api.append(code, host.token, 0, 1, seats.indexOf(null), { type: 'pass' });
    const poll = await api.poll(code, { game: 0, since: 0, token: guest.token });
    expect(poll.actions.map((a) => a.seat)).toEqual([seats.indexOf(host.you), seats.indexOf(null)]);
    expect(poll.room.index).toBe(2);
    expect(poll.room.you).toBe(guest.you);
  });

  it('surfaces refusals as a status the caller can branch on', async () => {
    const host = await api.open('german-whist', 'Remy');
    const code = host.room.room;
    const guest = await api.join(code, 'Miriam');
    await api.move(code, host.token, { type: 'ready', ready: true });
    await api.move(code, guest.token, { type: 'ready', ready: true });
    now += RESOLVE_MS;
    const seats = (await api.poll(code, { since: 0 })).room.games[0]!.seats;
    await api.append(code, host.token, 0, 0, seats.indexOf(host.you), 'AS');

    const race = api.append(code, guest.token, 0, 0, seats.indexOf(guest.you), 'KS');
    await expect(race).rejects.toBeInstanceOf(RoomsHttpError);
    await expect(race).rejects.toMatchObject({ status: 409 });
    await expect(api.append(code, host.token, 0, 1, seats.indexOf(guest.you), 'KS')).rejects.toMatchObject({ status: 403 });
    await expect(api.poll('ZZZZZZ', { since: 0 })).rejects.toMatchObject({ status: 404 });
  });

  it('knows a returning browser by its token', async () => {
    const host = await api.open('euchre', 'Remy');
    const again = await api.join(host.room.room, 'Remy B', host.token);
    expect(again.you).toBe(0);
    expect(again.room.people).toHaveLength(1);
  });

  it('loses a quiet guest, lets the host cover them, and takes them back on a tap', async () => {
    const host = await api.open('ninety-nine', 'Remy');
    const code = host.room.room;
    const guest = await api.join(code, 'Miriam');
    await api.move(code, host.token, { type: 'ready', ready: true });
    await api.move(code, guest.token, { type: 'ready', ready: true });
    now += RESOLVE_MS;
    await api.poll(code, { since: 0, token: host.token });
    now += LOST_AFTER_MS + 1;
    const { room } = await api.poll(code, { since: 0, token: host.token });
    const game = room.games[0]!;
    const seat = game.seats.indexOf(guest.you);
    expect(room.people[guest.you]!.role).toBe('lapsed');
    expect(shouldPlay(room, game, host.you, seat, game.dealer)).toBe(true);
    const back = await api.move(code, guest.token, { type: 'rejoin' });
    expect(back.people[guest.you]!.role).toBe('seated');
    expect(shouldPlay(back, back.games[0]!, host.you, seat, game.dealer)).toBe(false);
  });
});

const act = (index: number, seat = 0): LoggedAction => ({ index, seat, action: index });

describe('wasAway', () => {
  const log = Array.from({ length: 12 }, (_, i) => act(i));
  it('is more than a trick in one look, and no less', () => {
    expect(wasAway(log.slice(0, 5), log.slice(0, 9), 4)).toBe(false);
    expect(wasAway(log.slice(0, 5), log.slice(0, 10), 4)).toBe(true);
    expect(wasAway(log.slice(0, 5), log.slice(0, 8), 2)).toBe(true);
    expect(wasAway(log, log, 2)).toBe(false);
  });
});

describe('mergeLog', () => {
  it('appends the next indices in order', () => {
    expect(mergeLog([act(0)], [act(2), act(1)]).map((a) => a.index)).toEqual([0, 1, 2]);
  });

  it('returns the same log when nothing is new, so React can skip the render', () => {
    const log = [act(0), act(1)];
    expect(mergeLog(log, [])).toBe(log);
    expect(mergeLog(log, [act(1)])).toBe(log);
  });

  it('drops a duplicate of an action it already holds', () => {
    expect(mergeLog([act(0)], [act(0), act(1)]).map((a) => a.index)).toEqual([0, 1]);
  });

  it('never leaves a hole: anything past a gap waits for the next poll', () => {
    expect(mergeLog([act(0)], [act(2), act(3)]).map((a) => a.index)).toEqual([0]);
  });
});

describe('roundDelay', () => {
  const person = (id: number, role: PersonView['role'] = 'seated') => ({ id, name: '', role, ready: false, vote: null, stop: false, onward: false, levels: {} }) as PersonView;
  const at = (seats: number[], sam: PersonView['role'] = 'seated') =>
    ({ phase: 'playing', people: [person(0), person(1, sam)], games: [{ seats: [0, null, 1, null], chosen: { from: 1, seats } }] }) as unknown as RoomView;
  const log = (...seats: number[]) => [9, ...seats].map((seat, index) => ({ index, seat, action: {} })) as LoggedAction[];

  it('looks quickly only once everybody has chosen, and until the last answer is in', () => {
    expect(roundDelay(at([2]), log(), 0)).toBeNull();
    expect(roundDelay(at([0]), log(), 0)).toBe(POLL_CHOSEN_MS);
    expect(roundDelay(at([0, 2]), log(), 0)).toBe(POLL_COLLECTING_MS);
    // An answer the engine took straight away counts, and nobody waits for the lost.
    expect(roundDelay(at([2]), log(0, 1), 0)).toBe(POLL_COLLECTING_MS);
    expect(roundDelay(at([0], 'lapsed'), log(), 0)).toBe(POLL_COLLECTING_MS);
    expect(roundDelay(at([0, 2]), log(0, 1, 2, 3), 0)).toBeNull();
    expect(roundDelay(at([0, 2]), log(), null)).toBeNull();
  });
});

describe('nextLook', () => {
  const room = (phase: string, lostIn?: number) => ({ phase, people: [{ id: 0, role: 'seated' }, { id: 1, role: 'seated', lostIn }], games: [{ seats: [0, 1], chosen: null }], you: 0 }) as unknown as RoomView;

  it('leans on the bell while it is heard, in a game and between them', () => {
    expect(nextLook(room('playing'), [], 0, true)).toBe(POLL_SLOW_MS);
    expect(nextLook(room('seating'), [], 50, true)).toBe(POLL_SLOW_MS);
    expect(nextLook(room('playing'), [], 0, false)).toBe(POLL_FAST_MS);
    expect(nextLook(room('seating'), [], 50, false)).toBe(POLL_FAST_MS);
  });

  it('follows somebody going quiet closely, bell or no bell: time passing rings nothing', () => {
    expect(nextLook(room('playing', 4000), [], 50, true)).toBe(POLL_FAST_MS);
  });
});

describe('pollDelay', () => {
  it('polls every second while things happen, then stretches to five', () => {
    expect(pollDelay(0)).toBe(POLL_FAST_MS);
    expect(pollDelay(5)).toBe(POLL_FAST_MS);
    expect(pollDelay(6)).toBeGreaterThan(POLL_FAST_MS);
    expect(pollDelay(1000)).toBe(POLL_SLOW_MS);
  });
});

describe('who plays which seat', () => {
  const people = (roles: PersonView['role'][]): PersonView[] => roles.map((role, id) => ({ id, name: `P${id}`, role, ready: false, vote: null, stop: false, onward: false, levels: {} }));
  const room = (roles: PersonView['role'][], seats: (number | null)[]): [RoomView, GameView] => {
    const game: GameView = { number: 0, game: 'hearts', seed: 1, seats, dealer: 0, dealt: true, draw: { options: [], winner: 'hearts', disputed: false }, rules: {}, over: false, levels: seats.map(() => null), names: seats.map(() => null), winners: null, winnerSeats: null };
    const view: RoomView = { room: 'ROOM01', phase: 'playing', people: people(roles), statusQuo: 'hearts', ballot: [], seating: [], cast: [], levels: [], names: [], rules: {}, levelNews: null, ruleNews: null, resolveIn: null, overIn: null, recorded: true, games: [game], index: 0, you: null };
    return [view, game];
  };

  it('makes the Dealer the runner', () => {
    const [r, g] = room(['seated', 'seated'], [null, 1, 0, null]);
    expect(runnerSeat(r, g, 2)).toBe(2);
    expect(runnerSeat(r, g, 1)).toBe(1);
    expect(shouldPlay(r, g, 0, 3, 2)).toBe(true);
    expect(shouldPlay(r, g, 1, 3, 2)).toBe(false);
  });

  it('passes the job to the left when nobody is at the Dealer’s seat', () => {
    const [r, g] = room(['seated', 'seated'], [null, 1, 0, null]);
    expect(runnerSeat(r, g, 3)).toBe(1);
    expect(runnerSeat(r, g, 0)).toBe(1);
  });

  it('hands over when the Dealer is lost, and covers the lost seat', () => {
    const [r, g] = room(['lapsed', 'seated', 'seated'], [0, null, 1, 2]);
    expect(isUnattended(r, g, 0)).toBe(true);
    expect(runnerSeat(r, g, 0)).toBe(2);
    expect(shouldPlay(r, g, 1, 0, 0)).toBe(true);
    expect(shouldPlay(r, g, 2, 0, 0)).toBe(false);
  });

  it('never plays another present player, and never plays for a watcher', () => {
    const [r, g] = room(['seated', 'seated', 'watching'], [0, 1, null, null]);
    expect(shouldPlay(r, g, 0, 1, 0)).toBe(false);
    expect(shouldPlay(r, g, 0, 2, 0)).toBe(true);
    expect(shouldPlay(r, g, 1, 2, 0)).toBe(false);
    expect(shouldPlay(r, g, 2, 2, 0)).toBe(false);
  });

  it('does not let a lost player play their own seat until they are back', () => {
    const [r, g] = room(['lapsed', 'seated'], [0, 1, null, null]);
    expect(shouldPlay(r, g, 0, 0, 1)).toBe(false);
  });

  it('lets the first watcher run the AIs when nobody present is playing (the owner, 2026-10-26)', () => {
    const [r, g] = room(['watching', 'watching'], [null, null, null, null]);
    expect(watcherRunner(r, g, 0)).toBe(0);
    expect(shouldPlay(r, g, 0, 2, 0)).toBe(true);
    expect(shouldPlay(r, g, 1, 2, 0)).toBe(false);
    const [r2, g2] = room(['lapsed', 'watching'], [0, null, null, null]);
    expect(watcherRunner(r2, g2, 0)).toBe(1);
    expect(shouldPlay(r2, g2, 1, 0, 0)).toBe(true);
  });
});

describe('keepRoom', () => {
  const view = (index: number): RoomView => ({ room: 'R', phase: 'playing', people: [], statusQuo: 'hearts', ballot: [], seating: [], cast: [], levels: [], names: [], rules: {}, levelNews: null, ruleNews: null, resolveIn: null, overIn: null, recorded: true, games: [], index, you: null });

  it('keeps the old object when a poll says the same thing, so a quiet room costs no render', () => {
    const prev = view(4);
    expect(keepRoom(prev, view(4))).toBe(prev);
  });

  it('takes the new one when anything moved', () => {
    const next = view(5);
    expect(keepRoom(view(4), next)).toBe(next);
    expect(keepRoom(null, next)).toBe(next);
  });
});

describe('reconcile', () => {
  const log = (...actions: unknown[]) => actions.map((action, index) => ({ index, seat: 0, action }));

  it('is settled when both hold the same actions', () => {
    expect(reconcile([], [])).toEqual({ kind: 'settled' });
    expect(reconcile([{ type: 'play', card: 'AS' }], log({ type: 'play', card: 'AS' }))).toEqual({ kind: 'settled' });
  });

  it('plays the log forward one action at a time', () => {
    expect(reconcile(['a'], log('a', 'b', 'c'))).toEqual({ kind: 'apply', index: 1 });
  });

  it('sends our own action while the log has not got it yet', () => {
    expect(reconcile(['a', 'b'], log('a'))).toEqual({ kind: 'send', index: 1 });
  });

  it('rebuilds from the log when someone else won an index we had played', () => {
    expect(reconcile(['a', 'mine'], log('a', 'theirs'))).toEqual({ kind: 'jump' });
    expect(reconcile(['a', 'mine'], log('a', 'theirs', 'more'))).toEqual({ kind: 'jump' });
  });

  it('compares actions by value, whatever order their keys came back in', () => {
    // DynamoDB returned exactly this reordering on the first live check.
    expect(reconcile([{ type: 'pass', cards: ['2C', '3C', '4C'] }], log({ cards: ['2C', '3C', '4C'], type: 'pass' }))).toEqual({ kind: 'settled' });
    expect(reconcile([{ type: 'play', card: 'AS' }], log({ card: 'KS', type: 'play' }))).toEqual({ kind: 'jump' });
  });
});
