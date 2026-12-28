// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Seat names in a room: "You" for this browser, the name each player typed
 * for theirs, and the usual compass names for the seats the AI plays.
 *
 * Every game names its seats through one object, `SEAT_NAME` in its
 * controller, and every label, log line and sentence of narration reads from
 * it when it runs. So a room fills that object in rather than threading names
 * through a dozen files. That is safe because exactly one game is mounted per
 * page load (`Root` decides from the URL, once), and the names are written
 * before the table renders, so everything on screen agrees.
 */
import type { GameView, RoomView } from '../rooms/protocol';
import { aiName, coverName } from '../rooms/personas';
import { isUnattended } from '../rooms/sync';
import type { RoomSeatContext } from './useRoomLink';

export { AI_PERSONAS, aiName, coverName } from '../rooms/personas';

/**
 * An AI seat's two lines (docs/design.md: the AI picker): the name, and the
 * level below it, secondary, with no parentheses.
 */
export function aiLines(name: string, algorithm: string): { top: string; bottom: string } {
  return { top: name, bottom: algorithm };
}

/** An AI seat in a sentence: "Theresa, Hard". */
export function aiPhrase(name: string, algorithm: string): string {
  return `${name}, ${algorithm}`;
}

/** The name for each local seat of `game`, `local` being the real seat less `me`, round the table. */
export function roomSeatNames(view: RoomView, game: GameView, me: number, compass: readonly string[], watching = false): string[] {
  const n = game.seats.length;
  return compass.map((fallback, local) => {
    // Watching, your chair is the AI's you watch from (the owner, 2026-10-26).
    if (local === 0 && !watching) return 'You';
    const seat = (local + me) % n;
    const owner = game.seats[seat];
    if (owner === null || owner === undefined) return aiName(game, seat);
    // Away: the AI covering has the seat's name too, until they are back.
    if (isUnattended(view, game, seat)) return coverName(game, seat, view.people);
    return view.people.find((p) => p.id === owner)?.name || fallback;
  });
}

/** Players in this game who have been lost, by name, so the strip can say who is covering them: *Sam is away. Gary is covering*. */
export function awayNote(view: RoomView, game: GameView, me: number): string | null {
  const away = game.seats
    .map((owner, seat) => ({ owner, seat }))
    .filter(({ owner, seat }) => owner !== null && seat !== me && isUnattended(view, game, seat))
    .map(({ owner, seat }) => ({ who: view.people.find((p) => p.id === owner)?.name || 'Someone', cover: coverName(game, seat, view.people) }));
  if (away.length === 0) return null;
  const be = away.length === 1 ? 'is' : 'are';
  return `${away.map((a) => a.who).join(' and ')} ${be} away. ${away.map((a) => a.cover).join(' and ')} ${be} covering`;
}

/** Who wants to end the game, for the strip: by name while it is one person, counted once it is more. */
export function endingNote(view: RoomView, game: GameView, you: number | null): string | null {
  const playing = view.people.filter((p) => game.seats.includes(p.id) && p.role !== 'lapsed');
  const votes = playing.filter((p) => p.stop);
  if (playing.length < 2 || votes.length === 0) return null;
  if (votes.length > 1) return `${votes.length} of ${playing.length} would end the game`;
  return votes[0]!.id === you ? 'You vote to end the game' : `${votes[0]!.name || 'Someone'} votes to end the game`;
}

/**
 * Write this table's names into a game's `SEAT_NAME` (the compass names,
 * until the room's own view is loaded), and return the away note if there is
 * one. Call it in the App's render, before the table: it is idempotent.
 */
export function nameSeats<S extends number>(names: Record<S, string>, compass: Readonly<Record<S, string>>, net: RoomSeatContext): string | null {
  const view = net.room.room;
  const order = Object.keys(compass)
    .map(Number)
    .sort((a, b) => a - b) as S[];
  const fallback = order.map((s) => compass[s]);
  const wanted = view ? roomSeatNames(view, net.game, net.me, fallback, net.watching) : fallback;
  order.forEach((s, i) => {
    names[s] = wanted[i]!;
  });
  return view ? awayNote(view, net.game, net.me) : null;
}
