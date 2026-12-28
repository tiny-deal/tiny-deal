// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The pieces of a game's controller that turned out to be identical in all
 * four, once German Whist, Euchre, Ninety-Nine and Hearts sat side by side
 * (docs/plans/04-controller-toolkit.md, the games-as-mods toolkit's second
 * step). Each is small and independent, and takes what it needs rather than
 * a whole controller's state, because they get called at different points
 * as a controller builds itself: `useRoomLink` needs `game`, `jump` and
 * `apply` to exist first, and these come after it.
 *
 * Deliberately **not** here: the `apply` reducer (a trick's linger, then
 * sweep, then whatever a game's own pacing adds — German Whist's draw,
 * Hearts' pass resolution) and the effect that drives the AI. Both differ
 * for real between games, and both are `useEffect`/`useCallback` bodies
 * where `npm run lint`'s exhaustive-deps rule is the thing actually keeping
 * them correct — wrapping them in a forced shared shape would either lose
 * that check or bend to fit a difference that shouldn't be forced flat.
 * Every game still writes these by hand, from a working one to copy.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dealing } from './games';
import type { RoomLink } from './useRoomLink';

export interface Stamped<Ev> {
  seq: number;
  event: Ev;
}

/** Table events, paced: `emit` stamps one for the table to animate, `later`
 *  and `clearTimers` are the timeline a game's own `apply` reducer and deal
 *  animation run on. */
export function useEventTimeline<Ev>() {
  const seq = useRef(0);
  const [event, setEvent] = useState<Stamped<Ev> | null>(null);
  const timers = useRef<number[]>([]);
  const emit = useCallback((e: Ev) => setEvent({ seq: ++seq.current, event: e }), []);
  const later = useCallback((ms: number, fn: () => void) => {
    timers.current.push(window.setTimeout(fn, ms));
  }, []);
  const clearTimers = useCallback(() => {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
  }, []);
  return { event, emit, later, clearTimers };
}

/**
 * Who the table is waiting on to deal, and the effect that shows the
 * opening deal the moment there's one to show: straight away once this
 * browser's own seat holds it, or once the Dealer has dealt in a room.
 * Works unchanged for a game that deals only once (German Whist): its
 * `nextDealer` always answers null, so `toDeal` is only ever the room's
 * first-hand wait, never a mid-lifetime one.
 */
export function useDealGate<State>(
  game: State,
  rules: Dealing<State>,
  link: Pick<RoomLink<unknown>, 'awaitingDeal' | 'behind'>,
  settled: boolean,
  dealShown: boolean,
  setDealShown: (shown: boolean) => void,
  startDealAnim: (dealer: number) => void,
): { toDeal: number | null; still: boolean } {
  useEffect(() => {
    if (dealShown || link.awaitingDeal) return;
    setDealShown(true);
    startDealAnim(rules.dealer(game));
    // The effect fires once a deal is owed, not on every render; `game`,
    // `rules` and `setDealShown` are stable enough here that re-running on
    // their identity would only refire an animation already shown.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealShown, link.awaitingDeal, startDealAnim]);

  const still = settled && dealShown && !link.behind;
  const toDeal = link.awaitingDeal ? rules.dealer(game) : still ? rules.nextDealer(game) : null;
  return { toDeal, still };
}

/**
 * An AI dealer — or one who has been lost — deals the next hand by itself,
 * after a beat to read the hand by. Only for a game that deals more than
 * once in its lifetime (Euchre, Ninety-Nine, Hearts today); German Whist
 * has nothing to call this for, and a room's own first-hand wait is
 * `useRoomLink`'s job, not this one's.
 */
export function useAutoRedeal(toDeal: number | null, awaitingDeal: boolean, runs: (seat: number) => boolean, dealBeat: number, onRedeal: () => void): void {
  // `runs` never answers yes for your own chair, unless you are watching it and run the AIs (sync.ts, watcherRunner).
  const aiDeals = toDeal !== null && !awaitingDeal && runs(toDeal);
  useEffect(() => {
    if (!aiDeals) return;
    const id = window.setTimeout(onRedeal, dealBeat);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiDeals, dealBeat]);
}

/**
 * The room overruled us: show its game as it stands, no flights. Byte-
 * identical in all four controllers today, so it moved here rather than
 * staying something a fifth game copies by hand and might copy wrong.
 */
export function useRoomJump<State>(
  clearTimers: () => void,
  setShownTrick: (t: null) => void,
  setAnim: (a: null) => void,
  setThinking: (t: boolean) => void,
  setDealShown: (shown: boolean) => void,
  setGame: (g: State) => void,
): (g: State) => void {
  return useCallback(
    (g: State) => {
      clearTimers();
      setShownTrick(null);
      setAnim(null);
      setThinking(false);
      setDealShown(true);
      setGame(g);
    },
    [clearTimers, setShownTrick, setAnim, setThinking, setDealShown, setGame],
  );
}

/**
 * The AI worker's request seed: this deal's seed, folded with how far into
 * it play has gone, so replaying the same position twice (a room's log
 * catching up, a reload) asks the same question and gets the same answer.
 * `handIndex` is 0 for a game that deals once.
 */
export function pseudoSeed(seed: number, actionsLength: number, handIndex = 0): number {
  return (seed ^ (actionsLength * 2654435761) ^ (handIndex * 40503)) >>> 0;
}
