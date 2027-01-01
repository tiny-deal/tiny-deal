// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The rooms API inside this page: the real `handle()` over the in-memory store, reached through a `fetch` that never
 * leaves the tab. The table is therefore this build's own, rules and all, and nothing about it is recorded or sent.
 * Everything a network does to a person can be done to `you` here: slow it down, or cut it.
 */
import { handle } from '../../rooms/api';
import { browserIds } from '../../rooms/browserIds';
import { memoryStore, type Kept } from '../../rooms/memory';
import type { StoredRoom } from '../../rooms/rooms';
import { LOST_AFTER_MS } from '../../rooms/protocol';
import { pretendCode } from './code';

/** The table's code. A fixed one: there is only ever one such table in a page, and nobody else can reach it. */
export const FRIEND_ROOM = 'FRIEND';

export interface Line {
  /** Cut: every request fails, as it does with no signal. */
  down: boolean;
  /** How long each request takes, ms. */
  lag: number;
}

export interface PretendServer {
  /** A `fetch` for one person at the table, over their own line. */
  fetchOver(line: Line, before?: () => Promise<unknown>): typeof fetch;
  /** Somebody was last heard from `ms` ago, whatever the truth of it: a seat lost without the wait, or kept through one. */
  heard(room: string, person: number, ms: number): void;
  /** Everybody but `person` has been gone long enough to be lost. */
  leave(room: string, person: number): void;
  has(room: string): boolean;
}

/**
 * Tables that outlive the page, in the tab: going Home and back is a new page each time, and a table people share is still
 * there. The newest few, so a demo left on all night doesn't fill the tab.
 */
const TABLES_KEY = 'whimsy-whist:pretend-tables';
const TABLES_KEPT = 3;
function keptTables(): Kept | undefined {
  try {
    return (JSON.parse(sessionStorage.getItem(TABLES_KEY) ?? 'null') as Kept | null) ?? undefined;
  } catch {
    return undefined;
  }
}
function keepTables(all: Kept): void {
  const rooms = all.rooms.slice(-TABLES_KEPT);
  const logs = all.logs.filter(([key]) => rooms.some(([id]) => key.startsWith(`${id}#`)));
  try {
    sessionStorage.setItem(TABLES_KEY, JSON.stringify({ rooms, logs }));
  } catch {
    // Full, or none: the tables last as long as the page.
  }
}

/** `lasting`: each table has a code of its own, and is kept in the tab. */
export function pretendServer(now: () => number = Date.now, lasting = false): PretendServer {
  const store = memoryStore(lasting ? keptTables() : undefined);
  const ids = { ...browserIds, roomId: () => (lasting ? pretendCode() : FRIEND_ROOM) };
  const keep = () => {
    if (lasting) keepTables(store.keep());
  };
  const people = (room: string) => (store.rooms.get(room) as StoredRoom | undefined)?.people ?? [];
  return {
    leave(room, person) {
      for (const p of people(room)) if (p.id !== person) p.seenAt = now() - LOST_AFTER_MS - 1;
      keep();
    },
    has: (room) => store.rooms.has(room),
    heard(room, person, ms) {
      const p = people(room).find((x) => x.id === person);
      if (p) p.seenAt = now() - ms;
      keep();
    },
    fetchOver:
      (line, before) =>
      async (input, init) => {
        if (line.lag > 0) await new Promise((r) => setTimeout(r, line.lag));
        if (line.down) throw new TypeError('Failed to fetch');
        await before?.();
        const url = new URL(String(input), 'http://friend.invalid');
        const { status, body } = await handle(store, ids, now(), {
          method: init?.method ?? 'GET',
          path: url.pathname.replace(/^\/+/, ''),
          query: Object.fromEntries(url.searchParams),
          body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
        });
        keep();
        return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      },
  };
}
