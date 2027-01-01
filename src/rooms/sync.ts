// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The decisions a room's client makes on every tick, as pure functions:
 * folding a poll into the log, how long to wait before the next one, and who
 * moves the AI. `useRoom` owns the timers and the network; this owns the
 * reasoning, so it can be tested without either. See `docs/multiplayer.md`.
 */
import type { GameView, LoggedAction, RoomView } from './protocol';

/**
 * Fold newly polled actions into the log. The log only ever grows by the
 * next index: a duplicate (a poll that raced our own append) is dropped, and
 * anything after a gap waits for the poll that fills it, since `since` is
 * always the log's length. Returns the same array when nothing was added, so
 * React can skip the render.
 */
export function mergeLog(log: readonly LoggedAction[], incoming: readonly LoggedAction[]): readonly LoggedAction[] {
  let next: LoggedAction[] | null = null;
  for (const entry of [...incoming].sort((a, b) => a.index - b.index)) {
    const length = (next ?? log).length;
    if (entry.index < length) continue;
    if (entry.index > length) break;
    next ??= [...log];
    next.push(entry);
  }
  return next ?? log;
}

/**
 * Whether one look at the table brought more than a trick: this browser was away (its tab hidden, no signal), and the
 * table goes straight to where the game is rather than playing out what it missed, which the log has.
 */
export function wasAway(before: readonly LoggedAction[], after: readonly LoggedAction[], seats: number): boolean {
  return after.length - before.length > seats;
}

export const POLL_FAST_MS = 1000;
export const POLL_SLOW_MS = 5000;
/** The slowest while a turn's time is running: a move seen five seconds late is five seconds off the next player's. */
export const POLL_CLOCKED_MS = 2000;
/** Empty polls in a row before the interval starts stretching. */
export const POLL_PATIENCE = 5;

/**
 * Poll every second while things are happening, stretching to every five
 * once nothing has for a while. People thinking about a card should not cost
 * a read a second each, and a forgotten tab should cost almost nothing.
 */
export function pollDelay(quietPolls: number, clocked = false): number {
  const stretch = Math.max(0, quietPolls - POLL_PATIENCE) * 500;
  return Math.min(clocked ? POLL_CLOCKED_MS : POLL_SLOW_MS, POLL_FAST_MS + stretch);
}

/**
 * How long until the next look at the table, ms.
 *
 * `belled`: the bell (bell.ts) is being heard, and will say when to look, so this is only the safety net under it, and
 * how the server knows you are still here. Without it, looks are quick while things happen and while everyone readies up.
 * Either way somebody going quiet (`lostIn`) is followed closely, since the passing of time rings nothing.
 */
export function nextLook(room: RoomView, log: readonly LoggedAction[], quietPolls: number, belled: boolean): number {
  if (room.people.some((p) => typeof p.lostIn === 'number')) return POLL_FAST_MS;
  if (belled) return POLL_SLOW_MS;
  const base = room.phase === 'playing' ? pollDelay(quietPolls, onTheClock(room)) : POLL_FAST_MS;
  return Math.min(base, roundDelay(room, log, room.you) ?? base);
}

/** While you hold a choice the round hasn't got to: a slow look, until everybody has chosen, and then a quick one. */
export const POLL_CHOSEN_MS = 1000;
export const POLL_COLLECTING_MS = 300;

/**
 * How soon to look again in a round everyone answers at once, once your answer is made; null in any other wait. The
 * answers go into the log one seat at a time, from whichever browser holds each, so once the last is made each of those
 * handovers is a poll: the table is waiting on nobody, and should look it.
 */
export function roundDelay(room: RoomView, log: readonly LoggedAction[], you: number | null): number | null {
  const game = currentGame(room);
  const round = game?.chosen;
  if (!game || !round || log.length < round.from || log.length >= round.from + game.seats.length) return null;
  const answered = (seat: number) => round.seats.includes(seat) || log.slice(round.from).some((a) => a.seat === seat);
  const mine = seatOf(game, you);
  if (mine === null || !answered(mine)) return null;
  return game.seats.every((_, seat) => isUnattended(room, game, seat) || answered(seat)) ? POLL_COLLECTING_MS : POLL_CHOSEN_MS;
}

/** Whether turns have a time limit now (pace.ts): two people or more are here and playing. Alone with the AIs, none does. */
export function onTheClock(room: RoomView): boolean {
  const game = currentGame(room);
  return game !== null && room.people.filter((p) => p.role !== 'lapsed' && game.seats.includes(p.id)).length >= 2;
}

/** The game being played, or the one that just ended (during seating): the one the table shows. */
export function latestGame(room: RoomView): GameView | null {
  return room.games[room.games.length - 1] ?? null;
}

/** The game being played, or null between games. */
export function currentGame(room: RoomView): GameView | null {
  return room.phase === 'playing' ? latestGame(room) : null;
}

/** Your seat in `game`, or null if you are not playing it. */
export function seatOf(game: GameView, you: number | null): number | null {
  if (you === null) return null;
  const seat = game.seats.indexOf(you);
  return seat < 0 ? null : seat;
}

/**
 * A seat nobody is at: an AI seat, or one whose player has been lost. The AI
 * plays it — dealing too, if it is the Dealer's (flows.md: losing a player).
 */
export function isUnattended(room: RoomView, game: GameView, seat: number): boolean {
  const owner = game.seats[seat];
  if (owner === null || owner === undefined) return true;
  return room.people.find((p) => p.id === owner)?.role === 'lapsed';
}

/**
 * The seat whose browser plays the unattended seats: the Dealer of the hand
 * being played, or, if nobody is at the Dealer's seat, the first present
 * player after it in rotation. When one browser has to do something for the
 * table, it is the Dealer's (docs/flows.md: the Dealer), so the job rotates
 * with the deal. No election and no host. If two clients briefly disagree
 * during a handover, both append at the same index, one gets a 409, and the
 * log still says one thing.
 */
export function runnerSeat(room: RoomView, game: GameView, dealer: number): number | null {
  const n = game.seats.length;
  for (let k = 0; k < n; k++) {
    const seat = (dealer + k) % n;
    if (!isUnattended(room, game, seat)) return seat;
  }
  return null;
}

/**
 * The watcher who runs the AI seats when no person at the table is playing
 * (the owner, 2026-10-26: a player alone with AIs may watch them play): the
 * first to arrive of those present and not playing. Null while anyone seated
 * is present, since then a player runs them.
 */
export function watcherRunner(room: RoomView, game: GameView, dealer: number): number | null {
  if (runnerSeat(room, game, dealer) !== null) return null;
  const present = room.people.filter((p) => p.role !== 'lapsed' && !game.seats.includes(p.id));
  return present.reduce<number | null>((first, p) => (first === null || p.id < first ? p.id : first), null);
}

/**
 * Whether this browser should move `seat` now, `dealer` being the real seat
 * that dealt the hand in play. Your own seat is yours unless you have been
 * lost; an unattended one is yours only while you are the runner, or, with no
 * player present, while you are the watcher who runs them.
 */
export function shouldPlay(room: RoomView, game: GameView, you: number | null, seat: number, dealer: number): boolean {
  const mine = seatOf(game, you);
  if (mine === null) return you !== null && isUnattended(room, game, seat) && watcherRunner(room, game, dealer) === you;
  if (seat === mine) return !isUnattended(room, game, seat);
  return isUnattended(room, game, seat) && runnerSeat(room, game, dealer) === mine;
}

/**
 * The room to keep after a poll: the previous object when nothing in it
 * changed, so a quiet room costs no render. Views are a handful of short
 * fields, so comparing them as JSON is cheap and exact.
 */
export function keepRoom(prev: RoomView | null, next: RoomView): RoomView {
  return prev !== null && JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
}

/**
 * What to do to bring the local game and the room's log together. `local` is
 * every action the local game has applied, including our own not yet
 * confirmed; `log` is every action the room has.
 *
 * - `apply`: the log is ahead and agrees so far — play its next action.
 * - `send`: we are ahead and agree so far — our action at `index` is not in
 *   the log yet.
 * - `jump`: the two disagree at some index. Someone else's action won that
 *   index, so what we played locally never happened; rebuild from the log.
 * - `settled`: identical.
 *
 * Actions compare by value with their keys sorted: DynamoDB does not keep key
 * order, so `{type, cards}` goes in and `{cards, type}` comes back. The
 * in-memory store keeps order, so only the live API would ever show this.
 */
export type Reconcile = { kind: 'settled' } | { kind: 'apply'; index: number } | { kind: 'send'; index: number } | { kind: 'jump' };

export function reconcile(local: readonly unknown[], log: readonly LoggedAction[]): Reconcile {
  const shared = Math.min(local.length, log.length);
  for (let i = 0; i < shared; i++) {
    if (canonical(local[i]) !== canonical(log[i]!.action)) return { kind: 'jump' };
  }
  if (log.length > local.length) return { kind: 'apply', index: local.length };
  if (local.length > log.length) return { kind: 'send', index: log.length };
  return { kind: 'settled' };
}

/** JSON with object keys sorted, so two values that are equal print the same. */
export function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}
