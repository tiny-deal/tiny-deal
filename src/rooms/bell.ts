// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The bell: how a table's phones know to look the moment something happens (docs/decisions/0025).
 *
 * It says one thing, "go and look", and who rang. What happened is never in it: the room is the truth, and a phone that
 * hears the bell asks the room as it always has (`useRoom`). So a ring may be lost, doubled or late and nothing is wrong
 * at the table, only slower; and with no bell at all, as on a copy of the game that never set one up, phones look on
 * their own clock, as they did before there was one.
 *
 * It is AWS AppSync Events: the server rings with one HTTP request, and every phone holds one WebSocket. This file is
 * both ends of it, so the two can't drift apart. `devBell.ts` stands in for AWS on your laptop.
 */
import type { BellAddress } from './protocol';

/** The server's end. `ring` never throws and never takes long: a broken bell must not fail somebody's move. */
export interface Bell {
  address: BellAddress;
  ring(room: string, by: number): Promise<void>;
}

const channel = (room: string) => `/rooms/${room}`;

/** How long a move may wait for its ring to go. */
const RING_WITHIN_MS = 800;

export function appsyncBell({ http, realtime, key }: { http: string; realtime: string; key: string }, fetchFn: typeof fetch = fetch): Bell {
  return {
    address: { url: `wss://${realtime}/event/realtime`, host: http, key },
    async ring(room, by) {
      try {
        const res = await fetchFn(`https://${http}/event`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': key },
          body: JSON.stringify({ channel: channel(room), events: [JSON.stringify({ by })] }),
          signal: AbortSignal.timeout(RING_WITHIN_MS),
        });
        if (!res.ok) console.error('the bell did not ring', res.status);
      } catch (err) {
        console.error('the bell did not ring', err);
      }
    },
  };
}

export interface Ear {
  /** Stop listening, for good. */
  close(): void;
}

export interface Hearing {
  /** Somebody at the table did something: `by` is who, or null if the ring didn't say. */
  ring(by: number | null): void;
  /** Listening, from now. Anything since the last look may have been missed. */
  up(): void;
  /** Not listening any more. It tries again by itself. */
  down(): void;
}

const AGAIN_MS = 1000;
const AGAIN_AT_MOST_MS = 60_000;

/** Listen for one room's bell, connecting again (ever more slowly) whenever the line drops. */
export function listen(bell: BellAddress, room: string, on: Hearing, open: (url: string, protocols: string[]) => WebSocket = (u, p) => new WebSocket(u, p)): Ear {
  const auth = { host: bell.host, 'x-api-key': bell.key };
  let socket: WebSocket | null = null;
  let again: ReturnType<typeof setTimeout> | undefined;
  let silence: ReturnType<typeof setTimeout> | undefined;
  let tries = 0;
  let closed = false;

  function connect() {
    let up = false;
    let over = false;
    let quietFor = 30_000;
    let ws: WebSocket;
    const drop = () => {
      if (over) return;
      over = true;
      clearTimeout(silence);
      if (closed) return;
      if (up) on.down();
      again = setTimeout(connect, Math.min(AGAIN_AT_MOST_MS, AGAIN_MS * 2 ** tries++));
      ws?.close();
    };
    // The line says it is alive every minute or so; one that has gone quiet for longer than it promised is dead.
    const alive = () => {
      clearTimeout(silence);
      silence = setTimeout(drop, quietFor);
    };
    try {
      ws = open(bell.url, ['aws-appsync-event-ws', `header-${base64url(JSON.stringify(auth))}`]);
    } catch {
      drop();
      return;
    }
    socket = ws;
    alive();
    ws.onopen = () => ws.send(JSON.stringify({ type: 'connection_init' }));
    ws.onclose = drop;
    ws.onerror = drop;
    ws.onmessage = (e) => {
      if (over || closed) return;
      const m = parse(e.data);
      if (m.type === 'connection_ack') {
        if (typeof m.connectionTimeoutMs === 'number') quietFor = m.connectionTimeoutMs;
        ws.send(JSON.stringify({ type: 'subscribe', id: 'table', channel: channel(room), authorization: auth }));
      } else if (m.type === 'subscribe_success') {
        up = true;
        tries = 0;
        on.up();
      } else if (m.type === 'data') {
        const { by } = parse(m.event);
        on.ring(typeof by === 'number' ? by : null);
      } else if (typeof m.type === 'string' && m.type.endsWith('error')) {
        drop();
        return;
      }
      alive();
    };
  }
  connect();

  return {
    close() {
      closed = true;
      clearTimeout(again);
      clearTimeout(silence);
      socket?.close();
    },
  };
}

function parse(text: unknown): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(String(text));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const base64url = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
