// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A table with a pretend friend at it: the rooms API inside this page (server.ts), and the friend's own clock running. Its
 * own chunk, fetched only by a tab that asked for it (mode.ts).
 *
 * Two ways: `friendTable` opens a table with you and Sam both there already; `awaitFriend` leaves you at your own table,
 * and Sam comes to whichever table's link you let out, a few seconds later, as somebody you sent it to would. That one
 * outlives the page, so you can go Home and come back to it.
 */
import { roomsClient } from '../../rooms/client';
import { LOST_AFTER_MS, type GameKey } from '../../rooms/protocol';
import { askedRules } from '../dealRules';
import { sharedCode } from '../roomCode';
import { provideRooms, savedName } from '../rooms';
import { loadCast } from '../useLocalRoom';
import { openRoom } from '../useRoom';
import { Friend, type FriendSeat } from './friend';
import { FRIEND } from './mode';
import { pretendServer, type Line, type PretendServer } from './server';

export const FRIEND_NAME = 'Sam';
const TICK_MS = 250;
/** How long Sam takes to follow a link: long enough at a table to see the invite through, and less into a hand going on. */
const COMES_MS = { seating: 7000, playing: 3000 } as const;
/** Sam looks at a hand going on before sitting down in it. */
const LOOKS_MS = 2500;
/** How long a seat takes to be lost when Sam leaves on purpose: its warning is seen, and the wait before it isn't. */
const LEAVES_MS = 8000;

export interface FriendTable {
  code: string;
  friend: Friend;
}

const line = (): Line => ({ down: false, lag: 0 });

let opened: Promise<FriendTable> | null = null;
let now: Friend | null = null;

/** Sam, if there is one yet. */
export const friendNow = (): Friend | null => now;
function meet(friend: Friend): void {
  now = friend;
  // For a probe, and for a console: `__friend.run('drops')`, `__friend.tell('rule to 100')`.
  (window as unknown as { __friend?: Friend }).__friend = friend;
}
const everyTick = (tick: () => Promise<void>) =>
  window.setInterval(() => void tick().catch((err: unknown) => console.error('tiny-deal: the pretend friend stumbled', err)), TICK_MS);

/** The table, opened once a page however often it is asked for. */
export function friendTable(game: GameKey): Promise<FriendTable> {
  opened ??= open(game);
  return opened;
}

async function open(game: GameKey): Promise<FriendTable> {
  const server = pretendServer();
  const yours = line();
  const theirs = line();
  const you = roomsClient('/', server.fetchOver(yours, async () => now?.here()));
  const them = roomsClient('/', server.fetchOver(theirs));
  const code = await openRoom(you, game, savedName(), undefined, undefined, loadCast() ?? undefined, askedRules(game));
  const { you: id, token } = await them.join(code, FRIEND_NAME);
  // Nothing at this table is recorded, and a table half Private says so (docs/records.md).
  await them.move(code, token, { type: 'privacy', privacy: 'private' });
  const f = new Friend(them, { room: code, id, token, name: FRIEND_NAME }, theirs, yours);
  meet(f);
  try {
    f.run(FRIEND || 'steady');
  } catch (err) {
    console.warn('tiny-deal:', err);
    f.run('steady');
  }
  everyTick(() => f.tick());
  provideRooms(you);
  return { code, friend: f };
}

// ---------------------------------------------------------------------------
// Coming when invited
// ---------------------------------------------------------------------------

/** Where Sam sits, kept by the tab: `away` once Sam has left. */
const SEAT_KEY = 'whimsy-whist:pretend-friend';
type KeptSeat = FriendSeat & { away: boolean };
function keptSeat(): KeptSeat | null {
  try {
    return JSON.parse(sessionStorage.getItem(SEAT_KEY) ?? 'null') as KeptSeat | null;
  } catch {
    return null;
  }
}
function keepSeat(seat: KeptSeat): void {
  try {
    sessionStorage.setItem(SEAT_KEY, JSON.stringify(seat));
  } catch {
    // Sam lasts as long as the page.
  }
}

/** Set by a walk (demo/tour.ts) as you leave a table: by the time you are back, it has given up on you. */
const YOU_LEFT_KEY = 'whimsy-whist:pretend-you-left';
export const YOU_LEFT = {
  set: () => sessionStorage.setItem(YOU_LEFT_KEY, '1'),
  take: (): boolean => {
    const was = sessionStorage.getItem(YOU_LEFT_KEY) !== null;
    sessionStorage.removeItem(YOU_LEFT_KEY);
    return was;
  },
};

let server: PretendServer | null = null;
const yours = line();

/** From here on this page's rooms are pretend ones, and Sam comes to the one you share. */
export function awaitFriend(): void {
  if (server) return;
  const s = pretendServer(Date.now, true);
  server = s;
  provideRooms(roomsClient('/', s.fetchOver(yours, async () => now?.here())));

  const sit = (seat: KeptSeat): Friend => {
    const theirs = line();
    theirs.down = seat.away;
    const f = new Friend(roomsClient('/', s.fetchOver(theirs)), seat, theirs, yours, undefined, undefined, () => s.heard(seat.room, seat.id, LOST_AFTER_MS - LEAVES_MS));
    meet(f);
    return f;
  };
  /** When they came to a hand being played, until they have taken a seat in it. */
  let looking: number | null = null;
  const was = keptSeat();
  if (was && s.has(was.room)) {
    // Their page has been open all along, while yours went from one to another.
    if (!was.away) s.heard(was.room, was.id, 0);
    if (YOU_LEFT.take()) s.leave(was.room, was.id);
    sit(was);
    // They may have come as your page turned into the table's, and not sat down yet.
    if (!was.away) looking = Date.now();
  }

  const from = Date.now();
  everyTick(async () => {
    const code = sharedCode();
    if (code && code !== now?.seat.room && s.has(code)) {
      const them = roomsClient('/', s.fetchOver(line()));
      const { room } = await them.poll(code, { since: Number.MAX_SAFE_INTEGER });
      if (Date.now() - from < COMES_MS[room.phase === 'playing' ? 'playing' : 'seating']) return;
      const { you: id, token } = await them.join(code, FRIEND_NAME);
      await them.move(code, token, { type: 'privacy', privacy: 'private' });
      const seat = { room: code, id, token, name: FRIEND_NAME, away: false };
      keepSeat(seat);
      sit(seat);
      looking = Date.now();
    }
    const f = now;
    if (!f) return;
    if (looking !== null && Date.now() - looking > LOOKS_MS) {
      looking = null;
      await f.tell('take');
    }
    await f.tick();
    const kept = keptSeat();
    if (kept && kept.room === f.seat.room && kept.away !== f.away) keepSeat({ ...kept, away: f.away });
  });
}

/**
 * The other side of it: a table Sam opened, and its code, for you to come to by its link as somebody who has never been
 * there. `playing`: Sam is already in a hand with the AIs.
 */
export async function samsTable(game: GameKey, playing: boolean): Promise<string> {
  awaitFriend();
  const s = server!;
  const them = roomsClient('/', s.fetchOver(line()));
  const { room, you: id, token } = await them.open(game, FRIEND_NAME);
  const code = room.room;
  await them.move(code, token, { type: 'privacy', privacy: 'private' });
  // Alone there, Ready deals; Sam plays it from here once this tab has a page with a table on it.
  if (playing) await them.move(code, token, { type: 'ready', ready: true });
  keepSeat({ room: code, id, token, name: FRIEND_NAME, away: false });
  return code;
}
