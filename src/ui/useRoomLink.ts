// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The one branch every game's controller gains for multiplayer.
 *
 * Solo, a controller applies an action and that is the end of it. In a room it
 * does the same — optimistically, so a card leaves your hand the moment you
 * play it — and this hook makes the room agree:
 *
 * - our own actions (and the AI seats this browser runs) are sent at the index
 *   they were chosen for;
 * - everyone else's are applied as they arrive, one at a time and only while
 *   the table is idle, through the controller's own `apply`, so they animate
 *   exactly like local ones;
 * - if someone else won an index we had already played, the log is the truth:
 *   the game is rebuilt from it without animation;
 * - the first hand waits for the Dealer to deal it (a table move, not a log
 *   action), and an unattended Dealer's deal is sent by the runner — the
 *   Dealer's browser, or the next present player's after it;
 * - when the game is over, it says who won and who dealt last, in real seats.
 *
 * The controller's game is rotated so this browser's seat is 0, which is why
 * `me` appears here and nowhere in the tables. The decisions are in
 * `src/rooms/sync.ts`; this is the timing around them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { isRulesEntry } from '../engine/houseRules';
import type { GameSpec } from '../engine/spec';
import type { Algorithm, GameView, LoggedAction } from '../rooms/protocol';
import { reconcile, shouldPlay } from '../rooms/sync';
import { rulesDrawn, rulesToDeal } from './dealRules';
import type { Dealing } from './games';
import type { RoomController } from './useRoom';
import { DEFAULT_LEVEL, type Level } from '../ai/types';
import { useBackdrop } from './stage';

/** What a controller is given when its game is being played in a room. */
/**
 * The level the AI in `local` plays at (plan 12b): controllers number seats
 * from yours, so turn it back to the real table's seat first. Medium for a
 * game from before levels.
 */
export function seatLevel(net: RoomSeatContext, local: number): Level {
  const n = net.game.seats.length;
  return net.game.levels?.[(local + net.me) % n] ?? DEFAULT_LEVEL;
}

export interface RoomSeatContext {
  room: RoomController;
  /** The game this table is playing: its seed, first dealer and seating. */
  game: GameView;
  /** Your seat in that game, at the real table. The controller turns it to 0. */
  me: number;
  /** Leave for the solo game. What "new game" means once you are in a room. */
  leave(): void;
  /** True for a table only you can reach — solo, as a local room
   *  (docs/plans/02-unify.md). Gates recording (a local table records
   *  itself client-side; a real one already has) and the invite affordance
   *  (a local table's "invite" promotes it to a real one first). */
  local: boolean;
  /** Local only: this exact deal has been seen before (a deal link) —
   *  docs/records.md. */
  assisted: boolean;
  /**
   * Watching, not playing: `me` is the seat watched (an AI's, its hand shown), which this browser moves only when it
   * runs the AIs for a table nobody present is playing at (sync.ts, watcherRunner).
   */
  watching?: boolean;
  /**
   * A set hand (the daily moonshot: docs/daily.md). `worker` answers for its AIs, from the whole table and with no clock,
   * so every device plays the same hand; their levels are nobody's to change, and nothing is recorded. `held`: the hand
   * hasn't begun, or is decided, and no AI moves.
   */
  puzzle?: { readonly worker: () => Worker; readonly held: boolean };
  /** A match played back (MatchTable.tsx): every move there is has been seen, and the table is still. */
  onShown?(): void;
}

/** The people playing this game: those whose votes end it. An AI covers for one who has lapsed. */
export const peopleIn = (net: RoomSeatContext) => net.room.room?.people.filter((p) => net.game.seats.includes(p.id) && p.role !== 'lapsed') ?? [];

export interface RoomLinkOptions<S, A> {
  net: RoomSeatContext | null;
  /** The controller's spec: rotated to `me` in a room. */
  spec: GameSpec<S, A>;
  /** Who deals and who won, read off `game` in local seats. */
  rules: Dealing<S>;
  game: S;
  /** True when nothing is animating, so a remote action may be shown now. */
  ready: boolean;
  over: boolean;
  /** Apply one action with the table's usual animation. */
  apply(action: A): void;
  /** Replace the game outright, with no animation, after the log overruled us. */
  jump(game: S): void;
  /** How long an unattended Dealer's seat waits before this browser deals the first hand for it. */
  dealDelay: number;
  /** How long an AI would take over the move due now: how long a game played back (the TV page) waits before each. */
  pace: number;
}

export interface RoomLink<A> {
  online: boolean;
  /**
   * Call just before applying an action locally, with the local seat it is
   * for. Solo, it does nothing. In a room, it queues the action to be sent.
   * `by` is the AI algorithm that chose it, when an AI did (plan 17).
   */
  note(action: A, localSeat: number, by?: Algorithm): void;
  /** Whether this browser moves `localSeat` now. Solo: every seat but yours. */
  runs(localSeat: number): boolean;
  /**
   * The log holds something the local game has not shown yet. While it does,
   * the local game is stale, so nobody here — you or the AI — may move.
   */
  behind: boolean;
  /**
   * A room's first hand has not been dealt: the table is waiting on the
   * Dealer (the state's own dealer) to tap Deal. Nothing dealt may be shown
   * until it clears. Always false solo, where Ready is Deal.
   */
  awaitingDeal: boolean;
  /** Deal the first hand. Only the Dealer's screen offers it; an unattended Dealer's is sent by the runner. */
  deal(): void;
}

const RETRY_MS = 2000;

/**
 * Rebuild the local game from the room's log. A log the rules no longer allow
 * all of (a game in progress when a rule changed: Hearts went from ten hands
 * to four mid-game, 2026-10-03) is played as far as it still goes, so the
 * game simply ends there rather than the table failing to load, again, on
 * every reload, until the room expires.
 */
export function gameFromLog<S, A>(spec: GameSpec<S, A>, seed: number, dealer: number, log: readonly LoggedAction[]): S {
  const actions = log.map((e) => e.action as A);
  try {
    return spec.replay({ seed, dealer, actions });
  } catch (err) {
    for (let n = actions.length - 1; n >= 0; n--) {
      try {
        return spec.replay({ seed, dealer, actions: actions.slice(0, n) });
      } catch {
        // shorter still
      }
    }
    throw err;
  }
}

export function useRoomLink<S, A>({ net, spec, rules, game, ready, over, apply, jump, dealDelay, pace }: RoomLinkOptions<S, A>): RoomLink<A> {
  const room = net?.room ?? null;
  const me = net?.me ?? 0;
  const played = net?.game ?? null;
  // The room's log is the latest game's; it is ours only while that is this game.
  const log = room && played && room.logGame === played.number ? room.log : undefined;
  const local = useMemo(() => (net ? spec.record(game).actions : []), [net, spec, game]);
  const state = useMemo(() => (net && log ? reconcile(local, log) : ({ kind: 'settled' } as const)), [net, log, local]);

  /** The real seat each of our unsent actions is for, and the AI algorithm that chose it, by log index. */
  const seatAt = useRef(new Map<number, { seat: number; by?: Algorithm }>());
  const sending = useRef<number | null>(null);
  const [retry, setRetry] = useState(0);

  const note = useCallback(
    (_action: A, localSeat: number, by?: Algorithm) => {
      if (!net) return;
      seatAt.current.set(local.length, { seat: (localSeat + me) % spec.seats, by });
    },
    [net, local.length, me, spec.seats],
  );

  // Behind a game's home every move is the log's, already there: each waits a beat, so the match goes at about one
  // move a second, the flight's 320ms included (the owner, 2026-12-20; once an AI's own beat, 2026-10-26). A game
  // played back to be watched goes at the table's own pace instead, as if AIs played every seat.
  const backdrop = useBackdrop();
  const beat = !backdrop ? 0 : net?.watching ? pace : 680;

  useEffect(() => {
    if (!net || !room || !log || !played) return;
    // The rules a game opens with are taken at once, before its deal is shown: nothing has been played to wait for.
    if (state.kind === 'apply' && state.index === 0 && isRulesEntry(log[0]!.action)) {
      apply(log[0]!.action as A);
      return;
    }
    if (state.kind === 'apply' && ready && !over && beat > 0) {
      const action = log[state.index]!.action as A;
      const t = window.setTimeout(() => apply(action), beat);
      return () => window.clearTimeout(t);
    }
    if (state.kind === 'jump') {
      seatAt.current.clear();
      sending.current = null;
      jump(gameFromLog(spec, played.seed, played.dealer, log));
    } else if (state.kind === 'apply' && ready && !over) {
      // (Over already: whatever the log holds past the end is not this game's to show.)
      apply(log[state.index]!.action as A);
    } else if (state.kind === 'send' && sending.current !== state.index) {
      const index = state.index;
      sending.current = index;
      const { seat, by } = seatAt.current.get(index) ?? { seat: me };
      void room.append(seat, local[index], index, played.number, by).then((ok) => {
        if (sending.current !== index) return;
        sending.current = null;
        if (ok) seatAt.current.delete(index);
        // Not ok and not a lost race (that shows up as a jump on the next
        // poll): offline, or throttled. Try again shortly.
        else window.setTimeout(() => setRetry((n) => n + 1), RETRY_MS);
      });
    }
  }, [net, room, log, played, state, ready, over, local, spec, me, apply, jump, retry, beat]);

  const shown = state.kind === 'settled' && ready && local.length > 0;
  const onShown = net?.onShown;
  useEffect(() => {
    if (shown) onShown?.();
  }, [shown, onShown]);

  // Tell the table this game is over, so it goes back to seating: who won,
  // and who dealt the last hand, so the winner can deal the next game first.
  // As real seats, since that is what the server seats people by. Every
  // browser says so and the server keeps the first; they all agree. Only
  // once the table is still, so the last trick is seen before seating.
  const reported = useRef<number | null>(null);
  useEffect(() => {
    // Settled, or over with the log running past the end (see gameFromLog): either way, done.
    const done = state.kind === 'settled' || state.kind === 'apply';
    if (!net || !room || !played || !over || !ready || !done || reported.current === played.number) return;
    reported.current = played.number;
    const real = (local: number) => (local + me) % spec.seats;
    void room.move({ type: 'over', game: played.number, winners: rules.winners(game).map(real), lastDealer: real(rules.dealer(game)) });
  }, [net, room, played, over, ready, state.kind, rules, game, me, spec.seats]);

  // A hand is over: tell a real room, so it records the game so far
  // (docs/records.md rule 6). A local table records itself (GameShell).
  // Every browser says so, once per hand, and the room's record only ever
  // carries on, so the reports agree. Between hands the table holds still
  // until the next deal, so this fires once for each.
  const between = rules.nextDealer(game) !== null;
  const handsReported = useRef<string | null>(null);
  useEffect(() => {
    if (!net || net.local || !room || !played || !between || over) return;
    const key = `${played.number}:${local.length}`;
    if (handsReported.current === key) return;
    handsReported.current = key;
    void room.move({ type: 'hand', game: played.number });
  }, [net, room, played, between, over, local.length]);

  // The AI seats are run by the Dealer's browser, so the job rotates with the deal.
  const handDealer = (rules.dealer(game) + me) % spec.seats;
  const runs = useCallback(
    (localSeat: number) => {
      if (!net || !played) return localSeat !== 0;
      const view = room?.room;
      const seat = (localSeat + me) % spec.seats;
      return !!view && (seat !== me || !!net.watching) && shouldPlay(view, played, room?.me?.you ?? null, seat, handDealer);
    },
    [net, played, room?.room, room?.me?.you, me, spec.seats, handDealer],
  );

  // The first hand waits for the Dealer's tap (docs/flows.md: the Dealer).
  // Tapping it here counts at once; anything already in the log means someone
  // dealt, whatever the table's view has caught up with.
  const [requested, setRequested] = useState(false);
  // House rules in the log and not yet in the local game: still nothing to show, until they are (houseRules.ts).
  const rulesDue = local.length === 0 && isRulesEntry(log?.[0]?.action);
  const awaitingDeal = !!net && !!played && (rulesDue || (!played.dealt && !requested && local.length === 0 && (log?.length ?? 0) === 0));
  const firstDealer = rules.dealer(game);
  /** The game this browser has dealt by house rules, and has yet to tell the room is dealt. */
  const owesDeal = useRef<number | null>(null);
  const deal = useCallback(() => {
    if (!net || !played) return;
    setRequested(true);
    const entry = rulesToDeal(played.game, rulesDrawn(played));
    if (!entry || rulesDue) return void net.room.move({ type: 'deal', game: played.number });
    // The rules go into the log first, as the Dealer's, and the deal is told only once they are there: nobody may
    // see a game dealt and take it for today's rules.
    owesDeal.current = played.number;
    note(entry as A, firstDealer);
    apply(entry as A);
  }, [net, played, rulesDue, note, firstDealer, apply]);
  // Rules this browser put to the room that will never land: the Dealer came back, or someone took the seat it was
  // dealing for, before they did; or the room was dealt without them. Let go of them, and of anything
  // played on them here since, and follow the table.
  const stranded =
    !!net && !!played && log?.length === 0 && isRulesEntry(local[0]) && (played.dealt || !((firstDealer === 0 && !net.watching) || runs(firstDealer)));
  useEffect(() => {
    if (!stranded) return;
    owesDeal.current = null;
    sending.current = null;
    seatAt.current.clear();
    setRequested(false);
    jump(gameFromLog(spec, played!.seed, played!.dealer, []));
  }, [stranded, spec, played, jump]);
  const logged = (log?.length ?? 0) > 0;
  useEffect(() => {
    if (!net || !played || !logged || owesDeal.current !== played.number) return;
    owesDeal.current = null;
    void net.room.move({ type: 'deal', game: played.number });
  }, [net, played, logged]);
  const dealRef = useRef(deal);
  dealRef.current = deal;

  // An AI Dealer, or one who has been lost, is dealt for by the runner, after a beat.
  const coverDeal = awaitingDeal && runs(firstDealer);
  useEffect(() => {
    if (!coverDeal) return;
    const id = window.setTimeout(() => dealRef.current(), dealDelay);
    return () => window.clearTimeout(id);
  }, [coverDeal, dealDelay]);

  return { online: net !== null, note, runs, behind: state.kind === 'apply' || state.kind === 'jump', awaitingDeal, deal };
}
