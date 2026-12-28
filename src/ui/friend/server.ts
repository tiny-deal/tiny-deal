// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The rooms API inside this page: the real `handle()` over the in-memory store, reached through a `fetch` that never
 * leaves the tab. The table is therefore this build's own, rules and all, and nothing about it is recorded or sent.
 * Everything a network does to a person can be done to `you` here: slow it down, or cut it.
 */
import { handle } from '../../rooms/api';
import { browserIds } from '../../rooms/browserIds';
import { memoryStore } from '../../rooms/memory';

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
}

export function pretendServer(now: () => number = Date.now): PretendServer {
  const store = memoryStore();
  const ids = { ...browserIds, roomId: () => FRIEND_ROOM };
  return {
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
        return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
      },
  };
}
