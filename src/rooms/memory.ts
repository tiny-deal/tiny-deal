// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A rooms store that lives in a Map. It backs the unit tests and the local dev
 * server, so the whole of stage 3 and the two-browser probe can be built and
 * run without an AWS account in sight.
 *
 * It has to reproduce the two DynamoDB behaviours the logic leans on — a
 * conditional create, and a conditional append that fails on a taken index —
 * or the tests would pass against something the real thing does not do.
 */
import type { RoomStore, StoredAction, StoredRoom } from './rooms';

/** Everything in the store, as text can hold it: what a store that outlives its page is made from (src/ui/friend/server.ts). */
export interface Kept {
  rooms: [string, StoredRoom][];
  logs: [string, [number, StoredAction][]][];
}

export function memoryStore(kept: Kept = { rooms: [], logs: [] }): RoomStore & { rooms: Map<string, StoredRoom>; resetLog(id: string, game: number): void; keep(): Kept } {
  const rooms = new Map<string, StoredRoom>(kept.rooms);
  /** One log per game, keyed `room#game`. */
  const logs = new Map<string, Map<number, StoredAction>>(kept.logs.map(([k, log]) => [k, new Map(log)]));
  const key = (id: string, game: number) => `${id}#${game}`;

  return {
    rooms,
    keep: () => ({ rooms: [...rooms], logs: [...logs].map(([k, log]) => [k, [...log]]) }),

    /**
     * A local room reuses game number 0 for every splice — a resumed save,
     * a deal link, a Replay (docs/plans/02-unify.md) — never a fresh one the
     * way a room's own dealing always does, and there is otherwise no way
     * to clear a game's log. Real rooms never call this: number 0 is played
     * once and never revisited.
     */
    resetLog(id, game) {
      logs.delete(key(id, game));
    },

    async create(room) {
      if (rooms.has(room.room)) return false;
      rooms.set(room.room, structuredClone(room));
      return true;
    },

    async get(id) {
      const room = rooms.get(id);
      return room ? structuredClone(room) : null;
    },

    async put(room) {
      const current = rooms.get(room.room);
      if (!current || current.version !== room.version - 1) return false;
      rooms.set(room.room, structuredClone(room));
      return true;
    },

    async append(id, game, entry) {
      if (!rooms.has(id)) return false;
      const log = logs.get(key(id, game)) ?? new Map<number, StoredAction>();
      if (log.has(entry.index)) return false;
      log.set(entry.index, structuredClone(entry));
      logs.set(key(id, game), log);
      return true;
    },

    async list(id, game, since) {
      const log = logs.get(key(id, game));
      if (!log) return [];
      return [...log.values()].filter((e) => e.index >= since).sort((a, b) => a.index - b.index);
    },

    async look(id, game, since) {
      const room = await this.get(id);
      if (!room) return null;
      return { room, actions: await this.list(id, game, since), last: room.games.length - 1 === game ? await this.last(id, game) : undefined };
    },

    async last(id, game) {
      const log = logs.get(key(id, game));
      if (!log || log.size === 0) return null;
      const { index, at } = log.get(Math.max(...log.keys()))!;
      return { index, at };
    },
  };
}
