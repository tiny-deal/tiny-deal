// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Routing: one HTTP request in, one JSON reply out.
 *
 * This is the piece the Lambda and the local dev server share, so what runs on
 * your laptop is the same code that runs in AWS — only the store and the
 * plumbing around it differ.
 */
import type { Bell } from './bell';
import { FeedbackError, submitFeedback, type FeedbackStore } from './feedback';
import { deleteRecords, getMine, listMine, RecordError, unlinkRecords, writeRecord, type RecordStore } from './records';
import { countVisit, VisitError, type VisitStore } from './visits';
import { RoomError, appendAction, createRoom, joinRoom, moveRoom, pollRoom, type Ids, type RoomStore } from './rooms';

export interface ApiRequest {
  method: string;
  /** Path with no leading slash and no query string, e.g. `rooms/7QK2M3`. */
  path: string;
  query: Record<string, string | undefined>;
  body: unknown;
}

export interface ApiResponse {
  status: number;
  body: unknown;
}

const ROOM_ID = /^[0-9A-Z]{4,12}$/;

/**
 * `records` is `null` where `RECORDS_TABLE` is unset — records are a
 * follow-on feature (`docs/records.md`), meant to switch on without a second
 * deploy, so its two routes must be able to answer without one until then.
 * It defaults to `null` and comes last, after the rooms arguments this
 * predates, so every existing call site — the dev server, the Lambda, every
 * rooms test — keeps compiling unchanged.
 */
export async function handle(store: RoomStore, ids: Ids, now: number, req: ApiRequest, records: RecordStore | null = null, feedback: FeedbackStore | null = null, visits: VisitStore | null = null, bell: Bell | null = null): Promise<ApiResponse> {
  try {
    return { status: 200, body: await route(store, ids, now, req, records, feedback, visits, bell) };
  } catch (err) {
    if (err instanceof RoomError || err instanceof RecordError || err instanceof FeedbackError || err instanceof VisitError) return { status: err.status, body: { error: err.message } };
    // Anything else is our bug. Say so without leaking a stack to the browser.
    console.error('rooms handler failed', err);
    return { status: 500, body: { error: 'something went wrong in the room' } };
  }
}

async function route(store: RoomStore, ids: Ids, now: number, req: ApiRequest, records: RecordStore | null, feedback: FeedbackStore | null, visits: VisitStore | null, bell: Bell | null): Promise<unknown> {
  const parts = req.path.split('/').filter(Boolean);

  // POST /feedback: a note from the gear sheet (feedback.ts). Anonymous, and answered only with "kept".
  if (parts[0] === 'feedback' && parts.length === 1) {
    if (req.method !== 'POST') throw new FeedbackError(405, 'POST a note');
    if (!feedback) throw new FeedbackError(503, 'feedback is not switched on');
    return submitFeedback(feedback, ids, now, req.body);
  }

  // POST /visits: add one to today's totals (visits.ts). Nothing about who is kept, and nothing is answered.
  if (parts[0] === 'visits' && parts.length === 1) {
    if (req.method !== 'POST') throw new VisitError(405, 'POST a visit');
    if (!visits) throw new VisitError(503, 'visits are not counted here');
    return countVisit(visits, now, req.body);
  }

  // POST /records, POST /records/delete, POST /records/unlink, and reading
  // your own back, POST /records/mine and POST /records/mine/game (each proves
  // the Keep-stats id in its body, so they are POSTs too) — kept apart from the
  // rooms routes below: a record has nothing to do with any one room and outlives it.
  if (parts[0] === 'records') {
    if (req.method !== 'POST') throw new RecordError(405, 'POST to write or delete a record');
    if (!records) throw new RecordError(503, 'records are not switched on');
    if (parts.length === 1) return writeRecord(records, ids, now, req.body);
    if (parts.length === 2 && parts[1] === 'delete') return deleteRecords(records, ids, req.body);
    if (parts.length === 2 && parts[1] === 'unlink') return unlinkRecords(records, ids, req.body);
    if (parts.length === 2 && parts[1] === 'mine') return listMine(records, ids, now, req.body);
    if (parts.length === 3 && parts[1] === 'mine' && parts[2] === 'game') return getMine(records, ids, now, req.body);
    throw new RecordError(404, 'no such endpoint');
  }

  if (parts[0] !== 'rooms') throw new RoomError(404, 'no such endpoint');

  // POST /rooms — open one, with you at it.
  if (parts.length === 1) {
    if (req.method !== 'POST') throw new RoomError(405, 'POST to open a room');
    return withBell(await createRoom(store, ids, now, req.body), bell);
  }

  const id = parts[1]!;
  if (!ROOM_ID.test(id)) throw new RoomError(404, 'no such room');

  // GET /rooms/{id}?game=&since=&token= — the table, plus whatever is new in that game.
  if (parts.length === 2) {
    if (req.method !== 'GET') throw new RoomError(405, 'GET to read a room');
    const num = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number(v));
    return pollRoom(store, ids, now, id, { game: num(req.query.game), since: num(req.query.since), token: req.query.token });
  }

  if (parts.length === 3 && req.method === 'POST') {
    switch (parts[2]) {
      case 'join': // arrive, or say you're back
        return withBell(await joinRoom(store, ids, now, id, req.body, bell), bell);
      case 'table': // name, vote, ready, shuffle, ghost, rejoin, deal, over, stop, privacy
        return moveRoom(store, ids, now, id, req.body, records, bell);
      case 'actions': // a move in the current game
        return appendAction(store, ids, now, id, req.body, bell);
    }
  }
  throw new RoomError(404, 'no such endpoint');
}

/** Somebody arriving is told where this table's bell is. */
const withBell = <T extends object>(result: T, bell: Bell | null) => (bell ? { ...result, bell: bell.address } : result);
