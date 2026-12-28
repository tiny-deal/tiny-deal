// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A round everyone answers at once (Hearts' pass, Ninety-Nine's bids and premium, both players' Flip in Ocean's
 * Eleven), as the table shows it: a ring on everyone who has yet to choose, going off as each one does.
 *
 * The engine takes the answers one seat at a time, so a choice made early waits in the browser that made it. That
 * browser tells the room only that it has one (`chosen`, rooms/protocol.ts), and everyone else's reads it here. The
 * AIs answer a beat apart from the round's opening, whenever the engine gets to them (trickController.ts has them think
 * then), so they are never what the table waits for.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { GameKey } from '../rooms/protocol';
import { roundOf, type AnyState } from './owed';
import type { RoomSeatContext } from './useRoomLink';

const SAY_AGAIN_MS = 2000;

interface Played extends AnyState {
  actions: readonly unknown[];
}

/** Whether each local seat has still to answer, or null outside such a round. `open`: the table is still, and dealt. */
export function useRound(net: RoomSeatContext, key: GameKey, game: Played, open: boolean, beat: number): readonly boolean[] | null {
  const round = useMemo(() => roundOf(key, game, game.actions.length), [key, game]);
  const from = round?.from ?? null;

  // The AIs' beats, one after another, by the table's own seats: the order they think in. A seat an AI takes over later has had them all.
  const [beats, setBeats] = useState<{ from: number | null; n: number }>({ from: null, n: 0 });
  const seats = net.game.seats.length;
  useEffect(() => {
    if (from === null || !open) return;
    const timers = Array.from({ length: seats }, (_, i) => window.setTimeout(() => setBeats({ from, n: i + 1 }), beat * (i + 1)));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [from, open, beat, seats, net.game.number]);
  const n = beats.from === from ? beats.n : 0;

  const { people } = net.room.room ?? {};
  const { seats: owners, chosen } = net.game;
  return useMemo(() => {
    if (!round) return null;
    let ai = 0;
    const real = owners.map((owner, seat) => {
      const person = owner !== null && people?.find((p) => p.id === owner)?.role !== 'lapsed';
      return person ? chosen?.from === round.from && chosen.seats.includes(seat) : ai++ < n;
    });
    return round.taken.map((taken, local) => !taken && !real[(local + net.me) % owners.length]);
  }, [round, owners, people, chosen, n, net.me]);
}

/** The same with your own choice counted from the moment you make it, though it waits here for the engine. */
export function withMine(owing: readonly boolean[] | null, holds: boolean): readonly boolean[] | null {
  return owing && holds ? owing.map((owes, seat) => seat !== 0 && owes) : owing;
}

/** For a table frozen at a step: everyone whose answer the game hasn't taken. */
export function stillOwing(key: GameKey, game: Played): readonly boolean[] | null {
  return roundOf(key, game, game.actions.length)?.taken.map((taken) => !taken) ?? null;
}

/**
 * Tell the room whether this browser holds your choice for the round being answered. Said again until the room has
 * it right: a choice nobody hears of would run out of time.
 */
export function useSayChosen(net: RoomSeatContext, key: GameKey, game: Played, holds: boolean): void {
  const round = useMemo(() => roundOf(key, game, game.actions.length), [key, game]);
  const { number, chosen } = net.game;
  const from = round && !round.taken[0] && !net.local && !net.watching ? round.from : null;
  const told = chosen?.from === from && chosen !== null && chosen !== undefined && chosen.seats.includes(net.me);
  const say = useRef<() => void>(() => {});
  say.current = () => void net.room.move({ type: 'chosen', game: number, from: from!, chosen: holds });
  const due = from !== null && told !== holds;
  useEffect(() => {
    if (!due) return;
    say.current();
    const t = window.setInterval(() => say.current(), SAY_AGAIN_MS);
    return () => window.clearInterval(t);
  }, [due, from, holds]);
}
