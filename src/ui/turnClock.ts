// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The clock on whoever the table is waiting on (docs/decisions/0013): the ring on their name rests, knocks, and runs
 * out, the same on every screen. The room says when the table last moved on; this reads whose move it is from the log,
 * and for how long (rooms/pace.ts). When time is up any player's browser says so, and the server decides.
 *
 * Read from the log and not from the game's controller, so every game has it with nothing to write, and it can never
 * take a game down with it: a log it can't follow has no clock.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { specAt } from '../engine/spec';
import { SPECS } from '../engine/specs';
import { countMs, LIMITS_MS, paceOf, restMs } from '../rooms/pace';
import { LOST_WARNING_MS, type LoggedAction, type Owed } from '../rooms/protocol';
import { onTheClock } from '../rooms/sync';
import { waitingFor, type AnyState, type Waiting } from './owed';
import type { RoomSeatContext } from './useRoomLink';

/** One seat's clock, in this browser's own time (`Date.now()`). */
export interface SeatClock {
  /** The ring starts knocking; null when it goes straight to the count. */
  knocks: number | null;
  /** It starts to run out. */
  counts: number;
  /** The AI steps in. */
  ends: number;
  /** Their connection is going, whoever's turn it is: shown even where the table isn't waiting on them. */
  going: boolean;
}

/** The clock at a local seat, or null while it has none. */
export type SeatClocks = (local: number) => SeatClock | null;
const none: SeatClocks = () => null;
export const SeatClocksContext = createContext<SeatClocks>(none);

export function clockFrom(start: number, limit: number): SeatClock {
  return { knocks: start + restMs(limit), counts: start + limit - countMs(limit), ends: start + limit, going: false };
}

export type ClockPhase = 'rest' | 'knock' | 'count';
export function phaseOf(clock: SeatClock, now: number): ClockPhase {
  if (now >= clock.counts) return 'count';
  return clock.knocks !== null && now >= clock.knocks ? 'knock' : 'rest';
}

/** A little past the end, so the server's clock has got there too; and how long before it is said again. */
const CLAIM_AFTER_MS = 400;
const CLAIM_AGAIN_MS = 2000;

/** The game's log played out as it grows, by the real seats. Null for one these rules can't follow. */
function useLogState(net: RoomSeatContext): AnyState | null {
  const { game, room } = net;
  const kept = useRef<{ number: number; log: readonly LoggedAction[]; state: AnyState | null } | null>(null);
  const log = room.logGame === game.number ? room.log : null;
  return useMemo(() => {
    if (!log || net.local) return null;
    const spec = specAt(SPECS[game.game], game.seats.length);
    const before = kept.current;
    try {
      const on = before && before.number === game.number && before.state && before.log.length <= log.length ? before : null;
      let state: AnyState = on?.state ?? spec.newGame(game.seed, game.dealer);
      for (const entry of log.slice(on?.log.length ?? 0)) state = spec.apply(state, entry.action);
      kept.current = { number: game.number, log, state };
      return state;
    } catch {
      return null;
    }
  }, [game.seats.length, log, net.local, game.number, game.game, game.seed, game.dealer]);
}

export function useTurnClock(net: RoomSeatContext): SeatClocks {
  const { room, game, me } = net;
  const view = room.room;
  const state = useLogState(net);
  const { moved, log, logReady } = room;

  const running = !net.local && logReady && view !== null && onTheClock(view) && moved !== null && moved.game === game.number && moved.index === log.length;
  const waiting = useMemo<Waiting | null>(() => (running && state ? waitingFor(game.game, state, log, game.dealt) : null), [running, state, game.game, game.dealt, log]);
  const round = waiting?.round ?? null;
  // Whose time is running: the seat to move, or everyone still to choose. Only a person has a clock: an AI is never
  // waited for, and nor is one covering for somebody.
  const chosen = round && game.chosen?.from === round.from ? game.chosen.seats : [];
  const owing = !waiting ? [] : round ? round.taken.flatMap((taken, seat) => (taken || chosen.includes(seat) ? [] : [seat])) : [waiting.seat];
  const clocked = owing.filter((seat) => view!.people.some((p) => p.id === game.seats[seat] && p.role !== 'lapsed'));
  const seat = clocked[0] ?? null;
  // One moment for all of a round: when it began, or when somebody last took a seat back.
  const began = seat === null ? 0 : round && moved!.opened !== undefined ? Math.max(moved!.opened, log[round.from - 1]?.at ?? 0) : moved!.at;
  const start = seat === null ? null : began + waiting!.settle;
  const limit = seat === null ? 0 : LIMITS_MS[paceOf(game.rules)][waiting!.owed];

  // Time is up: say so, until the table has moved on. Somebody watching, or away themselves, leaves it to those playing.
  const say = useRef<(owed: Owed) => void>(() => {});
  say.current = (owed) => void room.move({ type: 'timeup', game: game.number, index: log.length, seat: seat!, owed, ...(round ? { from: round.from } : {}) });
  const owed = waiting?.owed ?? null;
  const mayClaim = !net.watching;
  useEffect(() => {
    if (start === null || owed === null || !mayClaim) return;
    let t = window.setTimeout(function claim() {
      say.current(owed);
      t = window.setTimeout(claim, CLAIM_AGAIN_MS);
    }, start + limit + CLAIM_AFTER_MS - Date.now());
    return () => window.clearTimeout(t);
  }, [start, limit, owed, mayClaim]);

  // Somebody's signal is going. Each poll says how long is left a little differently: the first is kept.
  const going = useRef(new Map<number, number>());
  const lost = useMemo(() => {
    const now = Date.now();
    const next = new Map<number, number>();
    for (const p of view?.people ?? []) {
      if (typeof p.lostIn !== 'number' || net.local) continue;
      const before = going.current.get(p.id);
      const ends = now + p.lostIn;
      next.set(p.id, before !== undefined && Math.abs(before - ends) < 1500 ? before : ends);
    }
    going.current = next;
    return next;
  }, [view, net.local]);

  const whose = clocked.join();
  return useMemo<SeatClocks>(() => {
    const seats = whose === '' ? [] : whose.split(',').map(Number);
    if (start === null && lost.size === 0) return none;
    return (local) => {
      const real = (local + me) % game.seats.length;
      const id = game.seats[real];
      const turn = start !== null && seats.includes(real) ? clockFrom(start, limit) : null;
      const ends = id === null || id === undefined ? undefined : lost.get(id);
      if (ends !== undefined && (turn === null || ends < turn.ends)) return { knocks: null, counts: ends - LOST_WARNING_MS, ends, going: true };
      return turn;
    };
  }, [start, limit, whose, lost, me, game.seats]);
}

/** What a seat's clock shows now, or null for a ring at rest. Re-rendered only as that changes: at the knock, then each second of the count. */
export function useSeatClock(local: number, waiting: boolean): { phase: 'knock' | 'count'; /** Whole seconds left, in the count. */ left: number; /** When this phase began, and how long the count is, ms. */ began: number; lasts: number } | null {
  const clock = useContext(SeatClocksContext)(local);
  const live = clock !== null && (waiting || clock.going) ? clock : null;
  const [, again] = useState(0);
  const now = Date.now();
  const phase = live ? phaseOf(live, now) : 'rest';
  const left = live ? Math.max(0, Math.ceil((live.ends - now) / 1000)) : 0;
  const next = !live ? null : phase === 'rest' ? (live.knocks ?? live.counts) : phase === 'knock' ? live.counts : left > 0 ? live.ends - (left - 1) * 1000 : null;
  useEffect(() => {
    if (next === null) return;
    const t = window.setTimeout(() => again((n) => n + 1), Math.max(0, next - Date.now()) + 5);
    return () => window.clearTimeout(t);
  }, [next]);
  if (!live || phase === 'rest') return null;
  return { phase, left, began: phase === 'knock' ? live.knocks! : live.counts, lasts: live.ends - live.counts };
}
