// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Controller for the Oh Sh*t table (docs/plans/20-oh-sht.md): owns the game, drives the AI seats through a
 * worker, paces the table, and emits table events the view animates.
 *
 * Every table is a room (docs/plans/02-unify.md), solo included, so this always opens from `net.game`'s seed and
 * dealer and replays `net.room.log` to get there. Dealing another game, or ending this one, is the room's job (the
 * ballot, and `GameOver`); this hook only plays the one it's given. `trickController.ts` holds the machine every
 * trick game's controller shares.
 *
 * Bids are said out loud, one at a time from the Dealer's left (docs/rules-oh-sht.md), so unlike Hearts' pass or
 * Ninety-Nine's bid there is nothing to choose ahead of your turn: your bid is a number you tap when it is yours.
 */
import { useCallback, useMemo } from 'react';
import { ohShtLevel } from '../../ai/ohSht/agent';
import type { Card } from '../../engine/cards';
import { forbiddenBid, legalBids, legalCards, ohShtView, seatsAt, type Action, type OhShtState, type OhShtTrick, type OhShtView, type Seat, type TrickPlay } from '../../engine/ohSht';
import { rotateOhSht } from '../../engine/rotate';
import type { Timing } from '../motion/Motion';
import { ohShtSpec, type RecordSoFar } from '../games';
import { useTrickController, type TrickRules } from '../trickController';
import type { RoomSeatContext } from '../useRoomLink';

const newWorker = () => new Worker(new URL('./ohShtWorker.ts', import.meta.url), { type: 'module' });

export const YOU: Seat = 0;
/** Each seat's name solo, by where it sits: play goes to your left, round the four across the top. */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'North-west', 3: 'North-east', 4: 'East', 5: 'South-east' };
/** What every label and sentence calls a seat. A room writes its players' names in (see roomNames.ts). */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };
/** Everyone at this table, from you round to your right: four, five or six of them. */
export const seatsOf = (game: OhShtState): readonly Seat[] => seatsAt(game.rules.seats);
/** The others, in the order play goes round from you: left to right across the top of the table. */
export const othersOf = (game: OhShtState): readonly Seat[] => seatsOf(game).slice(1);

export type TableEvent =
  | { kind: 'deal'; dealer: Seat; size: number }
  | { kind: 'bid'; seat: Seat; bid: number }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; plays: readonly TrickPlay[] };

export interface StampedEvent {
  seq: number;
  event: TableEvent;
}

export interface OhShtController {
  game: OhShtState;
  shownTrick: OhShtTrick | null;
  thinking: boolean;
  dealing: boolean;
  /** Nothing is moving: no deal, no trick lingering or sweeping. */
  settled: boolean;
  legal: readonly Card[];
  /** The bids you may make now: 0 to the hand's size, the Dealer's forbidden number left out. Empty unless it is your bid. */
  bids: readonly number[];
  /** The number the Dealer may not bid, when you are the Dealer bidding; null otherwise. */
  forbidden: number | null;
  /** True when you may act right now: bid or play. */
  yourTurn: boolean;
  event: StampedEvent | null;
  /**
   * The seat the table is waiting on to deal, once it is still: a room's first hand before anyone has dealt it, or
   * the next hand once one is over. Null otherwise. When it is you, `deal` deals; an AI dealer deals by itself after
   * `timing.dealBeat`.
   */
  toDeal: Seat | null;
  /** Nothing has been dealt yet: show no hands and no backs. */
  undealt: boolean;
  bid(n: number): void;
  play(card: Card): void;
  /** You deal: the first hand of a room game, or the next hand. Only when `toDeal` is you. */
  deal(): void;
  /** Set between hands and once the game is over: what a local table sends to the archive. */
  record?: RecordSoFar<Action>;
}

/** How long a deal of `size` to each seat of `seats` takes to show: every card's flight, your hand turning over, the trump turned. */
export function dealMs(t: Timing, size: number, seats: number): number {
  return seats * size * t.dealStep + t.deal + t.settle + size * t.revealStep + TRUMP_TURN_MS + 360;
}
/** The turned card: a beat after the last card lands, and the time it takes to turn. */
export const TRUMP_TURN_MS = 600;

const RULES: TrickRules<OhShtState, Action, TableEvent, OhShtTrick, OhShtView> = {
  key: 'oh-sht',
  spec: ohShtSpec,
  rotate: rotateOhSht,
  newWorker,
  dealtAtStart: (g) => g.actions.length > 0,
  deal: (dealer, g, t) => ({ event: { kind: 'deal', dealer: dealer as Seat, size: g.size }, ms: dealMs(t, g.size, g.rules.seats) }),
  acting: (g) => g.phase === 'bid' || g.phase === 'play',
  view: (g, seat) => ohShtView(g, seat as Seat),
  easy: (view, rng) => ohShtLevel('easy').act(view, rng),
  aiDelay: (g, t) => (g.phase === 'play' ? t.aiPlay : t.aiBid),
  said(_prev, _next, action, seat, { emit }) {
    if (action.type === 'bid') emit({ kind: 'bid', seat: seat as Seat, bid: action.bid });
    else if (action.type === 'play') emit({ kind: 'play', seat: seat as Seat, card: action.card });
  },
  sweep: (trick, _prev, { emit }) => emit({ kind: 'sweep', winner: trick.winner, plays: trick.plays }),
};

export function useOhSht(timing: Timing, net: RoomSeatContext): OhShtController {
  const c = useTrickController(RULES, timing, net);
  const { game, still, mine } = c;

  const legal = useMemo(() => legalCards(game, YOU), [game]);
  const bids = useMemo(() => legalBids(game, YOU), [game]);
  const yourTurn = game.turn === YOU && still && RULES.acting(game);

  const bid = useCallback(
    (n: number) => {
      if (!yourTurn || game.phase !== 'bid' || !bids.includes(n)) return;
      mine({ type: 'bid', bid: n });
    },
    [yourTurn, game.phase, bids, mine],
  );
  const play = useCallback(
    (card: Card) => {
      if (!yourTurn || game.phase !== 'play' || !legal.includes(card)) return;
      mine({ type: 'play', card });
    },
    [yourTurn, game.phase, legal, mine],
  );

  return {
    game,
    shownTrick: c.shownTrick,
    thinking: c.thinking,
    dealing: c.anim === 'deal',
    settled: c.settled,
    legal,
    bids,
    forbidden: game.turn === YOU && game.phase === 'bid' ? forbiddenBid(game) : null,
    yourTurn,
    event: c.event,
    toDeal: c.toDeal as Seat | null,
    undealt: !c.dealShown,
    bid,
    play,
    deal: c.deal,
    record: c.record,
  };
}
