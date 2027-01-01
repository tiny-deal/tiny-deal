// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The rooms API on your laptop: `npm run rooms`.
 *
 * It runs the same `handle()` the Lambda runs, over the in-memory store, so
 * the client and the two-browser probe can be built and run with no AWS
 * account, no credentials and no cost. Rooms vanish when you stop it, which
 * for a dev server is a feature.
 */
import { devBell } from './devBell';
import { memoryFeedbackStore } from './feedback';
import { createServer } from 'node:http';
import { handle, type ApiRequest } from './api';
import { nodeIds } from './ids';
import { memoryStore } from './memory';
import { memoryRecordsStore } from './records';
import { memoryVisitStore } from './visits';

const PORT = Number(process.env.ROOMS_PORT ?? 8787);
const store = memoryStore();
// Records are always on locally: there is no separate stack to withhold them,
// and a memory store is what lets the client be built before the real table
// exists (docs/records.md's build order).
const records = memoryRecordsStore();
const feedback = memoryFeedbackStore();
const visits = memoryVisitStore();

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const cors = {
    'access-control-allow-origin': req.headers.origin ?? '*',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
  };

  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors).end();
    return;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');

  // Here only, never in the Lambda: what this server has recorded, for a probe to read back (fiveRoom.mjs).
  if (req.method === 'GET' && url.pathname === '/dev/records') {
    const all = [...records.records.values()].map((r) => ({ id: r.id, game: r.game, complete: r.complete, actions: r.actions.length, seats: r.seats, result: r.result }));
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors }).end(JSON.stringify(all));
    return;
  }

  const request: ApiRequest = {
    method: req.method ?? 'GET',
    path: url.pathname.replace(/^\/+/, ''),
    query: Object.fromEntries(url.searchParams),
    body: raw ? safeParse(raw) : undefined,
  };

  const { status, body } = await handle(store, nodeIds, Date.now(), request, records, feedback, visits, bell);
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors });
  res.end(JSON.stringify(body));

  const detail = status >= 400 ? ` ${JSON.stringify(body)}` : '';
  console.log(`${request.method} /${request.path} -> ${status}${detail}`);
});

// ROOMS_BELL=off: a copy of the game that has none, whose phones look on their own clock.
const bell = process.env.ROOMS_BELL === 'off' ? null : devBell(server, PORT);

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

server.listen(PORT, () => {
  console.log(`rooms api on http://localhost:${PORT} (in memory; nothing is kept)`);
  console.log(`  point the site at it with  VITE_ROOMS_URL=http://localhost:${PORT} npm run dev`);
});
