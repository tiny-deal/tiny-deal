// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The bell, from a move at one end to another phone hearing it: `bell.ts`'s two ends against the stand-in the dev server
 * uses, over a real WebSocket; and what the server rings for, and that a broken bell never costs anybody their move.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handle } from './api';
import { appsyncBell, listen, type Bell } from './bell';
import { devBell } from './devBell';
import { nodeIds } from './ids';
import { memoryStore } from './memory';
import { LOST_AFTER_MS, type JoinResult } from './protocol';

let server: Server | null = null;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = null;
});

describe('listening', () => {
  it('hears its own table’s bell and who rang it, not another’s, and connects again when the line drops', async () => {
    const s = (server = createServer());
    await new Promise<void>((r) => s.listen(0, r));
    const bell = devBell(s, (s.address() as AddressInfo).port);
    const lines: { destroy(): void }[] = [];
    s.on('upgrade', (_req, socket) => lines.push(socket));
    const heard: unknown[] = [];
    const ear = listen(bell.address, 'TABLE1', { ring: (by) => heard.push(by), up: () => heard.push('up'), down: () => heard.push('down') });
    await vi.waitFor(() => expect(heard).toEqual(['up']));
    await bell.ring('TABLE2', 7);
    await bell.ring('TABLE1', 3);
    await vi.waitFor(() => expect(heard).toEqual(['up', 3]));
    lines[0]!.destroy();
    await vi.waitFor(() => expect(heard).toEqual(['up', 3, 'down', 'up']), { timeout: 4000 });
    ear.close();
    await bell.ring('TABLE1', 4);
    await new Promise((r) => setTimeout(r, 50));
    expect(heard).toHaveLength(4);
  });
});

describe('ringing', () => {
  let now = 1_700_000_000_000;
  const rings: [string, number][] = [];
  const bell: Bell = { address: { url: 'wss://bell', host: 'bell', key: 'k' }, ring: async (room, by) => void rings.push([room, by]) };
  const caller = (b: Bell | null) => {
    const store = memoryStore();
    return async <T>(path: string, body: unknown) => {
      const { status, body: out } = await handle(store, nodeIds, now, { method: 'POST', path, query: {}, body }, null, null, null, b);
      expect(status).toBe(200);
      return out as T;
    };
  };

  it('rings for the others, and not for somebody alone', async () => {
    rings.length = 0;
    const post = caller(bell);
    const host = await post<JoinResult>('rooms', { game: 'hearts', name: 'Ann', dealer: 0, actions: [] });
    const code = host.room.room;
    expect(host.bell).toEqual(bell.address);
    await post(`rooms/${code}/actions`, { token: host.token, game: 0, index: 0, seat: 0, action: { type: 'a' } });
    expect(rings).toEqual([]);

    const guest = await post<JoinResult>(`rooms/${code}/join`, { name: 'Bo' });
    await post(`rooms/${code}/actions`, { token: host.token, game: 0, index: 1, seat: 0, action: { type: 'b' } });
    await post(`rooms/${code}/table`, { token: guest.token, type: 'name', name: 'Bob' });
    await post(`rooms/${code}/table`, { token: guest.token, type: 'privacy', privacy: 'private' });
    expect(rings).toEqual([[code, 1], [code, 0], [code, 1]]);

    now += LOST_AFTER_MS + 1;
    await post(`rooms/${code}/actions`, { token: host.token, game: 0, index: 2, seat: 0, action: { type: 'c' } });
    expect(rings).toHaveLength(3);
  });

  it('a bell that fails costs nobody their move, and no bell is said as none', async () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = appsyncBell({ http: 'h', realtime: 'r', key: 'k' }, () => Promise.reject(new Error('down')));
    const post = caller(broken);
    const { room } = await post<JoinResult>('rooms', { game: 'hearts', name: 'Ann' });
    await post(`rooms/${room.room}/join`, { name: 'Bo' });
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
    expect(await caller(null)<JoinResult>('rooms', { game: 'hearts', name: 'Ann' })).not.toHaveProperty('bell');
  });

  it('asks AppSync in its own words', async () => {
    const ask = vi.fn(async () => new Response('{}'));
    await appsyncBell({ http: 'x.appsync-api.test', realtime: 'r', key: 'k' }, ask as unknown as typeof fetch).ring('TABLE1', 2);
    const [url, init] = ask.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://x.appsync-api.test/event');
    expect(init.headers).toMatchObject({ 'x-api-key': 'k' });
    expect(JSON.parse(init.body as string)).toEqual({ channel: '/rooms/TABLE1', events: ['{"by":2}'] });
  });
});
