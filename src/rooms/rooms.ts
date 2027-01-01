// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a room is and what you may do to one.
 *
 * All of it is written against a `RoomStore` interface rather than DynamoDB,
 * for three reasons: it is unit-testable against an in-memory store, the same
 * code runs the local dev server (`npm run rooms`) so the client and the
 * browser probes need no AWS at all, and the storage decisions stay in one
 * small file (`dynamo.ts`) where they can be read.
 *
 * The server knows no card game's rules. It will happily record an illegal
 * card; what it checks is who you are and that the index is the next one.
 * What it does know are the *table's* rules — seating, readiness, the vote,
 * the shuffle, who deals first — and those live in `table.ts`. See
 * `docs/multiplayer.md` for the bargain and `docs/flows.md` for the design.
 */
import {
  LOST_AFTER_MS,
  LOST_WARNING_MS,
  MAX_ACTIONS,
  MAX_TABLE_RULES,
  MAX_GAMES,
  MAX_NAME_LENGTH,
  MAX_SEATED,
  GAME_OVER_MS,
  RESOLVE_MS,
  ROOM_TTL_MS,
  SEATS_RULE,
  canSeat,
  seatsFor,
  isGameKey,
  isAlgorithmKey,
  type Algorithm,
  type GameKey,
  type GameView,
  type JoinResult,
  type LoggedAction,
  type PollResult,
  type RoomView,
  type TableMove,
} from './protocol';
import {
  arrange,
  ballot,
  currentGame,
  defaultGame,
  draw,
  drawRoll,
  firstDealer,
  gameSeed,
  DEFAULT_LEVEL,
  castOf,
  castForGame,
  withStandIns,
  cleanCast,
  cleanRules,
  isRule,
  drawCast,
  cleanLevel,
  levelsOf,
  reshuffle,
  seatCast,
  seatLevels,
  tableSeats,
  fullCast,
  lastInLine,
  roles,
  seatedIds,
  willRecord,
  type StoredGame,
  type StoredPerson,
  type TableState,
} from './table';
import type { Bell } from './bell';
import { isOwed, LIMITS_MS, PACE_RULE, paceOf } from './pace';
import { aiName } from './personas';
import { cleanChannel, storeRecord, type Channel, type RecordSeat, type RecordStore } from './records';

export type { StoredGame, StoredPerson } from './table';

// ---------------------------------------------------------------------------
// Stored shape
// ---------------------------------------------------------------------------

export interface StoredRoom extends TableState {
  room: string;
  seed: number;
  createdAt: number;
  /** When everyone became Ready; the table deals RESOLVE_MS later. */
  resolveAt: number | null;
  /** Game over: when the table moves on to seating by itself. */
  overUntil?: number | null;
  /** Bumped on every write, so a lost update is detected rather than silent. */
  version: number;
  /** Epoch *seconds*, which is what DynamoDB's TTL wants. Pushed on by activity. */
  expiresAt: number;
  /** The site the browser that opened it was on (records.ts, `channel`), for the room's records. */
  channel?: Channel;
}

/** An action as it is kept: with when it landed (`at`), by the server's clock, which a turn's time is counted from. */
export type StoredAction = LoggedAction;

export interface RoomStore {
  /** Fails if the id is taken, so a collision cannot clobber a live room. */
  create(room: StoredRoom): Promise<boolean>;
  get(id: string): Promise<StoredRoom | null>;
  /** Writes only if the stored version still matches `room.version - 1`. */
  put(room: StoredRoom): Promise<boolean>;
  /** Fails if that index of that game is already taken. This is the whole concurrency story. */
  append(id: string, game: number, entry: StoredAction, expiresAt: number): Promise<boolean>;
  list(id: string, game: number, since: number): Promise<StoredAction[]>;
  /** The last action written in that game and when it landed, or null for an empty log. */
  last(id: string, game: number): Promise<{ index: number; at?: number } | null>;
  /**
   * What a poll needs, in one read: the room, `game`'s actions from `since` on, and how far its log has got.
   * Null when one read can't tell (no such room, or too long a log), and then the three above do.
   */
  look(id: string, game: number, since: number): Promise<Look | null>;
}

export interface Look {
  room: StoredRoom;
  actions: StoredAction[];
  /** The last action in the room's latest game, if that is the game asked for; `undefined` if it is another. */
  last: { index: number; at?: number } | null | undefined;
}

/** Injected so this file needs no crypto import and tests stay deterministic. */
export interface Ids {
  roomId(): string;
  token(): string;
  hash(value: string): string;
  /** A number in [0, 1), for the shuffle and a room's seed. */
  random(): number;
}

export class RoomError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Everyone who ever sat at this table, ghosts included. Far above any real game night. */
const MAX_PEOPLE = 16;

/** A Keep-stats id, like a player id posted straight to /records: a secret
 *  the browser holds, never stored raw (records.md rule 1). */
const MAX_STATS_ID_LENGTH = 128;

/** How many hexish characters of a hashed key make it into a record id —
 *  see `recordRoomGame` below. Well short of the id length /records allows. */
const ROOM_RECORD_ID_LENGTH = 40;

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

function gameView(g: StoredGame): GameView {
  return {
    number: g.number,
    game: g.game,
    seed: g.seed,
    seats: [...g.seats],
    dealer: g.dealer,
    dealt: g.dealt,
    draw: g.draw,
    levels: levelsOf(g),
    names: g.seats.map((owner, seat) => (owner === null ? aiName(g, seat) : null)),
    rules: g.rules ?? {},
    chosen: g.chosen ?? null,
    over: g.over,
    winners: g.winners ? g.winners.map((seat) => g.seats[seat] ?? null) : null,
    winnerSeats: g.winners ? [...g.winners] : null,
  };
}

/** The game the table plays next if nobody votes for another. */
const nextGame = (r: StoredRoom, players: number) => defaultGame(r.statusQuo, players, tableSeats(r, r.statusQuo));

function view(room: StoredRoom, now: number, index: number, you: number | null): RoomView {
  const r = roles(room);
  const seating = room.phase === 'seating';
  const seated = seatedIds(room);
  const preview = nextGame(room, seated.length);
  const previewSeats = seating ? arrange(room.arrangement, seated, tableSeats(room, preview)) : [];
  // Who the *table* records for: whoever is seated at seating, or the seats
  // of the game being played or gloated over — never a game already back to
  // seating (there recorded already looks at the next one).
  const latest = room.games[room.games.length - 1] ?? null;
  const recordedIds = seating ? seated : (latest?.seats.filter((s): s is number => s !== null) ?? seated);
  const cast = castOf(room);
  const previewCast = seatCast(previewSeats);
  const previewLevels = seatLevels(preview, previewSeats, previewCast, cast);
  return {
    room: room.room,
    phase: room.phase,
    // The secret ballot (docs/flows.md): until the draw, each screen sees
    // only its own vote, so nobody can tell that a choice is disputed.
    people: room.people.map((p, i) => ({
      id: p.id,
      name: p.name,
      role: r[i]!,
      ready: p.ready,
      vote: p.id === you ? p.vote : null,
      stop: p.stop,
      onward: p.onward ?? false,
      lostIn: p.id !== you && r[i] === 'seated' && lostIn(p, now) <= LOST_WARNING_MS ? Math.max(0, lostIn(p, now)) : null,
      levels: {},
    })),
    statusQuo: room.statusQuo,
    rules: room.rules ?? {},
    ballot: seating ? ballot(room).map((o) => ({ ...o, votes: o.votes.filter((id) => id === you) })) : [],
    seating: previewSeats,
    cast,
    // The AIs in the seating shown: the cast, seated as the next game will seat them.
    // A person's partner at its partner level (table.ts, partnersPerson), every other AI at its own.
    levels: Array.from({ length: MAX_SEATED }, (_, seat) => previewLevels[seat] ?? DEFAULT_LEVEL),
    // Nobody yet: a game draws its AIs' names as it is dealt (castForGame), so until then each is just an AI.
    names: previewCast.map((c) => (c === null ? null : 'AI')),
    levelNews: room.levelNews ?? null,
    ruleNews: room.ruleNews ?? null,
    ruleBy: room.ruleBy ?? {},
    resolveIn: seating && room.resolveAt !== null ? Math.max(0, room.resolveAt - now) : null,
    overIn: room.phase === 'over' && room.overUntil ? Math.max(0, room.overUntil - now) : null,
    recorded: willRecord(room.people, recordedIds),
    games: room.games.map(gameView),
    index,
    you,
  };
}

// ---------------------------------------------------------------------------
// The sweep: what time alone changes about a table
// ---------------------------------------------------------------------------

/**
 * Bring a table up to `now`. Run on every read and every write, so nothing
 * needs a timer: a player quiet for LOST_AFTER_MS is lost, a table that has
 * been all-Ready for RESOLVE_MS deals. Returns whether anything changed.
 */
function sweep(room: StoredRoom, now: number): boolean {
  let changed = false;

  // Losing a player. Only someone the table is waiting on can be lost: a
  // player in this game, or anyone at the table while it is seating.
  const r = roles(room);
  room.people.forEach((p, i) => {
    if (r[i] === 'seated' && now - p.seenAt > LOST_AFTER_MS) {
      p.lapsed = true;
      p.ready = false;
      p.stop = false;
      changed = true;
    }
  });

  // The gloat is over: back to seating.
  if (room.phase === 'over' && (!room.overUntil || now >= room.overUntil)) {
    toSeating(room);
    changed = true;
  }

  if (room.phase === 'seating') {
    const seated = room.people.filter((p) => seatedIds(room).includes(p.id));
    // With nobody seated, a majority of the watchers Ready deals the AIs in, to be watched (the owner, 2026-10-04 and
    // 2026-10-26). Alone, that is your own Ready.
    const watchers = room.people.filter((p) => p.ghost && !p.lapsed);
    const watchersReady = seated.length === 0 && watchers.filter((p) => p.ready).length * 2 > watchers.length;
    const allReady = (seated.length > 0 && seated.every((p) => p.ready)) || watchersReady;
    if (!allReady && room.resolveAt !== null) {
      room.resolveAt = null;
      changed = true;
    }
    if (allReady && room.resolveAt === null) {
      // Alone, there is nothing to draw and nobody to shuffle: deal now.
      room.resolveAt = seated.length <= 1 ? now : now + RESOLVE_MS;
      changed = true;
    }
    if (allReady && room.resolveAt !== null && now >= room.resolveAt) {
      startGame(room, now);
      changed = true;
    }
  }
  return changed;
}

/** How long until this person is lost, if nothing more is heard from them. */
function lostIn(p: StoredPerson, now: number): number {
  return p.seenAt + LOST_AFTER_MS - now;
}

function startGame(room: StoredRoom, now: number): void {
  const number = room.games.length;
  if (number >= MAX_GAMES) throw new RoomError(409, 'this room has played all its games; open a new one');
  const seated = seatedIds(room);
  // With nobody seated (watchers dealing the AIs in), there are no votes: the table's own game.
  const result = seated.length === 0 ? { options: [], winner: room.statusQuo, disputed: false } : draw(ballot(room), drawRoll(room.seed, number));
  const seats = arrange(room.arrangement, seated, tableSeats(room, result.winner));
  const previous = room.games[number - 1] ?? null;
  const seed = gameSeed(room.seed, number);
  // The cast takes the AI seats, in order, each at its own level (plan 17), under names this game draws afresh.
  room.cast = castForGame(castOf(room), seed);
  const sat = seatCast(seats);
  // Another game's rules mean nothing to this one. The table's pace is nobody's but the table's, and stays.
  if (result.winner !== room.statusQuo) room.rules = Object.fromEntries(Object.entries(room.rules ?? {}).filter(([key]) => key === PACE_RULE.key));
  // Nobody playing, Oh Sh*t seats one AI more than a table keeps: a stand-in takes it, for this game only.
  const cast = withStandIns(room.cast, sat, seed);
  room.games.push({
    number,
    game: result.winner,
    seed,
    seats,
    dealer: firstDealer(previous, seats, seed),
    dealt: false,
    draw: result,
    cast: sat,
    names: sat.map((c) => (c === null ? null : cast[c]!.name)),
    levels: seatLevels(result.winner, seats, sat, cast),
    rules: room.rules ?? {},
    movedAt: now,
    over: false,
    winners: null,
    lastDealer: null,
  });
  room.phase = 'playing';
  room.statusQuo = result.winner;
  room.resolveAt = null;
  for (const p of room.people) {
    p.ready = false;
    p.vote = null;
    delete p.levels;
    p.stop = false;
  }
}

/**
 * The game is over. Played out, the table stays on it for a moment — the
 * winners get to gloat over the full scoreboard (docs/flows.md) — and moves
 * on to seating when most vote to, or after GAME_OVER_MS. Stopped early,
 * there is nothing to gloat about: straight to seating.
 */
function endGame(room: StoredRoom, game: StoredGame, winners: number[] | null, lastDealer: number | null, now: number): void {
  game.over = true;
  game.winners = winners;
  game.lastDealer = lastDealer;
  room.resolveAt = null;
  for (const p of room.people) {
    p.stop = false;
    p.onward = false;
  }
  if (winners === null) toSeating(room);
  else {
    room.phase = 'over';
    room.overUntil = now + GAME_OVER_MS;
  }
}

function toSeating(room: StoredRoom): void {
  room.phase = 'seating';
  room.overUntil = null;
  room.resolveAt = null;
  for (const p of room.people) p.onward = false;
}

// ---------------------------------------------------------------------------
// Reading and writing a room, with the version check retried
// ---------------------------------------------------------------------------

async function load(store: RoomStore, id: string): Promise<StoredRoom> {
  const room = await store.get(id);
  if (!room) throw new RoomError(404, 'no such room');
  return room;
}

/**
 * Read, sweep, change, write — and if someone else wrote in between, do it
 * again. Two people readying at the same moment is the case this is for.
 *
 * `heard` is the token of whoever is asking. They are marked as seen *before*
 * the sweep, or someone quiet for a while would be lost by the very request
 * that shows they are here.
 */
async function change<T>(
  store: RoomStore,
  ids: Ids,
  id: string,
  now: number,
  heard: unknown,
  edit: (room: StoredRoom) => T,
  tries = 5,
): Promise<[StoredRoom, T]> {
  for (let i = 0; i < tries; i++) {
    const room = structuredClone(await load(store, id));
    const asking = personFor(room, heard, ids);
    if (asking) asking.seenAt = now;
    sweep(room, now);
    const result = edit(room);
    sweep(room, now);
    room.version += 1;
    room.expiresAt = Math.floor((now + ROOM_TTL_MS) / 1000);
    if (await store.put(room)) return [room, result];
  }
  throw new RoomError(409, 'the table changed under us; try again');
}

// ---------------------------------------------------------------------------
// Input checking. Everything here arrives from a browser.
// ---------------------------------------------------------------------------

function cleanName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim().slice(0, MAX_NAME_LENGTH) : '';
  // Control characters would wreck the strip's one-line layout; everything
  // else is theirs to choose, emoji included.
  const printable = [...name].filter((c) => {
    const code = c.codePointAt(0)!;
    return code >= 0x20 && code !== 0x7f;
  });
  // Trim again: stripping a control character can leave the space beside it.
  return printable.join('').trim();
}

/** Constant-ish time compare, so a wrong token leaks nothing by timing. */
function sameToken(hash: string, stored: string): boolean {
  if (stored.length !== hash.length) return false;
  let diff = 0;
  for (let i = 0; i < hash.length; i++) diff |= hash.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}

/** The person a token belongs to, or null. */
function personFor(room: StoredRoom, token: unknown, ids: Ids): StoredPerson | null {
  if (typeof token !== 'string' || token === '') return null;
  const hash = ids.hash(token);
  return room.people.find((p) => sameToken(hash, p.tokenHash)) ?? null;
}

function whoever(room: StoredRoom, token: unknown, ids: Ids): StoredPerson {
  const p = personFor(room, token, ids);
  if (!p) throw new RoomError(401, 'you are not at this table');
  return p;
}

function newPerson(id: number, name: string, tokenHash: string, now: number): StoredPerson {
  return { id, name, tokenHash, seenAt: now, ready: false, vote: null, ghost: false, lapsed: false, stop: false, onward: false };
}

// ---------------------------------------------------------------------------
// What you can do
// ---------------------------------------------------------------------------

/** Open a room, with you at it. The game is what everyone's vote starts on. */
export async function createRoom(store: RoomStore, ids: Ids, now: number, body: unknown): Promise<JoinResult> {
  const b = (body ?? {}) as { game?: unknown; name?: unknown; seed?: unknown; dealer?: unknown; actions?: unknown; cast?: unknown; rules?: unknown; channel?: unknown };
  if (!isGameKey(b.game)) throw new RoomError(400, 'unknown game');
  const token = ids.token();
  // The seed is the one thing a client may choose, so "play this deal with
  // me" works. It is not secret — see the honour-system note in the doc.
  const seed = typeof b.seed === 'number' && Number.isInteger(b.seed) && b.seed >= 0 ? b.seed >>> 0 : Math.floor(ids.random() * 0xffffffff) >>> 0;
  let arrangement = Math.floor(ids.random() * 0xffffffff) >>> 0;
  const rules = cleanRules(b.rules);
  const n = seatsFor(b.game, rules);
  const expiresAt = Math.floor((now + ROOM_TTL_MS) / 1000);

  // Inviting mid-game (docs/plans/02-unify.md) carries the hand so far into
  // the room it opens: given both a dealer and its log, the room opens
  // already playing that hand — seat 0 (you) and the rest AI, exactly as it
  // stood locally. Anyone who follows the invite arrives mid-game, so they
  // are a Ghost until the next seating (the existing rule, untouched).
  const dealer = typeof b.dealer === 'number' && Number.isInteger(b.dealer) && b.dealer >= 0 && b.dealer < n ? b.dealer : null;
  const actions = Array.isArray(b.actions) ? b.actions : null;
  const seeded = dealer !== null && actions !== null;
  // You were seat 0 where the hand was dealt, so an order of chairs that puts you there, or you would be given somebody
  // else's cards. The next one along that does: a few tries.
  if (seeded) while (arrange(arrangement, [0], n)[0] !== 0) arrangement = (arrangement + 1) >>> 0;
  // The table's AIs (plan 17): the ones a browser brings (solo's own, carried
  // into the room an invite opens, under the names its game gave them), or
  // drawn fresh. Like the seed, a client may choose them; they are only names
  // and levels. Every game dealt here draws its own names (castForGame).
  const cast = fullCast(cleanCast(b.cast) ?? drawCast(seed), seed);
  const seats = arrange(arrangement, [0], n);
  const sat = seatCast(seats);

  const room: StoredRoom = {
    room: ids.roomId(),
    seed,
    phase: seeded ? 'playing' : 'seating',
    people: [newPerson(0, cleanName(b.name), ids.hash(token), now)],
    games: seeded
      ? [
          {
            number: 0,
            game: b.game,
            seed,
            seats,
            dealer: dealer!,
            dealt: true,
            draw: { options: [], winner: b.game, disputed: false },
            cast: sat,
            names: sat.map((c) => (c === null ? null : cast[c]!.name)),
            levels: sat.map((c) => (c === null ? null : cast[c]!.level)),
            rules,
            movedAt: now,
            over: false,
            winners: null,
            lastDealer: null,
          },
        ]
      : [],
    statusQuo: b.game,
    rules,
    arrangement,
    cast,
    resolveAt: null,
    createdAt: now,
    ...(cleanChannel(b.channel) ? { channel: cleanChannel(b.channel) } : {}),
    version: 1,
    expiresAt,
  };
  if (!(await store.create(room))) throw new RoomError(503, 'could not open a room; try again');

  if (seeded) {
    // No replay validation here either — rooms never check a card game's
    // legality (the honour system, docs/multiplayer.md); this is exactly as
    // trusting as every other action a client posts.
    for (let i = 0; i < actions!.length; i++) {
      const a = (actions![i] ?? {}) as { seat?: unknown; action?: unknown; by?: unknown };
      if (typeof a.seat !== 'number' || !Number.isInteger(a.seat) || a.seat < 0 || a.seat >= n) throw new RoomError(400, `bad seat on action ${i}`);
      if (a.action === undefined || a.action === null) throw new RoomError(400, `no action at ${i}`);
      // Which algorithm chose an AI's move comes along too; only an AI seat's can say.
      const by = seats[a.seat] === null && isAlgorithmKey(a.by) ? { by: a.by } : {};
      await store.append(room.room, 0, { index: i, seat: a.seat, action: a.action, ...by }, expiresAt);
    }
  }

  return { room: view(room, now, seeded ? actions!.length : 0, 0), you: 0, token };
}

/**
 * Arrive at a table. Following the link seats you — during seating you are
 * seated straight away; during a game you watch it and are seated at the
 * next seating. Arriving again with your token just says you're here.
 */
export async function joinRoom(store: RoomStore, ids: Ids, now: number, id: string, body: unknown, bell: Bell | null = null): Promise<JoinResult> {
  const b = (body ?? {}) as { name?: unknown; token?: unknown };
  const [room, [you, token]] = await change(store, ids, id, now, b.token, (r): [number, string] => {
    const known = personFor(r, b.token, ids);
    if (known) {
      if (typeof b.name === 'string' && cleanName(b.name)) known.name = cleanName(b.name);
      return [known.id, b.token as string];
    }
    if (r.people.length >= MAX_PEOPLE) throw new RoomError(409, 'this table is full');
    const fresh = ids.token();
    r.people.push({ ...newPerson(r.people.length, cleanName(b.name), ids.hash(fresh), now), place: lastInLine(r.people) });
    return [r.people.length - 1, fresh];
  });
  const [index] = await Promise.all([nextIndex(store, room), tell(bell, room, now, you)]);
  return { room: view(room, now, index, you), you, token };
}

/** Ring for the others at this table, if anybody else is here to hear it (heard from lately, seated or not). */
async function tell(bell: Bell | null, room: StoredRoom, now: number, by: number): Promise<void> {
  if (bell && room.people.some((p) => p.id !== by && now - p.seenAt < LOST_AFTER_MS)) await bell.ring(room.room, by);
}

async function nextIndex(store: RoomStore, room: StoredRoom): Promise<number> {
  return (await progress(store, room)).index;
}

/** The current game's next index, and when the table last moved on; null between games. */
async function progress(store: RoomStore, room: StoredRoom, known?: Look['last']): Promise<{ index: number; movedAt: number | null; openedAt: number | null }> {
  const game = currentGame(room);
  if (!game) return { index: 0, movedAt: null, openedAt: null };
  const last = known === undefined ? await store.last(room.room, game.number) : known;
  const movedAt = Math.max(game.movedAt ?? 0, last?.at ?? 0);
  return { index: last ? last.index + 1 : 0, movedAt: movedAt || null, openedAt: game.movedAt ?? null };
}

/** How far the current game's log has got, for a claim about it: since when the claim counts, and who has moved since. */
interface Claimed {
  game: number;
  index: number;
  at: number;
  /** For a round everyone answers at once: the seats that have moved since it began. */
  moved: number[];
}
async function claimed(store: RoomStore, id: string, from: unknown): Promise<Claimed | null> {
  const game = currentGame(await load(store, id));
  if (!game) return null;
  const last = await store.last(id, game.number);
  const index = last ? last.index + 1 : 0;
  if (from === undefined) return { game: game.number, index, at: last?.at ?? 0, moved: [] };
  // A round is at most a move for each seat: one that began longer ago is over.
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 0 || from > index || index - from >= game.seats.length) return null;
  const since = await store.list(id, game.number, Math.max(0, from - 1));
  return { game: game.number, index, at: since.find((a) => a.index === from - 1)?.at ?? 0, moved: since.filter((a) => a.index >= from).map((a) => a.seat) };
}

/** Everyone playing this game who is still here to play it. */
function present(room: StoredRoom, game: StoredGame): StoredPerson[] {
  return room.people.filter((p) => game.seats.includes(p.id) && !p.lapsed);
}

/**
 * One request per tick gets everything: the table, and whatever has been
 * played in `game` since you last looked. Passing your token also says you
 * are still here, which is what keeps you from being lost.
 */
export async function pollRoom(
  store: RoomStore,
  ids: Ids,
  now: number,
  id: string,
  query: { game?: unknown; since?: unknown; token?: unknown },
): Promise<PollResult> {
  const game = typeof query.game === 'number' && Number.isInteger(query.game) ? query.game : null;
  const since = typeof query.since === 'number' && query.since >= 0 ? Math.floor(query.since) : 0;
  let seen = game !== null && game >= 0 ? await store.look(id, game, since) : null;
  let room = seen?.room ?? (await load(store, id));
  const me = personFor(room, query.token, ids);

  // Write only when it would change the answer: a stamp per poll per player
  // would be four writes a second for nothing. A third of the lost window is
  // often enough to never be lost by accident.
  const stale = me !== null && now - me.seenAt > LOST_AFTER_MS / 3;
  const probe = structuredClone(room);
  if (stale || sweep(probe, now)) {
    [room] = await change(store, ids, id, now, query.token, () => undefined);
    // The table has moved on from what was read.
    seen = null;
  }

  const asked = game ?? room.games.length - 1;
  const kept = seen ? seen.actions : asked >= 0 && asked < room.games.length ? await store.list(id, asked, since) : [];
  const r = roles(room);
  const warnings = room.people.filter((p, i) => r[i] === 'seated' && p.id !== me?.id).map((p) => lostIn(p, now) - LOST_WARNING_MS);
  const warnIn = warnings.filter((ms) => ms > 0).reduce<number | null>((least, ms) => (least === null || ms < least ? ms : least), null);
  const { index, movedAt, openedAt } = await progress(store, room, seen?.last);
  const ago = (at: number | null | undefined) => (typeof at === 'number' ? Math.max(0, now - at) : null);
  return {
    room: view(room, now, index, me?.id ?? null),
    actions: kept.map(({ at: _at, ...entry }) => entry),
    landedAgo: kept.map((a) => ago(a.at)),
    warnIn,
    movedAgo: ago(movedAt),
    openedAgo: ago(openedAt),
  };
}

/**
 * Set an AI's level, for everyone, now (docs/plans/17-the-cast.md). Anarchy:
 * any player may, at any time, and the last tap stands. No vote and no draw,
 * and nobody's Ready is cleared, like the shuffle. Watchers, Ghosts and
 * lost players can't: *"Watchers don't have skin in the game."*
 *
 * At seating `seat` is in the seating shown; otherwise in the latest game's
 * seats. The level belongs to the cast member in that seat, so it holds for
 * the rest of this game and every game after. At game over it is only for
 * the games after: a finished game's levels are history.
 */
function setLevel(r: StoredRoom, p: StoredPerson, seat: unknown, level: unknown): void {
  // An older client may still send random or chart: that is Medium now (docs/design.md), not an error.
  const chosen = cleanLevel(level);
  if (chosen === null) throw new RoomError(400, 'unknown level');
  if (typeof seat !== 'number' || !Number.isInteger(seat) || seat < 0 || seat >= MAX_SEATED) throw new RoomError(400, 'no such seat');
  if (p.lapsed) throw new RoomError(409, 'take your seat back first');
  const cast = castOf(r);
  let member: number | null;
  let game: StoredGame | null = null;
  if (r.phase === 'seating') {
    if (roles(r)[r.people.indexOf(p)] !== 'seated') throw new RoomError(403, 'only a player sets an AI’s level');
    const seated = seatedIds(r);
    const preview = arrange(r.arrangement, seated, tableSeats(r, nextGame(r, seated.length)));
    if (seat >= preview.length || preview[seat] !== null) throw new RoomError(409, 'no AI in that seat');
    member = seatCast(preview)[seat]!;
  } else {
    game = r.games[r.games.length - 1]!;
    if (!game.seats.includes(p.id)) throw new RoomError(403, 'only a player sets an AI’s level');
    if (seat >= game.seats.length || game.seats[seat] !== null) throw new RoomError(409, 'no AI in that seat');
    // A game from before casts has no member to set: only its own seat changes.
    member = game.cast?.[seat] ?? null;
  }
  // In a game, the name it gave that seat; at seating nobody has a name yet (castForGame).
  const name = game ? aiName(game, seat) : 'an AI';
  // A stand-in's seat (withStandIns) has no member to keep a level for: only its own seat changes.
  if (member !== null && member >= cast.length) member = null;
  if (member !== null) {
    // A level someone chose is the AI's everywhere, as a partner or not: only one nobody has touched starts at Hard
    // as a person's partner (table.ts, memberLevel), so a tap never sets a level the next game might not use.
    cast[member] = { ...cast[member]!, level: chosen, partner: chosen };
    r.cast = cast;
  }
  if (game && r.phase === 'playing') game.levels = levelsOf(game).map((l, s) => (s === seat ? chosen : l));
  r.levelNews = { n: (r.levelNews?.n ?? 0) + 1, by: p.id, name, level: chosen };
}

/**
 * Everything a person does to the table itself: name, vote, ready, shuffle,
 * and the rest. `records` is null where records are switched off (same
 * story as `api.ts`'s two dedicated routes) — a finished game's recording
 * (below) is then simply skipped, never refused.
 */
export async function moveRoom(store: RoomStore, ids: Ids, now: number, id: string, body: unknown, records: RecordStore | null = null, bell: Bell | null = null): Promise<RoomView> {
  const b = (body ?? {}) as Partial<TableMove> & { token?: unknown; statsId?: unknown };
  // Set inside the edit below, on the attempt that actually succeeds — change()
  // retries the whole edit on a write conflict, so it is reset at the top of
  // it every time (docs/records.md rule 6: the room records itself, once,
  // for the request whose 'over' genuinely ended the game).
  let justEnded: StoredGame | null = null;
  // The log is not the room's record, so how far it has got is read first. Anything that lands in between makes this
  // stale by a moment, and then that move and the AI's race for one index, which the log settles.
  const moved = b.type === 'timeup' ? await claimed(store, id, b.from) : null;
  const [room, you] = await change(store, ids, id, now, b.token, (r) => {
    justEnded = null;
    const p = whoever(r, b.token, ids);
    const seating = r.phase === 'seating';
    const game = currentGame(r);
    switch (b.type) {
      case 'name': {
        const name = cleanName(b.name);
        if (!name) throw new RoomError(400, 'a name, please');
        p.name = name;
        break;
      }
      case 'vote': {
        if (!seating) throw new RoomError(409, 'votes are for between games');
        const vote = b.vote === null || b.vote === undefined ? null : b.vote;
        if (vote !== null && !isGameKey(vote)) throw new RoomError(400, 'unknown game');
        // You can't be done choosing while you're still choosing.
        if (vote !== p.vote) p.ready = false;
        p.vote = vote;
        break;
      }
      case 'level':
        setLevel(r, p, b.seat, b.level);
        break;
      case 'rule': {
        if (!seating) throw new RoomError(409, 'the rules are chosen between games');
        // Players only, as with the levels: "Watchers don't have skin in the game."
        if (!seatedIds(r).includes(p.id)) throw new RoomError(409, 'sit down to change the rules');
        const { key, value } = b;
        if (key === undefined || value === undefined || !isRule(key, value)) throw new RoomError(400, 'no such rule');
        const rules = r.rules ?? {};
        if (rules[key] === value) break;
        // How many sit is the one rule read here: the chairs are this table's to put out, and nobody's is taken away.
        if (key === SEATS_RULE) {
          if (!canSeat(r.statusQuo, value)) throw new RoomError(400, 'this game cannot seat that many');
          if (value < seatedIds(r).length) throw new RoomError(409, 'more people than that are sitting here');
        }
        if (!(key in rules) && Object.keys(rules).length >= MAX_TABLE_RULES) throw new RoomError(400, 'too many rules');
        r.rules = { ...rules, [key]: value };
        r.ruleNews = { n: (r.ruleNews?.n ?? 0) + 1, by: p.id, key, value };
        r.ruleBy = { ...r.ruleBy, [key]: p.id };
        // Everyone agreed to a different game: they say so again (the owner, 2026-12-22).
        for (const q of r.people) q.ready = false;
        break;
      }
      case 'ready':
        if (!seating) throw new RoomError(409, 'the game has started');
        p.ready = b.ready === true;
        break;
      case 'shuffle': {
        if (!seating) throw new RoomError(409, 'the game has started');
        // Anyone may. Nobody's Ready is cleared: the funniest answer.
        const seated = seatedIds(r);
        r.arrangement = reshuffle(r.arrangement, seated, tableSeats(r, nextGame(r, seated.length)), ids.random);
        break;
      }
      case 'ghost':
        if (!seating) throw new RoomError(409, 'you can change that between games');
        // Sitting down again is coming again: behind whoever is in a chair now.
        if (p.ghost && b.ghost !== true) p.place = lastInLine(r.people);
        p.ghost = b.ghost === true;
        p.ready = false;
        break;
      case 'rejoin':
        // Back at a seat it may be the turn of: their time starts now.
        if (p.lapsed && game?.seats.includes(p.id)) game.movedAt = now;
        if (p.lapsed && seating) p.place = lastInLine(r.people);
        p.lapsed = false;
        break;
      case 'take': {
        // A watcher takes an AI's seat in the game being played, at once (the owner, 2026-10-26: watching from an
        // AI's seat, a tap to take it). Only an AI's seat, and only by someone not already playing this game.
        if (!game) throw new RoomError(409, 'no game to sit down at');
        if (typeof b.seat !== 'number' || !Number.isInteger(b.seat) || b.seat < 0 || b.seat >= game.seats.length) throw new RoomError(400, 'no such seat');
        if (game.seats.includes(p.id)) throw new RoomError(409, 'you are already playing');
        if (game.seats[b.seat] !== null) throw new RoomError(409, 'that seat is taken');
        game.seats[b.seat] = p.id;
        game.movedAt = now;
        p.ghost = false;
        p.lapsed = false;
        break;
      }
      case 'privacy': {
        const level = b.privacy;
        if (level !== 'private' && level !== 'default' && level !== 'keep') throw new RoomError(400, 'unknown privacy level');
        if (level === 'keep') {
          if (typeof b.statsId !== 'string' || b.statsId.length === 0 || b.statsId.length > MAX_STATS_ID_LENGTH) {
            throw new RoomError(400, 'a stats id, please');
          }
          p.statsHash = ids.hash(b.statsId);
        } else {
          p.statsHash = null;
        }
        p.privacy = level;
        break;
      }
      case 'deal':
        if (!game || game.number !== b.game) throw new RoomError(409, 'that game is not being played');
        if (!game.dealt) game.movedAt = now;
        game.dealt = true;
        break;
      case 'timeup': {
        // Too late, or somebody else said so first: nothing to do, and nothing wrong.
        if (!game || !moved || game.number !== b.game || moved.game !== game.number) break;
        if (b.from === undefined && moved.index !== b.index) break;
        if (p.lapsed || !game.seats.includes(p.id)) throw new RoomError(403, 'only a player says time is up');
        if (typeof b.seat !== 'number' || !isOwed(b.owed)) throw new RoomError(400, 'no such seat');
        const chosen = game.chosen && game.chosen.from === b.from ? game.chosen.seats : [];
        const late = b.from === undefined ? [b.seat] : game.seats.map((_, seat) => seat).filter((seat) => !moved.moved.includes(seat) && !chosen.includes(seat));
        const slow = present(r, game).filter((x) => late.includes(game.seats.indexOf(x.id)));
        // Alone with the AIs, nobody is kept waiting: the table waits for you for ever.
        if (present(r, game).length < 2) break;
        if (now - Math.max(game.movedAt ?? now, moved.at) < LIMITS_MS[paceOf(game.rules)][b.owed]) break;
        for (const x of slow) {
          x.lapsed = true;
          x.stop = false;
        }
        break;
      }
      case 'chosen': {
        if (!game || game.number !== b.game) break; // that game is done
        const seat = game.seats.indexOf(p.id);
        if (seat < 0) throw new RoomError(403, 'only a player chooses');
        if (typeof b.from !== 'number' || !Number.isInteger(b.from) || b.from < 0 || b.from > MAX_ACTIONS) throw new RoomError(400, 'no such round');
        // Late news of a round that is over.
        if (game.chosen && game.chosen.from > b.from) break;
        const others = game.chosen?.from === b.from ? game.chosen.seats.filter((s) => s !== seat) : [];
        game.chosen = { from: b.from, seats: b.chosen === true ? [...others, seat].sort((x, y) => x - y) : others };
        break;
      }
      case 'over': {
        if (!game || game.number !== b.game) break; // someone else said so first
        const n = game.seats.length;
        const winners = Array.isArray(b.winners) ? b.winners.filter((s): s is number => Number.isInteger(s) && s >= 0 && s < n) : [];
        const last = typeof b.lastDealer === 'number' && Number.isInteger(b.lastDealer) && b.lastDealer >= 0 && b.lastDealer < n ? b.lastDealer : null;
        endGame(r, game, winners, last, now);
        // A genuine finish. A stop goes through 'stop', below, and leaves
        // the game as its finished hands recorded it (records.md rule 6).
        justEnded = game;
        break;
      }
      case 'hand':
        // A hand is over: record the game so far. Only the game being
        // played; a late report about an earlier one changes nothing.
        if (game && game.number === b.game && !game.over) justEnded = game;
        break;
      case 'stop': {
        if (!game) throw new RoomError(409, 'no game to stop');
        p.stop = b.stop === true;
        // Stopping everyone's game needs most of them: more than half of
        // those playing it. The one vote that is not a lottery.
        const playing = present(r, game);
        if (playing.filter((x) => x.stop).length * 2 > playing.length) endGame(r, game, null, null, now);
        break;
      }
      case 'onward': {
        if (r.phase !== 'over') break; // already moved on
        p.onward = b.onward === true;
        // Most of those who played it, and are still here, have seen enough.
        const last = r.games[r.games.length - 1]!;
        const players = r.people.filter((x) => last.seats.includes(x.id) && !x.lapsed);
        if (players.filter((x) => x.onward).length * 2 > players.length) toSeating(r);
        break;
      }
      default:
        throw new RoomError(400, 'no such move');
    }
    return p.id;
  });
  // Neither of these changes what anybody else sees.
  if (b.type !== 'privacy' && b.type !== 'hand') await tell(bell, room, now, you);
  if (justEnded && records) {
    try {
      await recordRoomGame(store, records, ids, now, room, justEnded);
    } catch (err) {
      // A failed record must never fail the move that ended the hand or the game.
      console.error('failed to record a room game', err);
    }
  }
  return view(room, now, await nextIndex(store, room), you);
}

/**
 * The id a room's game is recorded under. The room code goes into the hash only, never into the record itself
 * (records.md rule 5): a hash of it identifies the game without spelling it out, and scrubbed to alphanumeric because
 * a hash may be base64.
 */
export function roomRecordId(room: Pick<StoredRoom, 'room' | 'createdAt'>, game: number, ids: Pick<Ids, 'hash'>): string {
  const key = ids.hash(`${room.room}:${room.createdAt}:${game}`).replace(/[^A-Za-z0-9]/g, '');
  return `room-${key.slice(0, ROOM_RECORD_ID_LENGTH)}`;
}

/**
 * Write a room game to the archive as far as it has gone (docs/records.md
 * rule 6): at each finished hand and at game over, the room records itself
 * from its own log rather than a client uploading it, always under the same
 * id, so each write carries the same record further. Skipped — not refused
 * — when the table would not record it (at least half its human players are
 * Private).
 */
async function recordRoomGame(store: RoomStore, records: RecordStore, ids: Ids, now: number, room: StoredRoom, game: StoredGame): Promise<void> {
  const humanIds = game.seats.filter((s): s is number => s !== null);
  if (!willRecord(room.people, humanIds)) return;
  const log = (await store.list(room.room, game.number, 0)).slice().sort((a, b) => a.index - b.index);
  const levels = levelsOf(game);
  const seats: RecordSeat[] = game.seats.map((owner, seat): RecordSeat => {
    // The level it started at; every move of its own says which algorithm chose it (`by`).
    if (owner === null) return { kind: 'ai', difficulty: startLevel(log, seat) ?? levels[seat] ?? DEFAULT_LEVEL };
    const person = room.people.find((p) => p.id === owner);
    return { kind: 'human', playerHash: person?.privacy === 'keep' ? (person.statsHash ?? null) : null };
  });
  await storeRecord(records, now, {
    id: roomRecordId(room, game.number, ids),
    game: game.game,
    seed: game.seed,
    dealer: game.dealer,
    actions: log.map((a) => ({ seat: a.seat, action: a.action, ...(a.by ? { by: a.by } : {}) })),
    seats,
    assisted: false,
    appVersion: 'rooms',
    channel: room.channel,
  });
}

/** The level an AI seat started a game at: the algorithm behind its first move, if any move says. */
function startLevel(log: readonly LoggedAction[], seat: number): Algorithm | null {
  return log.find((a) => a.seat === seat && a.by)?.by ?? null;
}

/**
 * Append one action to the current game at the index the caller believes is
 * next. The store's conditional write is what makes this safe: if two
 * clients both think index 41 is theirs — which happens whenever two of them
 * decide to play an AI seat — one succeeds and the other is told to look.
 */
export async function appendAction(store: RoomStore, ids: Ids, now: number, id: string, body: unknown, bell: Bell | null = null): Promise<{ index: number }> {
  const b = (body ?? {}) as { game?: unknown; index?: unknown; seat?: unknown; token?: unknown; action?: unknown; by?: unknown };
  const room = await load(store, id);
  sweep(room, now);
  const game = currentGame(room);
  if (!game || game.number !== b.game) throw new RoomError(409, 'that game is not being played');
  if (typeof b.index !== 'number' || !Number.isInteger(b.index) || b.index < 0 || b.index >= MAX_ACTIONS) throw new RoomError(400, 'bad index');
  if (typeof b.seat !== 'number' || !Number.isInteger(b.seat) || b.seat < 0 || b.seat >= game.seats.length) throw new RoomError(400, 'no such seat');
  if (b.action === undefined || b.action === null) throw new RoomError(400, 'no action');

  /*
   * Whose move it is, the server cannot know — that needs the rules. What it
   * can check is that the request comes from someone at the table, and that
   * the seat is theirs or one nobody is playing: an AI seat, or a player who
   * has been lost. That lets anyone present move the AI along without
   * letting them play each other's cards.
   */
  const actor = whoever(room, b.token, ids);
  const owner = game.seats[b.seat];
  const unattended = owner === null || owner === undefined || room.people.find((p) => p.id === owner)?.lapsed === true;
  if (owner !== actor.id && !unattended) throw new RoomError(403, 'that seat is being played by someone else');

  // Which AI algorithm chose it (plan 17), for the records. Only a seat the
  // AI is playing can say so; on a person's own move it is dropped.
  const by = unattended && owner !== actor.id && isAlgorithmKey(b.by) ? { by: b.by } : {};
  const ok = await store.append(id, game.number, { index: b.index, seat: b.seat, action: b.action, ...by, at: now }, Math.floor((now + ROOM_TTL_MS) / 1000));
  if (!ok) throw new RoomError(409, 'that index is taken; poll and try again');
  await tell(bell, room, now, actor.id);
  return { index: b.index };
}

export type { GameKey };
