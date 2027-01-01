// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A stand-in for AppSync Events on your laptop: as much of its protocol as `bell.ts` speaks, so the dev server and the
 * smoke suite ring a real WebSocket. Never deployed. Node has no WebSocket server of its own, and the frames here are
 * all short text, so it writes them by hand rather than take a dependency.
 */
import { createHash } from 'node:crypto';
import type { Server } from 'node:http';
import type { Duplex } from 'node:stream';
import type { Bell } from './bell';

export function devBell(server: Server, port: number): Bell {
  const listeners = new Map<Duplex, string | null>();

  server.on('upgrade', (req, socket: Duplex) => {
    const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(['HTTP/1.1 101 Switching Protocols', 'Upgrade: websocket', 'Connection: Upgrade', `Sec-WebSocket-Accept: ${accept}`, 'Sec-WebSocket-Protocol: aws-appsync-event-ws', '', ''].join('\r\n'));
    listeners.set(socket, null);
    const gone = () => listeners.delete(socket);
    socket.on('close', gone).on('error', gone);
    let held = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      held = Buffer.concat([held, chunk]);
      for (let f = frame(held); f; f = frame(held)) {
        held = held.subarray(f.size);
        if (f.op === 8) return void socket.end();
        if (f.op !== 1) continue;
        const m = JSON.parse(f.text) as { type: string; id?: string; channel?: string };
        if (m.type === 'connection_init') send(socket, { type: 'connection_ack', connectionTimeoutMs: 300_000 });
        if (m.type === 'subscribe') {
          listeners.set(socket, m.channel ?? null);
          send(socket, { type: 'subscribe_success', id: m.id });
        }
      }
    });
  });

  return {
    address: { url: `ws://localhost:${port}/event/realtime`, host: `localhost:${port}`, key: 'dev' },
    async ring(room, by) {
      for (const [socket, heard] of listeners) if (heard === `/rooms/${room}`) send(socket, { type: 'data', id: 'table', event: JSON.stringify({ by }) });
    },
  };
}

/** One text frame, unmasked, as a server sends them. */
function send(socket: Duplex, message: unknown): void {
  const body = Buffer.from(JSON.stringify(message));
  const head = body.length < 126 ? Buffer.from([0x81, body.length]) : Buffer.from([0x81, 126, body.length >> 8, body.length & 255]);
  socket.write(Buffer.concat([head, body]));
}

/** The first whole frame in `b`, unmasked, or null until the rest of it comes. */
function frame(b: Buffer): { op: number; text: string; size: number } | null {
  if (b.length < 2) return null;
  const short = b[1]! & 127;
  const at = short === 126 ? 4 : 2;
  if (b.length < at + 4) return null;
  const length = short === 126 ? b.readUInt16BE(2) : short;
  const size = at + 4 + length;
  if (b.length < size) return null;
  const body = Buffer.from(b.subarray(at + 4, size)).map((x, i) => x ^ b[at + (i % 4)]!);
  return { op: b[0]! & 15, text: Buffer.from(body).toString('utf8'), size };
}
