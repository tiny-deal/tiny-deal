// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A room, as a React hook: arriving, the poll loop, your moves at the table,
 * and appending to the game being played.
 *
 * Following a link seats you, so the hook joins the moment it has a room
 * code: with your token if this browser has been here before (you're back),
 * or as someone new. After that it keeps a local copy of the table and of the
 * latest game's log current. It never interprets a card game's action, which
 * is what lets one hook serve every game; the table's rules are the server's
 * (`src/rooms/table.ts`), and the reasoning about a tick is in
 * `src/rooms/sync.ts`. This file is timers, the network and storage.
 *
 * Polling stops while the tab is hidden. That is deliberate: a phone put away
 * is a player lost after thirty seconds, and the table moves on without them
 * (docs/flows.md: losing a player).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RoomsHttpError, type OpenSeeded, type RoomsClient } from '../rooms/client';
import { listen, type Ear } from '../rooms/bell';
import type { Algorithm, BellAddress, CastMember, GameKey, LoggedAction, RoomView, TableMove, TableRuleSet } from '../rooms/protocol';
import { canonical, keepRoom, mergeLog, nextLook, POLL_FAST_MS, POLL_SLOW_MS, wasAway } from '../rooms/sync';
import { isPretendCode } from './friend/code';
import { statsId, usePrivacy } from './privacy';

/** What this browser holds for a table it sits at. The token is shown once, so it lives here. */
export interface RoomSeat {
  room: string;
  you: number;
  token: string;
  name: string;
}

/** Where a table's ticket is kept: a pretend one's, in the tab the table is in. */
const seats = (room: string): Storage => (isPretendCode(room) ? sessionStorage : localStorage);
const seatKey = (room: string) => `whimsy-whist.room.${room}`;

export function savedSeat(room: string): RoomSeat | null {
  try {
    const raw = seats(room).getItem(seatKey(room));
    if (!raw) return null;
    const s = JSON.parse(raw) as Partial<RoomSeat>;
    if (s.room !== room || typeof s.you !== 'number' || typeof s.token !== 'string') return null;
    return { room, you: s.you, token: s.token, name: typeof s.name === 'string' ? s.name : '' };
  } catch {
    return null;
  }
}

function saveSeat(s: RoomSeat): void {
  try {
    seats(s.room).setItem(seatKey(s.room), JSON.stringify(s));
  } catch {
    // Private mode: the seat still works for this tab, it just won't survive a reload.
  }
}

/** Open a room and remember your place at it. Returns the room code, for the
 *  invite link. `seeded` carries a local game already in progress into it
 *  (docs/plans/02-unify.md: inviting mid-game), and `cast` your own AIs
 *  (plan 17), so the people you were playing come with you. */
export async function openRoom(client: RoomsClient, game: GameKey, name: string, seed?: number, seeded?: OpenSeeded, cast?: readonly CastMember[], rules?: TableRuleSet): Promise<string> {
  const { room, you, token } = await client.open(game, name, seed, seeded, cast, rules);
  saveSeat({ room: room.room, you, token, name });
  return room.room;
}

export interface TableMoved {
  game: number;
  index: number;
  at: number;
  /** When it last did for a reason not in the log: the game drawn or dealt, or a seat taken back. */
  opened?: number;
}

/**
 * The best reading of when the table last moved on. Each poll says it late by its own journey, so of readings of one
 * moment the earliest is nearest; one well after the last is another moment (somebody took their seat back).
 */
export function readMoved(prev: TableMoved | null, next: TableMoved | null): TableMoved | null {
  if (!prev || !next || prev.game !== next.game) return next;
  const nearest = (a: number, b: number) => (b < a || b > a + 1500 ? b : a);
  const opened = prev.opened === undefined || next.opened === undefined ? next.opened : nearest(prev.opened, next.opened);
  const at = prev.index !== next.index ? next.at : nearest(prev.at, next.at);
  if (prev.index === next.index && at === prev.at && opened === prev.opened) return prev;
  return { ...next, at, ...(opened === undefined ? {} : { opened }) };
}

export interface RoomController {
  /** The table as the server last described it. Null until you have arrived. */
  room: RoomView | null;
  /** The latest game's actions, contiguous from index 0: the one being played, or the one just finished. */
  log: readonly LoggedAction[];
  /** Which game `log` belongs to, or null before the first. */
  logGame: number | null;
  /**
   * `log` holds everything the server had for `logGame` when last asked.
   * Until then a game can't be rebuilt from it — joining mid-game, or after a
   * reload, would start from a fresh deal and replay every move on screen.
   */
  logReady: boolean;
  /**
   * When the table last moved on, by this browser's clock, as of `index` moves of `game`: what a turn's time is counted
   * from (turnClock.ts). Null at your own table, between games, and with a server from before turns had any.
   */
  moved: TableMoved | null;
  /**
   * How many times this browser has come back to find the game more than a trick on (sync.ts, wasAway). The table is
   * drawn afresh from the log each time (Root.tsx), as after a reload. None at your own table.
   */
  returns?: number;
  /** Your place at this table. */
  me: RoomSeat | null;
  /** The last thing that went wrong, cleared by the next request that succeeds. */
  error: string | null;
  /** The room is gone: expired, or the code was wrong. Polling has stopped. */
  gone: boolean;
  /** Something done to the table: name, vote, ready, shuffle, ghost, rejoin, deal, over, stop. */
  move(m: TableMove): Promise<void>;
  /**
   * Append an action for `seat` at `index` of `game` — the index it was
   * chosen for, not wherever the log has got to by the time the request
   * goes, or a move made for one position could land in another. Resolves
   * true once it is in; false if another client got that index first, in
   * which case a poll is already on its way and the log will show what won.
   */
  /** `by`: the AI algorithm that chose it, when this browser chose it for an AI (plan 17). */
  append(seat: number, action: unknown, index: number, game: number, by?: Algorithm): Promise<boolean>;
}

/** What this browser says when it cannot reach the table: anything the server did not itself answer. */
export const OFFLINE = 'You’re offline. Trying again…';
/** What it says when there is no table any more. */
export const GONE = 'This table has packed up.';
/** The same, to somebody who has just come to it by its link. */
export const PACKED_UP = 'This table has packed up. A table goes when it has been quiet for a few hours.';

const explain = (err: unknown) => (err instanceof RoomsHttpError ? err.message : OFFLINE);

export function useRoom(client: RoomsClient | null, roomId: string | null, { name = '' }: { name?: string } = {}): RoomController {
  const [room, setRoom] = useState<RoomView | null>(null);
  const [log, setLog] = useState<readonly LoggedAction[]>([]);
  const [logGame, setLogGame] = useState<number | null>(null);
  const [logReady, setLogReady] = useState(false);
  const [moved, setMoved] = useState<TableMoved | null>(null);
  const [returns, setReturns] = useState(0);
  const [me, setMe] = useState<RoomSeat | null>(null);
  /** Where this table's bell is, if it has one: set with `me`, as you arrive. */
  const [bell, setBell] = useState<BellAddress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  // Callbacks read these, so a slow response never works from a stale copy.
  const roomRef = useRef<RoomView | null>(null);
  const logRef = useRef<readonly LoggedAction[]>([]);
  const logGameRef = useRef<number | null>(null);
  const meRef = useRef<RoomSeat | null>(null);
  const nameRef = useRef(name);
  nameRef.current = name;
  /** Bumped on every room change, so answers about the previous room are ignored. */
  const generation = useRef(0);
  /** Poll now rather than at the next tick; set by the loop while it runs. */
  const kick = useRef<() => void>(() => {});
  /** Appends go one at a time, so two of ours can never claim the same index. */
  const appending = useRef<Promise<unknown>>(Promise.resolve());

  const commit = useCallback((next: readonly LoggedAction[]) => {
    if (next === logRef.current) return false;
    logRef.current = next;
    setLog(next);
    return true;
  }, []);

  /** Show a new view of the table, unless it says nothing new. Returns whether it changed. */
  const show = useCallback((view: RoomView) => {
    const next = keepRoom(roomRef.current, view);
    if (next === roomRef.current) return false;
    roomRef.current = next;
    setRoom(next);
    return true;
  }, []);

  /** Follow the table to its latest game: a new game starts a new log. */
  const follow = useCallback((view: RoomView) => {
    const latest = view.games.length - 1;
    if (latest < 0 || latest === logGameRef.current) return false;
    logGameRef.current = latest;
    setLogGame(latest);
    setLogReady(false);
    logRef.current = [];
    setLog([]);
    return true;
  }, []);

  // Arrive. Declared before the poll loop, so the loop starts on the new room.
  useEffect(() => {
    generation.current++;
    const gen = generation.current;
    roomRef.current = null;
    logRef.current = [];
    logGameRef.current = null;
    meRef.current = null;
    setLog([]);
    setLogGame(null);
    setLogReady(false);
    setMoved(null);
    setRoom(null);
    setMe(null);
    setBell(null);
    setError(null);
    setGone(false);
    if (!client || !roomId) return;
    const saved = savedSeat(roomId);
    let again: number | undefined;
    const arrive = () => client
      .join(roomId, saved?.name || nameRef.current, saved?.token)
      .then((res) => {
        if (gen !== generation.current) return;
        const seat = { room: roomId, you: res.you, token: res.token, name: res.room.people[res.you]?.name ?? '' };
        saveSeat(seat);
        meRef.current = seat;
        setMe(seat);
        setBell(res.bell ?? null);
        follow(res.room);
        show(res.room);
      })
      .catch((err: unknown) => {
        if (gen !== generation.current) return;
        if (err instanceof RoomsHttpError && err.status === 404) setGone(true);
        else {
          setError(explain(err));
          // Never answered: we say we are trying again, so do.
          if (!(err instanceof RoomsHttpError)) again = window.setTimeout(() => void arrive(), POLL_SLOW_MS);
        }
      });
    void arrive();
    return () => window.clearTimeout(again);
  }, [client, roomId, follow, show]);

  useEffect(() => {
    if (!client || !roomId || !me || gone) return;
    const gen = generation.current;
    let timer: number | undefined;
    let quiet = 0;
    let failed = 0;
    let inFlight = false;
    let stopped = false;
    /** Asked to look while a look was already on its way, which may have left before whatever happened did. */
    let lookAgain = false;
    /** The bell can be heard, as far as we know: it is connected, and has not let something happen without ringing. */
    let belled = false;
    /** It rang, and this look is the answer. */
    let rung = false;

    const schedule = (ms: number) => {
      window.clearTimeout(timer);
      if (!stopped && !document.hidden) timer = window.setTimeout(tick, ms);
    };

    async function tick() {
      if (stopped) return;
      if (inFlight) {
        lookAgain = true;
        return;
      }
      inFlight = true;
      const answering = rung;
      rung = false;
      try {
        const asked = logGameRef.current;
        const res = await client!.poll(roomId!, { game: asked ?? undefined, since: logRef.current.length, token: meRef.current?.token });
        if (stopped || gen !== generation.current) return;
        let changed = show(res.room);
        failed = 0;
        setError(null);
        const ago = res.movedAgo ?? null;
        const game = res.room.games.length - 1;
        const now = Date.now();
        const next = ago === null ? null : { game, index: res.room.index, at: now - ago, ...(typeof res.openedAgo === 'number' ? { opened: now - res.openedAgo } : {}) };
        setMoved((prev) => readMoved(prev, next));
        if (asked !== null && asked === logGameRef.current) {
          const before = logRef.current;
          if (commit(mergeLog(before, res.actions.map((a, i) => ({ ...a, at: now - (res.landedAgo?.[i] ?? 0) }))))) {
            changed = true;
            // Something happened and nothing rang: don't lean on the bell again until it does.
            if (!answering && !rung) belled = false;
          }
          // In the same render as the log it is about, so not one missed move is played out first.
          if (wasAway(before, logRef.current, res.room.games[asked]?.seats.length ?? Infinity)) setReturns((n) => n + 1);
          setLogReady(true);
        }
        // A new game has started: its log begins now, so look again at once.
        if (follow(res.room)) {
          quiet = 0;
          schedule(0);
          return;
        }
        quiet = changed ? 0 : quiet + 1;
        // Seating is short and everyone is watching everyone else ready up;
        // and when the table is about to deal, be there when it does.
        const deals = res.room.resolveIn ?? res.room.overIn;
        // Somebody going quiet is told in time, and followed closely until they are back or lost.
        const going = res.room.people.flatMap((p) => p.lostIn ?? []);
        const soon = Math.min(...[deals, res.warnIn ?? null, ...going].flatMap((ms) => (ms === null ? [] : [ms + 50])));
        schedule(Math.min(soon, nextLook(res.room, logRef.current, quiet, belled)));
      } catch (err) {
        if (stopped || gen !== generation.current) return;
        if (err instanceof RoomsHttpError && err.status === 404) {
          setGone(true);
          return;
        }
        // One request lost on the way is nothing to say: only a second in a row is.
        failed++;
        if (failed === 1) return schedule(POLL_FAST_MS);
        setError(explain(err));
        // Offline or throttled: keep trying, gently.
        schedule(POLL_SLOW_MS);
      } finally {
        inFlight = false;
        if (lookAgain) {
          lookAgain = false;
          schedule(0);
        }
      }
    }

    kick.current = () => {
      quiet = 0;
      schedule(0);
    };
    // The bell only ever asks for a look. Nobody listens with the tab put away: coming back is a look of its own.
    let ear: Ear | null = null;
    const listening = () => {
      if (!bell || ear) return;
      ear = listen(bell, roomId, {
        ring: (by) => {
          belled = true;
          // Our own doing, which we have already looked at.
          if (by === me.you) return;
          rung = true;
          kick.current();
        },
        up: () => {
          belled = true;
          kick.current();
        },
        down: () => {
          belled = false;
          kick.current();
        },
      });
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearTimeout(timer);
        ear?.close();
        ear = null;
        belled = false;
      } else {
        listening();
        kick.current();
      }
    };
    if (!document.hidden) listening();
    document.addEventListener('visibilitychange', onVisibility);
    void tick();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      ear?.close();
      document.removeEventListener('visibilitychange', onVisibility);
      kick.current = () => {};
    };
  }, [client, roomId, me, bell, gone, commit, follow, show]);

  const move = useCallback(
    async (m: TableMove) => {
      const mine = meRef.current;
      if (!client || !roomId || !mine) return;
      try {
        show(await client.move(roomId, mine.token, m));
        if (m.type === 'name') {
          const seat = { ...mine, name: m.name };
          saveSeat(seat);
          meRef.current = seat;
          setMe(seat);
        }
        setError(null);
        kick.current();
      } catch (err) {
        setError(explain(err));
      }
    },
    [client, roomId, show],
  );

  const append = useCallback(
    (seat: number, action: unknown, index: number, game: number, by?: Algorithm): Promise<boolean> => {
      const run = async (): Promise<boolean> => {
        const mine = meRef.current;
        if (!client || !roomId || !mine) return false;
        const current = game === logGameRef.current;
        // That index has landed already (a poll beat us to it): ours if it matches.
        const landed = current ? logRef.current[index] : undefined;
        if (landed) return canonical(landed.action) === canonical(action);
        try {
          await client.append(roomId, mine.token, game, index, seat, action, by);
          if (game === logGameRef.current) commit(mergeLog(logRef.current, [{ index, seat, action, ...(by ? { by } : {}), at: Date.now() }]));
          kick.current();
          return true;
        } catch (err) {
          if (err instanceof RoomsHttpError && err.status === 409) {
            // Someone else's action is at that index, or the game has moved on. Go and see.
            kick.current();
            return false;
          }
          setError(explain(err));
          return false;
        }
      };
      const result = appending.current.then(run, run);
      appending.current = result;
      return result;
    },
    [client, roomId, commit],
  );

  // Tell the table this device's privacy level, once we've arrived and again
  // whenever it changes (docs/records.md: not gated to Ready — simpler, and
  // Ready still comes after it).
  const privacy = usePrivacy();
  useEffect(() => {
    if (!me) return;
    void move({ type: 'privacy', privacy, statsId: statsId() ?? undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, privacy]);

  // Stable while nothing in it changes, so what is built on it can memoise.
  return useMemo(
    () => ({ room, log, logGame, logReady, moved, returns, me, error, gone, move, append }),
    [room, log, logGame, logReady, moved, returns, me, error, gone, move, append],
  );
}
