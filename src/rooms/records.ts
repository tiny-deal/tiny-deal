// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Game records: the archive `docs/records.md` decides on, seen from the
 * server. A record is enough to recompute anything later — seed, first
 * dealer, every action and the seat that made it, who sat where — and
 * nothing else: no names, no room codes, no tokens, no exact times. See that
 * doc before changing any of the shapes below.
 *
 * Written against a `RecordStore` interface rather than DynamoDB, the same
 * way `rooms.ts` is written against `RoomStore`: it makes the finished-game
 * check and the replay validation unit-testable, and it is what lets
 * `npm run rooms` work with no AWS account in sight.
 *
 * The one rule this file exists to enforce (records.md rule 4): the endpoint
 * is public, so nothing is stored until the real engine has replayed it from
 * seed and actions and found nothing illegal. That is also why this file
 * imports its specs from `src/engine` rather than `src/ui/games.ts`, which
 * pairs each game with `localStorage` — a server has no browser to hold.
 */
import { knowsRules } from '../engine/houseRules';
import { specOfLog, SPECS } from '../engine/specs';
import { LAB_KEYS, LEVEL_KEYS, MAX_ACTIONS, isGameKey, type GameKey } from './protocol';
import type { Ids } from './rooms';

// ---------------------------------------------------------------------------
// Stored shape
// ---------------------------------------------------------------------------

// An AI seat's level, or a lab engine (docs/notebook.md, entry 104): what chose its moves, as each `by` says.
const DIFFICULTIES = [...LEVEL_KEYS, ...LAB_KEYS] as const;
type Difficulty = (typeof DIFFICULTIES)[number];

export type RecordSeat =
  | { kind: 'human'; playerHash: string | null }
  | { kind: 'ai'; difficulty: Difficulty };

export interface RecordedAction {
  readonly seat: number;
  /** Opaque here, same as `LoggedAction` in the rooms protocol: only the
   *  engine named by `game` knows what is inside. */
  readonly action: unknown;
  /** The AI algorithm that chose it, when an AI did (plan 17), so mining the
   *  records never has to work out which level made a move. Missing for a
   *  person's move and for a forced one. */
  readonly by?: Difficulty;
}

/** What the replay found, generic across four games with different score
 *  shapes: one number per seat or team, and which of those indices won. */
export interface RecordResult {
  readonly score: readonly number[];
  readonly winner: number | null;
}

export interface StoredRecord {
  readonly id: string;
  readonly game: GameKey;
  readonly seed: number;
  /** The seat that dealt the first hand — the non-dealer for German Whist,
   *  which records who *led* first instead; see `replay` below. */
  readonly dealer: number;
  readonly actions: readonly RecordedAction[];
  readonly seats: readonly RecordSeat[];
  readonly result: RecordResult;
  /** Whether the game was played to its end. A game is written as it goes
   *  (records.md rule 6), so one stopped or abandoned stays incomplete, with
   *  every hand that was finished. */
  readonly complete: boolean;
  /** YYYY-MM-DD in `zone`, and only that: rule 5 rules out exact times. Fixed at the first write, not bumped by a
   *  retry. */
  readonly date: string;
  /** The time zone the date is in: the same for every player, so it says nothing of them. Absent on older records: UTC. */
  readonly zone?: string;
  readonly appVersion: string;
  /**
   * Which site it was played on: the pre-release site, the released one, or a local build (the owner, 2026-10-24:
   * the owner's own games are told apart by it, since only the owner plays on pre-release). Absent before then.
   */
  readonly channel?: Channel;
  /** Sticky once true: flows.md's Cyborg Grinder. A game played with
   *  a practice aid at any point is assisted for good, whatever a retry says. */
  readonly assisted: boolean;
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

/**
 * Two kinds of item, in whichever backing store: the record itself, and one
 * index item per human player it is currently linked to (`docs/records.md`
 * rule 1 — the hash, never the id). No GSI, so the always-free tier's
 * capacity is not spent on one; see `recordsDynamo.ts` for the key layout.
 *
 * `put` and `remove` take the link changes together with the record write so
 * a DynamoDB store can batch them into one round trip; a memory store just
 * does both.
 */
export interface RecordStore {
  get(id: string): Promise<StoredRecord | null>;
  /** Replaces the record wholesale — the caller has already checked it is
   *  the same game as anything stored — and links/unlinks the given hashes
   *  (a retry, or an unlink, can change a seat's link). */
  put(record: StoredRecord, addLinks: readonly string[], dropLinks: readonly string[]): Promise<void>;
  /** Every record id currently linked to this player's hash. */
  listLinked(hash: string): Promise<string[]>;
  /** Removes the record and every one of the given index items. Called with
   *  *all* of a record's hashes, not just the one being deleted under, so a
   *  deletion never leaves another player's index pointing at nothing. */
  remove(id: string, hashes: readonly string[]): Promise<void>;
}

export class RecordError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** A rooms store lives in a Map for the same reason: no AWS account needed
 *  for tests or `npm run rooms`. */
export function memoryRecordsStore(): RecordStore & { records: Map<string, StoredRecord> } {
  const records = new Map<string, StoredRecord>();
  const links = new Map<string, Set<string>>();

  return {
    records,

    async get(id) {
      const r = records.get(id);
      return r ? structuredClone(r) : null;
    },

    async put(record, addLinks, dropLinks) {
      records.set(record.id, structuredClone(record));
      for (const hash of addLinks) {
        let set = links.get(hash);
        if (!set) {
          set = new Set();
          links.set(hash, set);
        }
        set.add(record.id);
      }
      for (const hash of dropLinks) links.get(hash)?.delete(record.id);
    },

    async listLinked(hash) {
      return [...(links.get(hash) ?? [])];
    },

    async remove(id, hashes) {
      records.delete(id);
      for (const hash of hashes) links.get(hash)?.delete(id);
    },
  };
}

// ---------------------------------------------------------------------------
// Input checking. Everything here arrives from a browser.
// ---------------------------------------------------------------------------

const RECORD_ID = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_PLAYER_ID_LENGTH = 128;
const MAX_VERSION_LENGTH = 40;

function cleanActions(value: unknown, seats: number): RecordedAction[] {
  if (!Array.isArray(value)) throw new RecordError(400, 'no actions');
  if (value.length > MAX_ACTIONS) throw new RecordError(400, 'too many actions');
  return value.map((raw, i) => {
    const a = (raw ?? {}) as { seat?: unknown; action?: unknown; by?: unknown };
    if (typeof a.seat !== 'number' || !Number.isInteger(a.seat) || a.seat < 0 || a.seat >= seats) {
      throw new RecordError(400, `bad seat on action ${i}`);
    }
    if (a.action === undefined || a.action === null) throw new RecordError(400, `no action at ${i}`);
    if (a.by === undefined) return { seat: a.seat, action: a.action };
    if (typeof a.by !== 'string' || !(DIFFICULTIES as readonly string[]).includes(a.by)) throw new RecordError(400, `bad algorithm on action ${i}`);
    return { seat: a.seat, action: a.action, by: a.by as Difficulty };
  });
}

/** Hashes the raw id the moment it arrives — nothing downstream ever sees it
 *  again (records.md rule 1). */
function cleanSeats(value: unknown, seats: number, ids: Ids): RecordSeat[] {
  if (!Array.isArray(value) || value.length !== seats) throw new RecordError(400, 'wrong number of seats');
  return value.map((raw, i) => {
    const s = (raw ?? {}) as { kind?: unknown; difficulty?: unknown; playerId?: unknown };
    if (s.kind === 'ai') {
      if (typeof s.difficulty !== 'string' || !(DIFFICULTIES as readonly string[]).includes(s.difficulty)) {
        throw new RecordError(400, `bad difficulty on seat ${i}`);
      }
      return { kind: 'ai', difficulty: s.difficulty as Difficulty };
    }
    if (s.kind === 'human') {
      const raw = s.playerId;
      if (raw !== null && raw !== undefined && (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_PLAYER_ID_LENGTH)) {
        throw new RecordError(400, `bad player id on seat ${i}`);
      }
      const playerHash = typeof raw === 'string' && raw.length > 0 ? ids.hash(raw) : null;
      return { kind: 'human', playerHash };
    }
    throw new RecordError(400, `bad seat kind on seat ${i}`);
  });
}

function cleanVersion(value: unknown): string {
  const v = typeof value === 'string' ? value.trim().slice(0, MAX_VERSION_LENGTH) : '';
  return /^[A-Za-z0-9_.-]+$/.test(v) ? v : 'unknown';
}

/** The site a game was played on, as a browser says it. */
export type Channel = 'pre' | 'prod' | 'dev';
export function cleanChannel(value: unknown): Channel | undefined {
  return value === 'pre' || value === 'prod' || value === 'dev' ? value : undefined;
}

/** The zone every record is dated in, whoever plays and wherever, so an evening's games are that evening's. */
export const RECORD_ZONE = 'America/New_York';
export function recordDate(now: number): string {
  const part = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: RECORD_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((p) => [p.type, p.value]));
  return `${part.year}-${part.month}-${part.day}`;
}

/** JSON with object keys sorted, so two values equal by content compare equal
 *  regardless of what order a store's round trip left their keys in. Same
 *  technique as `sync.ts`'s `canonical`, kept local rather than imported: the
 *  two belong to different halves of the system (a browser's poll loop, a
 *  server's write validation) and should not have to move together. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/**
 * The moves alone, without which algorithm chose each. A browser can send a hand before its own log has said who
 * chose the last card, and name it from then on: that is the same game. Comparing `by` too refused every later hand
 * of most solo games until 2026-12-29.
 */
const moves = (actions: readonly RecordedAction[]) => actions.map(({ seat, action }) => ({ seat, action }));

function distinctHashes(seats: readonly RecordSeat[]): string[] {
  const set = new Set<string>();
  for (const s of seats) if (s.kind === 'human' && s.playerHash !== null) set.add(s.playerHash);
  return [...set];
}

// ---------------------------------------------------------------------------
// Replay validation (rule 4). The only place the server knows any rules.
// ---------------------------------------------------------------------------

interface ReplayOutcome {
  readonly score: readonly number[];
  readonly winner: number | null;
  readonly complete: boolean;
}

/** What every engine's state says about its end: `winner` (a seat, or Euchre's team), or `winners` where ties share. */
interface EndState {
  readonly phase: string;
  readonly score: readonly number[];
  readonly winner?: number | null;
  readonly winners?: readonly number[];
}

/**
 * Replays a game's whole action log with the real engine and reports what it
 * found. Throws `RecordError(400, …)` for anything illegal — a card not in
 * hand, a bid out of turn, an action shaped wrong for its type — so a bad
 * write is refused rather than silently corrupting the dataset.
 */
function replay(game: GameKey, seed: number, dealer: number, actions: readonly unknown[]): ReplayOutcome {
  try {
    // The table's spec: its dealer is always the seat that dealt (German Whist's engine starts from who leads).
    // It reads the house rules a log opens with, too (src/engine/houseRules.ts); a game that has none refuses them.
    const spec = SPECS[game];
    if (!knowsRules(spec.house, actions[0])) throw new Error('rules not known here');
    const state = spec.replay({ seed, dealer, actions }) as EndState;
    // A tie at the top is a shared win: the record names the first of the tied. A draw (Ocean's Eleven) has none.
    const winner = state.winner !== undefined ? state.winner : (state.winners?.[0] ?? null);
    return { score: state.score, winner, complete: state.phase === 'over' };
  } catch (err) {
    throw new RecordError(400, `illegal action: ${err instanceof Error ? err.message : 'replay failed'}`);
  }
}

// ---------------------------------------------------------------------------
// The two things you can do
// ---------------------------------------------------------------------------

export interface WriteResult {
  id: string;
  /** How many actions are now stored — the next write's log must start here. */
  index: number;
  complete: boolean;
}

export interface StoreRecordInput {
  id: string;
  game: GameKey;
  seed: number;
  dealer: number;
  actions: readonly RecordedAction[];
  seats: readonly RecordSeat[];
  assisted: boolean;
  appVersion: string;
  channel?: Channel;
}

/**
 * Store a game, as far as it has been played (records.md rule 6: written as
 * it goes, after each finished hand, and once more at the end), already
 * cleaned — this is the one place both a browser's write (`writeRecord`,
 * below) and a room recording itself (`recordRoomGame` in `rooms.ts`) end
 * up. The id is the writer's, one per game. A later write under that id may
 * only carry the same game further: the stored moves must be the first moves
 * of the new ones, and a finished game never changes again. Writing exactly
 * what is stored is a harmless retry; anything else under a stored id is
 * refused.
 */
export async function storeRecord(store: RecordStore, now: number, input: StoreRecordInput): Promise<WriteResult> {
  const { id, game, seed, dealer, actions, seats, assisted, appVersion, channel } = input;

  const existing = await store.get(id);
  if (existing) {
    if (existing.game !== game || existing.seed !== seed || existing.dealer !== dealer) {
      throw new RecordError(400, 'does not match the stored record');
    }
    if (actions.length < existing.actions.length || canonical(moves(existing.actions)) !== canonical(moves(actions.slice(0, existing.actions.length)))) {
      throw new RecordError(400, 'does not match the stored record');
    }
    if (existing.complete && actions.length !== existing.actions.length) throw new RecordError(400, 'that game is already over');
  }

  const outcome = replay(
    game,
    seed,
    dealer,
    actions.map((a) => a.action),
  );
  if (actions.length === 0) throw new RecordError(400, 'nothing has been played');

  const record: StoredRecord = {
    id,
    game,
    seed,
    dealer,
    // An algorithm once named stays named.
    actions: actions.map((a, i) => (a.by === undefined && existing?.actions[i]?.by !== undefined ? { ...a, by: existing.actions[i]!.by } : a)),
    seats,
    result: { score: outcome.score, winner: outcome.winner },
    complete: outcome.complete,
    date: existing?.date ?? recordDate(now),
    // An older record's date stays the UTC one it was.
    ...(existing ? (existing.zone ? { zone: existing.zone } : {}) : { zone: RECORD_ZONE }),
    appVersion,
    // Fixed at the first write that says, like the date.
    ...((existing?.channel ?? channel) ? { channel: existing?.channel ?? channel } : {}),
    assisted: (existing?.assisted ?? false) || assisted,
  };

  const oldHashes = existing ? distinctHashes(existing.seats) : [];
  const newHashes = distinctHashes(seats);
  const addLinks = newHashes.filter((h) => !oldHashes.includes(h));
  const dropLinks = oldHashes.filter((h) => !newHashes.includes(h));

  await store.put(record, addLinks, dropLinks);
  return { id: record.id, index: actions.length, complete: record.complete };
}

/** A browser's write: clean everything arriving over the wire, then store it. */
export async function writeRecord(store: RecordStore, ids: Ids, now: number, body: unknown): Promise<WriteResult> {
  const b = (body ?? {}) as {
    id?: unknown;
    game?: unknown;
    seed?: unknown;
    dealer?: unknown;
    actions?: unknown;
    seats?: unknown;
    assisted?: unknown;
    appVersion?: unknown;
    channel?: unknown;
  };

  if (typeof b.id !== 'string' || !RECORD_ID.test(b.id)) throw new RecordError(400, 'bad record id');
  if (!isGameKey(b.game)) throw new RecordError(400, 'unknown game');
  // How many sat is one of the rules a log may open with.
  const seatCount = specOfLog(b.game, Array.isArray(b.actions) ? [(b.actions[0] as { action?: unknown } | undefined)?.action] : []).seats;

  if (typeof b.seed !== 'number' || !Number.isInteger(b.seed) || b.seed < 0) throw new RecordError(400, 'bad seed');
  if (typeof b.dealer !== 'number' || !Number.isInteger(b.dealer) || b.dealer < 0 || b.dealer >= seatCount) {
    throw new RecordError(400, 'bad dealer');
  }

  const actions = cleanActions(b.actions, seatCount);
  const seats = cleanSeats(b.seats, seatCount, ids);
  const assisted = b.assisted === true;
  const appVersion = cleanVersion(b.appVersion);

  return storeRecord(store, now, { id: b.id, game: b.game, seed: b.seed, dealer: b.dealer, actions, seats, assisted, appVersion, channel: cleanChannel(b.channel) });
}

/**
 * Deletion (records.md rule 3): given the secret id, hash it, find every
 * record linked to that hash, and remove each one — record item and every
 * index item it has, including under a different player's hash in a room
 * game, so no index is ever left pointing at a record that is gone.
 */
export async function deleteRecords(store: RecordStore, ids: Ids, body: unknown): Promise<{ deleted: number }> {
  const hash = ids.hash(playerIdOf(body));
  const linked = await store.listLinked(hash);
  for (const id of linked) {
    const record = await store.get(id);
    const hashes = record ? distinctHashes(record.seats) : [hash];
    await store.remove(id, hashes);
  }
  return { deleted: linked.length };
}

/**
 * Unlinking (records.md rule 3), for a player leaving Keep stats: every game
 * linked to their hash keeps its moves but loses the link, and becomes as
 * anonymous as a Default player's.
 */
export async function unlinkRecords(store: RecordStore, ids: Ids, body: unknown): Promise<{ unlinked: number }> {
  const hash = ids.hash(playerIdOf(body));
  const linked = await store.listLinked(hash);
  for (const id of linked) {
    const record = await store.get(id);
    if (!record) {
      await store.remove(id, [hash]);
      continue;
    }
    const seats = record.seats.map((s): RecordSeat => (s.kind === 'human' && s.playerHash === hash ? { kind: 'human', playerHash: null } : s));
    await store.put({ ...record, seats }, [], [hash]);
  }
  return { unlinked: linked.length };
}

function playerIdOf(body: unknown): string {
  const b = (body ?? {}) as { playerId?: unknown };
  if (typeof b.playerId !== 'string' || b.playerId.length === 0 || b.playerId.length > MAX_PLAYER_ID_LENGTH) {
    throw new RecordError(400, 'no player id given');
  }
  return b.playerId;
}

// ---------------------------------------------------------------------------
// Reading your own games back (records.md: Your stats; the lab, phase 2)
// ---------------------------------------------------------------------------

/** A seat as its own player reads it back: theirs, someone else, or an AI. Never another player's hash. */
export type MineSeat = { kind: 'human'; you: boolean } | { kind: 'ai'; difficulty: Difficulty };

/** A game in your list: enough to choose it by, without its moves. */
export interface MineSummary {
  readonly id: string;
  readonly game: GameKey;
  readonly date: string;
  readonly complete: boolean;
  readonly result: RecordResult;
  readonly seats: readonly MineSeat[];
  readonly moves: number;
}

/** One of your games, whole: everything to replay it, seats as `MineSeat`. */
export interface MineRecord extends Omit<StoredRecord, 'seats'> {
  readonly seats: readonly MineSeat[];
}

/** How long an unfinished game with other people in it stays out of the lab: longer than any room lives (six hours idle). */
const LIVE_DAYS = 2;

/**
 * Whether a game could still be being played by other people. A record
 * carries its seed, and the seed deals every hand to come, so a room game
 * read back mid-game would show the other players' hands (the lab's
 * decision 1, 2026-10-05). Records keep a date, never a time (rule 5), so an
 * unfinished game with more than one person at it is held back until two
 * days after its first write. Alone with the AIs, the seed is yours anyway.
 */
function maybeLive(record: StoredRecord, now: number): boolean {
  if (record.complete) return false;
  const people = record.seats.filter((s) => s.kind === 'human').length;
  if (people < 2) return false;
  return record.date > recordDate(now - LIVE_DAYS * 24 * 3600 * 1000);
}

function mineSeats(record: StoredRecord, hash: string): MineSeat[] {
  return record.seats.map((s): MineSeat => (s.kind === 'ai' ? s : { kind: 'human', you: s.playerHash === hash }));
}

/** Your games, newest first: every record linked to your hash that is not maybe still being played. */
export async function listMine(store: RecordStore, ids: Ids, now: number, body: unknown): Promise<{ games: MineSummary[] }> {
  const hash = ids.hash(playerIdOf(body));
  const games: MineSummary[] = [];
  for (const id of await store.listLinked(hash)) {
    const r = await store.get(id);
    if (!r || maybeLive(r, now)) continue;
    games.push({ id: r.id, game: r.game, date: r.date, complete: r.complete, result: r.result, seats: mineSeats(r, hash), moves: r.actions.length });
  }
  // Newest first; a day's games have no time to order them by (rule 5), so they keep a stable order.
  games.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id < b.id ? -1 : 1));
  return { games };
}

/** One of your games, whole, to replay in the lab. Only a game linked to your hash, and not one that may still be being played. */
export async function getMine(store: RecordStore, ids: Ids, now: number, body: unknown): Promise<{ game: MineRecord }> {
  const hash = ids.hash(playerIdOf(body));
  const id = (body as { id?: unknown } | null)?.id;
  if (typeof id !== 'string' || !RECORD_ID.test(id)) throw new RecordError(400, 'bad record id');
  const r = await store.get(id);
  // Not yours and not there answer alike, so the route says nothing about other people's games.
  if (!r || !r.seats.some((s) => s.kind === 'human' && s.playerHash === hash)) throw new RecordError(404, 'no such game of yours');
  if (maybeLive(r, now)) throw new RecordError(404, 'no such game of yours');
  return { game: { ...r, seats: mineSeats(r, hash) } };
}
