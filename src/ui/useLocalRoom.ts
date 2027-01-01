// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Solo as a table: the real room engine (`src/rooms/rooms.ts`), running
 * in-memory in this tab instead of over HTTP against DynamoDB
 * (docs/plans/02-unify.md). It implements the same `RoomController` shape
 * `useRoom` does, so everything downstream — Seating, Watching, GameOver,
 * `useRoomLink` — takes it exactly as it takes a networked room and never
 * knows the difference.
 *
 * The one thing a networked room doesn't need and this must do itself:
 * survive a reload. A networked room's state lives on the server; a local
 * room's lives only in this tab, so after every move it writes the current
 * hand to the same per-game save (`STORES`, in games.ts) solo has always
 * used. A reload in the middle of a hand rebuilds that hand at once; coming
 * back to the game any other way (from Home, by its address) finds its
 * screen instead, with the unfinished game offered there as *Resume*
 * (`paused`, ADR 0023). A finished or stopped game is not resumed as a game
 * (there is nothing left to play): it is simply not there next time.
 *
 * One thing a real room's normal deal never needs, which only a lone
 * occupant's local room does: **a deal link** (`?seed=`), which bypasses the
 * ballot's own dealing (always a fresh seed) and splices an exact seed and
 * dealer straight into a fresh game. It marks the game **assisted**
 * (docs/records.md): the player may have seen the deal before playing it.
 * (Replay, the same deal again, was dropped on 2026-10-03: a table can
 * change between games, so "the same cards" stopped meaning one thing.)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { firstDealer } from '../engine/spec';
import { browserIds } from '../rooms/browserIds';
import { memoryStore } from '../rooms/memory';
import { CAST_SIZE, seatsFor, type Algorithm, type CastMember, type GameKey, type LoggedAction, type RoomView, type TableMove } from '../rooms/protocol';
import { appendAction, createRoom, moveRoom, pollRoom, RoomError, type StoredGame } from '../rooms/rooms';
import { appLevel, type Level } from '../ai/types';
import { arrange, castForGame, castOf, cleanCast, seatCast, seatLevels } from '../rooms/table';
import { isRulesEntry } from '../engine/houseRules';
import type { Card } from '../engine/cards';
import { specOfLog } from '../engine/specs';
import { askedRules, givesWay, rulesDrawn, rulesOf, rulesToDeal, startingRules } from './dealRules';
import { saveMyRules } from './myRules';
import { replayable, seatedActions, SPECS, STORES } from './games';
import { GAME_UI } from './gameRegistry';
import { seedFromUrl, stepFromUrl } from './storage';
import { STAGE, stagedRules } from './stage';
import type { RoomController, RoomSeat } from './useRoom';

const LOCAL = 'LOCAL';
/** The seating every local table is pinned to: you at real seat 0, whatever the game seats (see the build, below). */
const ARRANGEMENT = 11;

/**
 * Your table's cast, as solo last left it (plan 17): a local room lives only
 * in this tab, so the AIs it would keep from game to game are kept here, and
 * the levels you set them stay set every visit. Their names don't: every
 * game draws its own (castForGame). Before casts, solo kept levels by
 * seat (`whimsy-whist:ai-levels:v1`); the first visit after takes those
 * levels for the cast, in seat order after yours, and drops the old key.
 */
const CAST_KEY = 'whimsy-whist:cast:v1';
const OLD_LEVELS_KEY = 'whimsy-whist:ai-levels:v1';
/** The AIs this browser keeps for its own tables, if it has met them before. */
export function loadCast(): CastMember[] | null {
  try {
    return cleanCast(JSON.parse(localStorage.getItem(CAST_KEY) ?? 'null'));
  } catch {
    return null;
  }
}
function oldLevels(): Level[] | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(OLD_LEVELS_KEY) ?? 'null');
    localStorage.removeItem(OLD_LEVELS_KEY);
    return Array.isArray(raw) && raw.every((l) => appLevel(l) !== null) ? raw.slice(1, 1 + CAST_SIZE).map((l) => appLevel(l)!) : null;
  } catch {
    return null;
  }
}
/** Keep a cast for this browser's own tables: yours, or a Table's you take home (D1). */
export function saveCast(cast: readonly CastMember[]): void {
  try {
    localStorage.setItem(CAST_KEY, JSON.stringify(cast));
  } catch {
    // private mode: every visit draws a new cast, at Medium
  }
}

const NOTHING: RoomController = {
  room: null,
  log: [],
  logGame: null,
  logReady: false,
  moved: null,
  me: null,
  error: null,
  gone: false,
  move: async () => {},
  append: async () => false,
};

/** What `useLocalRoom` adds on top of a plain `RoomController`, for the one
 *  game that plays there: whether this exact deal is assisted. */
export interface LocalRoomExtra {
  assisted: boolean;
  /** An unfinished game of this one, waiting to be resumed. Null once it is, or once another is dealt over it. */
  paused: PausedGame | null;
  /** Pick the paused game up where it stopped. */
  resume(): Promise<void>;
  /** From game over: the same table dealt again at once, by your house rules as they stand, with no screen between. */
  rematch(): Promise<void>;
}

/** What the game's screen shows of the game waiting there. */
export interface PausedGame {
  /** Each seat's AI by the name it plays under; null for yours, which is seat 0. */
  names: (string | null)[];
  scores: number[];
  /** Your cards as you left them; none between hands. */
  hand: readonly Card[];
}

/**
 * The tab is in the middle of a hand of this game: a reload goes back to it. Kept by the tab, and forgotten at Home
 * (Splash.tsx), so any other way in finds the game's screen, with Resume on it.
 */
const PLAYING_KEY = 'whimsy-whist:playing';
function notePlaying(game: GameKey | null): void {
  try {
    if (game) sessionStorage.setItem(PLAYING_KEY, game);
    else sessionStorage.removeItem(PLAYING_KEY);
  } catch {
    // No storage: a reload finds the game's screen, a tap from the hand.
  }
}
const wasPlaying = (game: GameKey): boolean => {
  try {
    return sessionStorage.getItem(PLAYING_KEY) === game;
  } catch {
    return false;
  }
};
/** You went Home: the hand is put down, not left open. */
export const putDown = (): void => notePlaying(null);

/** The match has gone to a table others can reach (rooms.ts), and this page is on its way there: nothing more of it is saved here. */
let movedOut = false;
export function moveOut(game: GameKey): void {
  movedOut = true;
  dropUnfinished(game);
  putDown();
  // Back, in the browser, may show this page again as it was left: the hand is not here any more.
  window.addEventListener('pageshow', (e) => e.persisted && location.reload());
}

/** A resumable save, as much of it as still replays (a rule may have
 *  changed under it since: `replayable`), and not already over — nothing
 *  left to play, so there is nothing to seed. */
function resumable(game: GameKey): { seed: number; dealer: number; actions: unknown[]; levels?: (Level | null)[]; undealt?: true } | null {
  const saved = STORES[game].load();
  if (!saved) return null;
  const kept = replayable(SPECS[game], saved);
  if (!kept || (kept.state as { phase?: string }).phase === 'over') return null;
  return { ...saved, actions: kept.actions };
}

type Saved = NonNullable<ReturnType<typeof resumable>>;

/** A saved game as its screen shows it, or null when none of it was dealt: nobody has seen a card, so there is nothing to resume. */
export function pausedGame(game: GameKey, saved: Saved, cast: readonly CastMember[]): PausedGame | null {
  if (saved.undealt) return null;
  const spec = specOfLog(game, saved.actions);
  const state = spec.replay(saved as { seed: number; dealer: number; actions: never[] }) as { hands?: readonly (readonly Card[])[] };
  const named = castForGame(cast, saved.seed);
  return {
    names: seatCast(arrange(ARRANGEMENT, [0], spec.seats)).map((c) => (c === null ? null : (named[c]?.name ?? 'AI'))),
    scores: spec.scores(state as never),
    hand: state.hands?.[0] ?? [],
  };
}

/** Drop this browser's unfinished game of `game` (*Play now* starts afresh, on purpose: D3 A). Never throws. */
export function dropUnfinished(game: GameKey): void {
  try {
    STORES[game].clear();
  } catch {
    // Nothing kept, or storage locked: a fresh table either way.
  }
}

/**
 * Splice an exact seed, dealer and log into a freshly-created (still
 * gameless) room's first game, in place of the normal ballot-and-lottery
 * deal. Exported for its own test, the same way `rooms.test.ts` tests
 * everything else that mutates a room directly.
 */
export async function seedLocalGame(
  store: ReturnType<typeof memoryStore>,
  game: GameKey,
  deal: { seed: number; dealer: number; actions: unknown[] },
): Promise<void> {
  // How many sit, a deal's own rules say.
  const spec = specOfLog(game, deal.actions);
  const room = (await store.get(LOCAL))!;
  const seats = arrange(room.arrangement, [0], spec.seats);
  // The table's cast takes the AI seats, at their levels as they stand, under
  // the names this deal's seed draws: the same ones it drew when it was dealt.
  const cast = castForGame(castOf(room), deal.seed);
  room.cast = cast;
  const sat = seatCast(seats);
  const pairs = deal.actions.length > 0 ? seatedActions(spec, deal as { seed: number; dealer: number; actions: never[] }) : [];
  const g: StoredGame = {
    number: 0,
    game,
    seed: deal.seed,
    seats,
    dealer: deal.dealer,
    dealt: true,
    draw: { options: [], winner: game, disputed: false },
    cast: sat,
    names: sat.map((c) => (c === null ? null : cast[c]!.name)),
    levels: seatLevels(game, seats, sat, cast),
    // Its own, not the table's next: a paused game keeps the rules it was dealt by.
    rules: isRulesEntry(deal.actions[0]) ? deal.actions[0].set : {},
    over: false,
    winners: null,
    lastDealer: null,
  };
  room.games = [g];
  room.phase = 'playing';
  room.version += 1;
  await store.put(room);
  // Never the second splice's leftovers on top of the first's: a resumed
  // save, a deal link and a Replay all reuse game number 0, and the store
  // has no way to overwrite an already-logged index (docs/plans/02-unify.md).
  store.resetLog(LOCAL, 0);
  for (const [index, { seat, action }] of pairs.entries()) {
    await store.append(LOCAL, 0, { index, seat, action }, 0);
  }
}

/**
 * `staged`: a table drawn for show (a staged address, or the splash's backdrop), dealt at once and never reading or
 * writing this browser's saves, so it can't disturb a game being played in another tab.
 */
export function useLocalRoom(game: GameKey | null, staged: boolean = STAGE !== null, resumeNow = false): RoomController & LocalRoomExtra {
  const store = useRef(memoryStore());
  const tokenRef = useRef<string | null>(null);
  const logGameRef = useRef<number | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [log, setLog] = useState<readonly LoggedAction[]>([]);
  const [logGame, setLogGame] = useState<number | null>(null);
  const [me, setMe] = useState<RoomSeat | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [assisted, setAssisted] = useState(false);
  const [paused, setPaused] = useState<PausedGame | null>(null);
  const waiting = useRef<Saved | null>(null);

  const refresh = useCallback(async () => {
    if (!tokenRef.current) return;
    try {
      const res = await pollRoom(store.current, browserIds, Date.now(), LOCAL, { token: tokenRef.current });
      setRoom(res.room);
      const latest = res.room.games.length - 1;
      if (latest >= 0) {
        logGameRef.current = latest;
        setLogGame(latest);
      }
      setLog(res.actions);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'the table broke');
    }
  }, []);

  // Bootstrap once: create the room, then either go back to the hand this tab
  // was in, open the deal a `?seed=` link named, or leave it gameless at
  // seating, an unfinished game waiting beside it. Runs
  // exactly once per page load, since `game` never changes under a mounted
  // page (switching games is a navigation).
  //
  // What it builds from (the save, the kept cast, a deal link) is this
  // browser's own storage, written by earlier versions of the app as much
  // as this one. If any of it can't be built (CLAUDE.md rule 9), the table
  // must not sit at "Setting up the table…" on every reload for ever: it
  // drops the save and the kept cast and opens a fresh table instead, and
  // says so in the console.
  useEffect(() => {
    if (!game) return;
    let cancelled = false;
    const build = async (fromStorage: boolean) => {
      // A staged scene (stage.ts, the review page's frames) is dealt straight away, as a deal link is, and neither
      // reads nor writes this browser's saves: it must never disturb a game being played in another tab.
      const urlSeed = staged ? 1 : fromStorage ? seedFromUrl() : null;
      // Up to a step: of the seed's game as Easy plays it, or of the reference match, by its own rules.
      const step = staged || !fromStorage ? null : stepFromUrl();
      const match = step === null || urlSeed !== null ? undefined : GAME_UI[game].backdrop;
      const matchRules = isRulesEntry(match?.actions[0]) ? match.actions[0].set : {};
      const asked = staged ? stagedRules() : match ? matchRules : askedRules(game);
      // A deal somebody sends is played as they sent it; only a table of your own starts with your house rules.
      const own = staged || match ? asked : startingRules(game);
      const linkedRules = rulesToDeal(game, asked);
      const linked = match ? { seed: match.seed, dealer: match.dealer, actions: match.actions.slice(0, step!) } : urlSeed !== null ? { seed: urlSeed, dealer: firstDealer(seatsFor(game, asked)), actions: linkedRules ? [linkedRules as unknown] : [] } : null;
      if (linked && !match && step !== null) linked.actions = await (await import('./playedTo')).playedTo(game, linked, step);
      const unfinished = linked || !fromStorage ? null : resumable(game);
      // Back to the hand at once, or left on the table to be resumed.
      const back = resumeNow || wasPlaying(game);
      const saved = unfinished && back && !givesWay(unfinished.actions, rulesToDeal(game, own)) ? unfinished : null;

      // Your own AIs, if this browser has met them before.
      const kept = fromStorage && !staged ? loadCast() : null;
      const created = await createRoom(store.current, browserIds, Date.now(), { game, name: 'You', ...(kept ? { cast: kept } : {}), rules: own });
      if (cancelled) return;
      // A local room only ever seats one human, so which real seat is yours
      // carries no fairness question the way it does for people sharing a
      // real table — but it must still be the *same* seat every time this
      // exact game is shown, resumed or not, or a reload can silently swap
      // you into another seat's hand mid-hand. `createRoom` draws a fresh
      // random arrangement on every mount (there being no server to hold
      // one steady), so pin it here instead — to the one value (out of many
      // that would do) that also happens to seat you at real seat 0 for
      // every game's seat count, so solo keeps seating you exactly where it
      // always has.
      const room = await store.current.get(LOCAL);
      if (room) {
        room.arrangement = ARRANGEMENT;
        const levels = kept || !fromStorage || staged ? null : oldLevels();
        if (levels) room.cast = castOf(room).map((m, i) => ({ ...m, level: levels[i] ?? m.level }));
        room.version += 1;
        await store.current.put(room);
      }

      if (linked) {
        await seedLocalGame(store.current, game, linked);
        setAssisted(true);
        // Drop ?seed= so a reload resumes the deal instead of restarting it.
        if (location.search && !staged) history.replaceState(null, '', location.pathname);
      } else if (saved) {
        await seedLocalGame(store.current, game, saved);
      }
      if (cancelled) return;
      // A side feature (rule 9): a save that can't be shown is no reason not to set the table.
      try {
        const shown = unfinished && !saved && room ? pausedGame(game, unfinished, castOf(room)) : null;
        waiting.current = shown && unfinished;
        setPaused(shown);
      } catch (err) {
        console.error('tiny-deal: the unfinished game would not be shown', err);
      }
      // Only once the room is whole is it yours to read: a half-built one is thrown away below.
      tokenRef.current = created.token;
      setMe({ room: LOCAL, you: created.you, token: created.token, name: 'You' });
      await refresh();
      if (!cancelled) setReady(true);
    };
    void (async () => {
      try {
        await build(true);
      } catch (err) {
        console.error('tiny-deal: the saved table would not set up, so this is a fresh one', err);
        STORES[game].clear();
        store.current = memoryStore();
        tokenRef.current = null;
        try {
          await build(false);
        } catch (again) {
          console.error('tiny-deal: the table would not set up', again);
          if (!cancelled) setError(again instanceof Error ? `The table would not set up: ${again.message}` : 'The table would not set up.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game]);

  // The sweep runs on every read; nothing here polls a network, but the
  // resolve window still needs a timer to tick against, the same one poll
  // arriving repeatedly would give a networked room. Game over has none:
  // alone, the podium stands until you tap (Rematch, or back to the game's
  // screen), since nobody else is waiting to move on.
  useEffect(() => {
    if (!room || room.resolveIn === null) return;
    const id = window.setInterval(() => void refresh(), 250);
    return () => window.clearInterval(id);
  }, [room, refresh]);

  // Persist the latest game to its own save: mid-hand, so a reload resumes
  // it; cleared once it is over (finished or stopped) — nothing left to
  // play, so nothing to resume (docs/plans/02-unify.md). The save is the
  // game's being played, not the page's: the table may have chosen another
  // game at seating, and filing that one under the page's game made a
  // reload replay it as the wrong game and throw it away.
  useEffect(() => {
    if (!game || !room || staged || movedOut) return;
    const latest = room.games[room.games.length - 1];
    // A game of AIs you only watched is nobody's to resume, and must not replace the one that is.
    if (!latest || logGame !== latest.number || !latest.seats.includes(room.you)) return;
    const store = STORES[latest.game];
    if (latest.over) {
      store.clear();
      notePlaying(null);
    } else {
      notePlaying(latest.game);
      // Not dealt yet, its log is empty: the rules it was drawn by are kept as the entry it will open with.
      const entry = log.length === 0 ? rulesToDeal(latest.game, rulesDrawn(latest)) : null;
      store.save({ seed: latest.seed, dealer: latest.dealer, actions: entry ? [entry] : log.map((a) => a.action), difficulty: 'medium', levels: [...latest.levels], tally: store.emptyTally(), ...(latest.dealt ? {} : { undealt: true }) });
    }
  }, [game, room, log, logGame, staged]);

  // The cast as it stands, for the next time this browser opens a table.
  const castNow = room ? JSON.stringify(room.cast) : null;
  useEffect(() => {
    if (room && !staged) saveCast(room.cast);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [castNow]);

  // Several moves are one to whoever is looking: only what the last leaves is drawn.
  const moves = useCallback(async (...all: [TableMove, ...TableMove[]]) => {
    if (!tokenRef.current) return;
    try {
      let view = await moveRoom(store.current, browserIds, Date.now(), LOCAL, { token: tokenRef.current, ...all[0] });
      for (const m of all.slice(1)) view = await moveRoom(store.current, browserIds, Date.now(), LOCAL, { token: tokenRef.current, ...m });
      const latest = view.games.length - 1;
      // Fetch the new game's log before committing any state: `logGame` and
      // `log` must change together, in one render, or a game mounted in
      // between (keyed on `logGame` matching) can read the *previous*
      // game's stale log against its own fresh seed and crash trying to
      // replay it (docs/plans/02-unify.md).
      const newLog = latest >= 0 ? await store.current.list(LOCAL, latest, 0) : [];
      setRoom(view);
      if (latest >= 0) {
        logGameRef.current = latest;
        setLogGame(latest);
        setLog(newLog);
      }
      setAssisted(false); // any move through the normal ballot deals a fresh, unassisted game
      // Alone, the table's rules are yours, and stay set the next time (myRules.ts).
      if (all.some((m) => m.type === 'rule') && !staged) saveMyRules(view.statusQuo, rulesOf(view.statusQuo, view.rules));
      // Dealt over: the unfinished game is thrown away, on purpose (*Play now*).
      if (view.phase === 'playing' && view.games[latest]?.seats.includes(view.you)) {
        waiting.current = null;
        setPaused(null);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'the table broke');
    }
  }, [staged]);
  const move = useCallback((m: TableMove) => moves(m), [moves]);
  const rematch = useCallback(() => moves({ type: 'onward', onward: true }, { type: 'ready', ready: true }), [moves]);
  const resume = useCallback(async () => {
    const saved = waiting.current;
    if (!saved || !game) return;
    waiting.current = null;
    try {
      await seedLocalGame(store.current, game, saved);
      await refresh();
    } catch (err) {
      console.error('tiny-deal: the unfinished game would not be resumed', err);
      setError('That game could not be picked up. Play now starts a new one.');
    }
    setPaused(null);
  }, [game, refresh]);

  const append = useCallback(async (seat: number, action: unknown, index: number, gameNumber: number, by?: Algorithm): Promise<boolean> => {
    if (!tokenRef.current) return false;
    try {
      await appendAction(store.current, browserIds, Date.now(), LOCAL, { token: tokenRef.current, game: gameNumber, index, seat, action, by });
      if (gameNumber === logGameRef.current) setLog(await store.current.list(LOCAL, gameNumber, 0));
      return true;
    } catch (err) {
      if (err instanceof RoomError && err.status === 409) return false; // lost a race — with the AI runner, at most
      setError(err instanceof Error ? err.message : 'the table broke');
      return false;
    }
  }, []);

  return useMemo<RoomController & LocalRoomExtra>(() => {
    const extra = { paused, resume, rematch };
    if (!game) return { ...NOTHING, assisted: false, ...extra };
    return { room, log, logGame, logReady: ready, moved: null, me, error, gone: false, move, append, assisted, ...extra };
  }, [game, room, log, logGame, ready, me, error, move, append, assisted, paused, resume, rematch]);
}
