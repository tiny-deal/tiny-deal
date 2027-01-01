// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The app's side of rooms: where the API is, the links in and out of a room,
 * and the name this browser plays under. The hooks that run a room are
 * `useRoom` and `useRoomLink`; this is just the plumbing around them.
 */
import { roomsClient, type RoomsClient } from '../rooms/client';
import type { GameKey } from '../rooms/protocol';
import { gameHref, GAMES } from './gameList';
import { openRoom, type RoomController } from './useRoom';
import { noteShared } from './roomCode';
import { rulesDrawn } from './dealRules';
import { moveOut } from './useLocalRoom';

/**
 * Where the rooms API lives: fixed at build time, or set on the page by the
 * smoke suite, which runs its own. Unset, rooms are simply not offered.
 */
export function roomsUrl(): string | null {
  const injected = (globalThis as { __whimsyRoomsUrl?: string }).__whimsyRoomsUrl;
  return injected ?? (import.meta.env.VITE_ROOMS_URL as string | undefined) ?? null;
}

let client: RoomsClient | null | undefined;
export function rooms(): RoomsClient | null {
  if (client === undefined) {
    const url = roomsUrl();
    client = url ? roomsClient(url) : null;
  }
  return client;
}

/** Rooms from somewhere else: the pretend friend's, inside this page (friend/index.ts). Null goes back to the real ones. */
export function provideRooms(other: RoomsClient | null): void {
  client = other ?? undefined;
}

/** The solo game's page, which is also where leaving a room goes. */
export function soloHref(game: GameKey): string {
  return gameHref(GAMES.find((g) => g.key === game)?.path ?? '');
}

/** A room's invite link. The game is in the room, not the path; the path is only for looks. */
export function roomHref(game: GameKey, code: string): string {
  const url = new URL(soloHref(game), location.origin);
  url.search = `?room=${code}`;
  return url.toString();
}

const NAME_KEY = 'whimsy-whist:name';

/** The name this browser last played under in a room, so nobody types it twice. */
export function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Private mode: they will type it again next time.
  }
}

/**
 * The invite link is always on the felt, seating included (docs/plans/02-
 * unify.md: "inviting mid-game is real" and "the invite is always on the
 * felt during seating"). Tapped before any deal (or once one has ended),
 * this opens a plain fresh room, the same as it always has; tapped mid-hand
 * it creates a real room seeded with the local game so far — its exact seed
 * and dealer, and its log — so whoever follows the link watches the hand in
 * progress as a Ghost. Either way, the caller navigates there once the link
 * has been shared, and the match is that table's from then on (`afterShare`, below).
 */
export async function promoteToRoom(local: RoomController, game: GameKey): Promise<string> {
  const api = rooms();
  if (!api) throw new Error('rooms are not available on this copy of the game');
  const view = local.room;
  const played = view?.games[view.games.length - 1];
  // Your AIs come too (plan 17): the people you were playing are at the new table.
  const cast = view?.cast;
  const code =
    played && !played.over
      ? await openRoom(api, game, savedName(), played.seed, { dealer: played.dealer, actions: [...local.log] }, cast, rulesDrawn(played))
      : await openRoom(api, game, savedName(), undefined, undefined, cast, view?.rules);
  noteShared(code);
  return roomHref(game, code);
}

/** How to get an invite link, and what happens once it's shared: a real
 *  room's is known already and shares as is; a local table's promotes it to
 *  a real one first, then follows the link there (docs/plans/02-unify.md). */
export interface InviteActions {
  getUrl(): Promise<string>;
  afterShare(url: string, /** Milliseconds to stay and be read first. */ after?: number): void;
}

export function inviteActions(code: string | null, room: RoomController, game: GameKey): InviteActions {
  if (code)
    return {
      getUrl: async () => {
        noteShared(code);
        return roomHref(game, code);
      },
      afterShare: () => {},
    };
  return {
    getUrl: () => promoteToRoom(room, game),
    afterShare: (url, after = 0) => {
      // One way only (ADR 0023): a match taken to a table is that table's from here, and no longer yours to resume.
      const latest = room.room?.games.at(-1);
      if (latest && !latest.over) moveOut(game);
      window.setTimeout(() => location.assign(url), after);
    },
  };
}
