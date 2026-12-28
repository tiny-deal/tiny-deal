// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A table with a pretend friend at it, opened: the rooms API inside this page (server.ts), you and the friend both
 * arrived, and the friend's own clock running. Its own chunk, fetched only by a tab that asked for it (mode.ts).
 */
import { roomsClient } from '../../rooms/client';
import type { GameKey } from '../../rooms/protocol';
import { askedRules } from '../dealRules';
import { provideRooms, savedName } from '../rooms';
import { loadCast } from '../useLocalRoom';
import { openRoom } from '../useRoom';
import { Friend } from './friend';
import { FRIEND } from './mode';
import { pretendServer, type Line } from './server';

export const FRIEND_NAME = 'Sam';
const TICK_MS = 250;

export interface FriendTable {
  code: string;
  friend: Friend;
}

let opened: Promise<FriendTable> | null = null;

/** The table, opened once a page however often it is asked for. */
export function friendTable(game: GameKey): Promise<FriendTable> {
  opened ??= open(game);
  return opened;
}

async function open(game: GameKey): Promise<FriendTable> {
  const server = pretendServer();
  const yours: Line = { down: false, lag: 0 };
  const theirs: Line = { down: false, lag: 0 };
  let friend: Friend | null = null;
  const you = roomsClient('/', server.fetchOver(yours, async () => friend?.here()));
  const them = roomsClient('/', server.fetchOver(theirs));
  const code = await openRoom(you, game, savedName(), undefined, undefined, loadCast() ?? undefined, askedRules(game));
  const { you: id, token } = await them.join(code, FRIEND_NAME);
  // Nothing at this table is recorded, and a table half Private says so (docs/records.md).
  await them.move(code, token, { type: 'privacy', privacy: 'private' });
  const f = new Friend(them, { room: code, id, token, name: FRIEND_NAME }, theirs, yours);
  friend = f;
  try {
    f.run(FRIEND || 'steady');
  } catch (err) {
    console.warn('tiny-deal:', err);
    f.run('steady');
  }
  window.setInterval(() => void f.tick().catch((err: unknown) => console.error('tiny-deal: the pretend friend stumbled', err)), TICK_MS);
  provideRooms(you);
  // For a probe, and for a console: `__friend.run('drops')`, `__friend.tell('rule to 100')`.
  (window as unknown as { __friend?: Friend }).__friend = f;
  return { code, friend: f };
}
