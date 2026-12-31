// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What is being played, as it happens (docs/lab-dashboard.md, TV; ADR 0020): the games of the last day, those
 * before them, and the tables open now, for `/tv` behind the pre-release site's lock.
 *
 * Records keep a date and never a time, so "just now" comes from somewhere else: DynamoDB's own list of what changed
 * in a table, which it forgets after a day. This reads that list and keeps nothing. What it answers is the usage
 * dashboard's row for a game, with when it was last heard from, to the minute; and the game itself, as far as
 * its last finished hand, to be played back.
 */
import { knowsRules } from '../engine/houseRules';
import { HOUSE, specOfLog } from '../engine/specs';
import { handsOf, namesOf, numbered, rulesOf, usageGame, type PulledRecord } from '../league/usage';
import { recordDate, type StoredRecord } from '../rooms/records';
import { roomRecordId, type Ids, type StoredRoom } from '../rooms/rooms';
import { roles, seatedIds, tableSeats, willRecord } from '../rooms/table';
import { liveProblems } from '../ui/lab/privacy';
import type { LiveFeed, LiveGame, LiveReplay, LiveTable } from '../ui/lab/liveFeed';

/** One write or deletion in a table: its keys, and when. */
export interface Change {
  pk: string;
  sk: string;
  at: number;
  gone: boolean;
}

export interface LiveSource {
  /** What has changed since this was last asked; the first time, over the last day. Saying a change twice is harmless. */
  changes(table: 'records' | 'rooms'): Promise<Change[]>;
  record(id: string): Promise<StoredRecord | null>;
  room(code: string): Promise<StoredRoom | null>;
  /** Every record there is, for numbering the players as the usage dashboard does: its id, date, site and seats. */
  everyone(): Promise<Pick<StoredRecord, 'id' | 'date' | 'channel' | 'seats'>[]>;
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** A solo game writes after every hand, so one quiet for longer than a slow hand has been left. */
const PLAYING_MS = 15 * MINUTE;
/** A table is written to every ten seconds or so while anybody is at it (rooms.ts, `seenAt`). */
const TABLE_MS = 90_000;
/** How many games it holds: the last day's, and those before them, so there is something to play back on a slow day. */
const GAMES = 40;
/** A new player's number needs every record read again: at most this often. */
const COUNT_MS = MINUTE;

const minute = (t: number) => new Date(Math.floor(t / MINUTE) * MINUTE).toISOString();
const utcDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The same record as the usage dashboard reads it. */
const pulled = (r: Omit<StoredRecord, 'seats'> & Pick<PulledRecord, 'seats'>): PulledRecord => ({ ...r, result: { score: [...r.result.score], winner: r.result.winner }, actions: [...r.actions] });

/** Whether today's rules still play this game through: a few of the oldest were played by others. */
function playable(r: PulledRecord): boolean {
  try {
    const actions = r.actions.map((a) => a.action);
    if (!knowsRules(HOUSE[r.game as keyof typeof HOUSE], actions[0])) return false;
    const end = specOfLog(r.game as keyof typeof HOUSE, actions).replay({ seed: r.seed, dealer: r.dealer, actions: actions as never }) as { score?: unknown };
    return JSON.stringify(end.score) === JSON.stringify(r.result.score);
  } catch {
    return false;
  }
}

export interface Live {
  now(at: number): Promise<LiveFeed>;
  /** One of the feed's games, as far as it has gone, by its key; null for one not there. */
  replay(key: string, at: number): Promise<LiveReplay | null>;
}

/**
 * The feed, asked again and again. `mine`: which of the owner's own browsers a Keep-stats hash is, or -1. `othersSince`:
 * the first day whose games by anybody else may be shown, and tables with them; null for none (ADR 0020). `nameOf`: the name
 * the owner has given a player.
 */
export function liveFeed(source: LiveSource, ids: Pick<Ids, 'hash'>, mine: (hash: string) => number, othersSince: string | null, nameOf: (hash: string) => string | undefined = () => undefined): Live {
  /** Every person in it is the owner, by a browser that says so; or it is from a day when anybody's may be shown. */
  const mayShow = (r: Pick<StoredRecord, 'date' | 'seats'>) =>
    (othersSince !== null && r.date >= othersSince) || r.seats.every((s) => s.kind === 'ai' || (!!s.playerHash && mine(s.playerHash) >= 0));
  const heard = new Map<string, { first: number; last: number }>();
  const kept = new Map<string, { asOf: number; record: StoredRecord; row: PulledRecord; playable: boolean }>();
  /** A game's key says nothing about its record: an id would let its holder write to it. */
  const keyOf = (id: string) => ids.hash(`live:${id}`).replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  let latest: LiveFeed | null = null;
  const rooms = new Map<string, number>();
  /**
   * Whether nobody at a table's game chose Private, by its record's id, for as long as this function has seen the table.
   * The record can't say (a Private seat is an anonymous one), and the table is gone in six hours, so not knowing is no.
   */
  const cleared = new Map<string, boolean>();
  const nobodyPrivate = (id: string, row: PulledRecord) =>
    !id.startsWith('room-') || cleared.get(id) === true || row.seats.every((s) => s.kind === 'ai' || s.player !== undefined);
  let numbers = new Map<string, number>();
  let counted = -Infinity;
  let filled = false;

  /** A record with each Keep-stats seat's player named: `me`, or the hash, which goes no further than the numbering. */
  const named = <R extends Pick<StoredRecord, 'seats'>>(r: R): Omit<R, 'seats'> & Pick<PulledRecord, 'seats'> => ({
    ...r,
    seats: r.seats.map((s): PulledRecord['seats'][number] => (s.kind === 'ai' ? s : { kind: 'human', ...(s.playerHash ? mine(s.playerHash) >= 0 ? { player: 'me', own: { code: mine(s.playerHash), player: s.playerHash } } : { player: s.playerHash } : {}) })),
  });

  const keep = (id: string, asOf: number, record: StoredRecord) => {
    const row = pulled(named(record));
    kept.set(id, { asOf, record, row, playable: playable(row) });
  };

  const now = async (now: number): Promise<LiveFeed> => {
    // Each table's changes are taken in as they come: one that can't be read must not lose the other's.
    await Promise.all([
      source.changes('records').then((changes) => {
        for (const c of changes) {
          // The table also holds visit totals, feedback and links (recordsDynamo.ts); only whole records are games.
          if (!c.pk.startsWith('rec#')) continue;
          const id = c.pk.slice(4);
          const was = heard.get(id);
          if (c.gone) {
            heard.delete(id);
            kept.delete(id);
            latest = null;
          } else heard.set(id, { first: Math.min(c.at, was?.first ?? c.at), last: Math.max(c.at, was?.last ?? c.at) });
        }
      }),
      source.changes('rooms').then((changes) => {
        for (const c of changes) if (!c.gone) rooms.set(c.pk.slice(5), Math.max(c.at, rooms.get(c.pk.slice(5)) ?? 0));
      }),
    ]);
    // Its time is forgotten after a day; the game stays, by its date, for as long as it is one of the latest.
    for (const [id, t] of heard) if (now - t.last > DAY) heard.delete(id);

    await Promise.all(
      [...heard].map(async ([id, t]) => {
        if (kept.get(id)?.asOf === t.last) return;
        const record = await source.record(id);
        // Gone since, a local build's, or an old game only now unlinked from its player: not news. Or not to be shown.
        if (!record || !mayShow(record) || record.channel === 'dev' || record.date < utcDay(t.last - DAY)) {
          heard.delete(id);
          kept.delete(id);
        } else keep(id, t.last, record);
      }),
    );

    const stranger = () => [...kept.values()].some((k) => k.row.seats.some((s) => s.player && s.player !== 'me' && !numbers.has(s.player)));
    if (!filled || (now - counted > COUNT_MS && stranger())) {
      counted = now;
      const all = await source.everyone();
      numbers = numbered(all.map(named));
      if (!filled) {
        // The games before the last day, by date alone, the first time it is asked.
        const before = all
          .filter((r) => r.channel !== 'dev' && mayShow(r) && !kept.has(r.id))
          .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.id < b.id ? -1 : 1))
          .slice(0, Math.max(0, GAMES - kept.size));
        for (const { id } of before) {
          const record = await source.record(id);
          if (record) keep(id, 0, record);
        }
        filled = true;
      }
    }

    // The tables somebody is at. One that would not be recorded is not shown either (docs/records.md, the vote).
    // Nor one with anybody at it who chose Private, now or afterwards, as the privacy page promises.
    const tables: { recordId: string | null; table: LiveTable }[] = [];
    await Promise.all(
      (othersSince !== null && recordDate(now) >= othersSince ? [...rooms.keys()] : []).map(async (code) => {
        const room = await source.room(code);
        if (!room || room.channel === 'dev') return;
        for (const g of room.games) {
          const id = roomRecordId(room, g.number, ids);
          const clear = g.seats.every((s) => s === null || room.people.some((p) => p.id === s && p.privacy !== 'private'));
          cleared.set(id, clear && cleared.get(id) !== false);
        }
        const game = room.phase === 'seating' ? null : (room.games[room.games.length - 1] ?? null);
        const role = roles(room);
        const at = game ? room.people.filter((p, i) => role[i] === 'seated' && now - p.seenAt < TABLE_MS).map((p) => p.id) : seatedIds(room).filter((id) => now - room.people.find((p) => p.id === id)!.seenAt < TABLE_MS);
        const players = game ? game.seats.filter((s): s is number => s !== null) : at;
        if (at.length === 0 || !willRecord(room.people, players)) return;
        const recordId = game ? roomRecordId(room, game.number, ids) : null;
        if (room.people.some((p) => p.privacy === 'private' && players.includes(p.id))) return;
        const key = game?.game ?? room.statusQuo;
        tables.push({ recordId, table: { game: key, phase: room.phase, people: at.length, seats: game ? game.seats.length : tableSeats(room, key) } });
      }),
    );

    // A quiet table has been looked at once more, and isn't again until it changes.
    for (const [code, t] of rooms) if (now - t > TABLE_MS) rooms.delete(code);

    const open = new Set(tables.map((t) => t.recordId));
    const order = [...kept].sort(([a, x], [b, y]) => (heard.get(b)?.last ?? 0) - (heard.get(a)?.last ?? 0) || (x.record.date !== y.record.date ? (x.record.date < y.record.date ? 1 : -1) : a < b ? -1 : 1));
    for (const [id] of order.slice(GAMES)) if (!heard.has(id)) kept.delete(id);
    const games = order
      .filter(([id, k]) => kept.has(id) && nobodyPrivate(id, k.row))
      .map(([id, { row, playable }]): LiveGame => {
        const t = heard.get(id);
        const quiet = !t || now - t.last >= PLAYING_MS;
        // A table says whether anybody is at it; a game against the AIs, only how lately it was heard from.
        const on = id.startsWith('room-') ? open.has(id) : !row.complete && !quiet;
        return {
          ...usageGame(row, numbers, handsOf, rulesOf),
          key: keyOf(id),
          first: t ? minute(t.first) : null,
          last: t ? minute(t.last) : null,
          now: on,
          moves: row.actions.length,
          // A record goes only as far as its last finished hand, so a game going on shows nobody a hand still being played.
          ready: playable,
        };
      });
    const feed: LiveFeed = { at: new Date(now).toISOString(), names: namesOf(numbers, nameOf), games, tables: tables.filter((t) => !t.recordId || !kept.has(t.recordId)).map((t) => t.table) };
    const problems = liveProblems(feed);
    if (problems.length) throw new Error(`live feed refused: ${problems.slice(0, 5).join('; ')}`);
    latest = feed;
    return feed;
  };

  return {
    now,
    async replay(key, at) {
      const id = (id: string) => keyOf(id) === key;
      const listed = async () => (await now(at)).games.find((g) => g.key === key);
      const g = latest?.games.find((g) => g.key === key && g.ready) ?? (await listed());
      const found = g?.ready ? [...kept].find(([k]) => id(k)) : undefined;
      if (!found) return null;
      const { row } = found[1];
      return { game: usageGame(row, numbers, handsOf, rulesOf).game, seed: row.seed, dealer: row.dealer, actions: row.actions.map((a) => a.action) };
    },
  };
}
