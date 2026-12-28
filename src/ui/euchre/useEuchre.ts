// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Controller for the Euchre table: owns the game, drives the three AI seats
 * through a worker, paces the table, and emits table events the view
 * animates.
 *
 * Every table is a room now (docs/plans/02-unify.md), solo included, so this
 * always opens from `net.game`'s seed and dealer and replays `net.room.log`
 * to get there. Dealing another game, or ending this one, is the room's job
 * (the ballot, and `GameOver`); this hook only plays the one it's given.
 *
 * The machine every trick game shares (the deal, a trick's linger and sweep,
 * the AI seats, the room) is `trickController.ts`; this is what is Euchre's.
 */
import { useCallback, useMemo } from 'react';
import { easyAgent } from '../../ai/euchre/agent';
import { cardName, SUIT_SYMBOL, type Card } from '../../engine/cards';
import { euchreView, legalCards, type Action, type EuchreState, type EuchreTrick, type EuchreView, type Seat, type TrickPlay } from '../../engine/euchre';
import { rotateEuchre } from '../../engine/rotate';
import type { Timing } from '../motion/Motion';
import { euchreSpec, type RecordSoFar } from '../games';
import { useTrickController, type TrickRules } from '../trickController';
import type { RoomSeatContext } from '../useRoomLink';

const newWorker = () => new Worker(new URL('./euchreWorker.ts', import.meta.url), { type: 'module' });

export const YOU: Seat = 0;
/** Each seat's name solo, by where it sits. */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'Partner', 3: 'East' };
/** What every label and sentence calls a seat. A room writes its players' names in (see roomNames.ts). */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };

export type TableEvent =
  /**
   * A bid, and what it does to the kitty on offer at the Dealer's place.
   * One event, not three: two events emitted in one move reach the table as
   * the last alone, and the bid's flight would be lost.
   */
  | {
      kind: 'bid';
      seat: Seat;
      text: string;
      /** Ordered up: the upcard goes into this Dealer's hand, and the rest of the kitty home to the edge. */
      pickUp?: Seat;
      /** Trump settled without the upcard: the kitty, upcard and all, goes home to the edge. */
      home?: Seat;
    }
  | { kind: 'discard'; seat: Seat; card: Card | null }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; plays: readonly TrickPlay[] }
  | { kind: 'deal'; dealer: Seat };

export interface StampedEvent {
  seq: number;
  event: TableEvent;
}

export interface EuchreController {
  game: EuchreState;
  shownTrick: EuchreTrick | null;
  thinking: boolean;
  /** Your hand is being dealt (cards fly in); render it hidden meanwhile. */
  dealing: boolean;
  legal: readonly Card[];
  /** True when the human may act right now (bid, discard or play). */
  yourTurn: boolean;
  event: StampedEvent | null;
  /**
   * The seat the table is waiting on to deal, once it is still: a room's
   * first hand before anyone has dealt it, or the next hand once one is
   * over. Null otherwise. When it is you, `deal` deals; an AI dealer deals by
   * itself after `timing.dealBeat`.
   */
  toDeal: Seat | null;
  /** Nothing has been dealt yet: show no hands, no backs, no upcard. */
  undealt: boolean;
  act(action: Action): void;
  play(card: Card): void;
  /** You deal: the first hand of a room game, or the next hand. Only when `toDeal` is you. */
  deal(): void;
  /** Set once the game is over: what a local table sends to the archive. */
  record?: RecordSoFar<Action>;
}

function bidText(prev: EuchreState, action: Action): string {
  const isDealer = prev.turn === prev.dealer;
  switch (action.type) {
    case 'pass':
      return 'Pass';
    case 'orderUp':
      return `${isDealer ? 'Pick it up' : 'Order it up'}${action.alone ? ' · loner' : ''}`;
    case 'call':
      return `${SUIT_SYMBOL[action.suit]} trump${action.alone ? ' · loner' : ''}`;
    default:
      return '';
  }
}

const RULES: TrickRules<EuchreState, Action, TableEvent, EuchreTrick, EuchreView, 'layDown'> = {
  key: 'euchre',
  spec: euchreSpec,
  rotate: rotateEuchre,
  newWorker,
  dealtAtStart: (g) => !(g.phase === 'bid1' && g.bids.length === 0),
  deal: (dealer, _g, t) => ({ event: { kind: 'deal', dealer: dealer as Seat }, ms: 20 * t.dealStep + t.deal + t.settle + 5 * t.revealStep + 360 }),
  acting: (g) => ['bid1', 'bid2', 'discard', 'play'].includes(g.phase),
  view: (g, seat) => euchreView(g, seat as Seat),
  easy: (view, rng) => easyAgent.act(view, rng),
  aiDelay: (g, t) => (g.phase === 'play' ? t.aiPlay : g.phase === 'discard' ? Math.round(t.aiPlay * 0.6) : t.aiBid),
  said(prev, next, action, seat, { emit, later, setAnim, t }) {
    const at = seat as Seat;
    if (action.type === 'pass' || action.type === 'orderUp' || action.type === 'call') {
      const pickUp = action.type === 'orderUp' && next.phase === 'discard';
      const home = action.type !== 'pass' && !pickUp;
      emit({ kind: 'bid', seat: at, text: bidText(prev, action), ...(pickUp ? { pickUp: prev.dealer } : {}), ...(home ? { home: prev.dealer } : {}) });
    } else if (action.type === 'discard') {
      emit({ kind: 'discard', seat: at, card: at === YOU ? action.card : null });
    } else if (action.type === 'play') {
      emit({ kind: 'play', seat: at, card: action.card });
    }
    const result = next.results.length > prev.results.length ? next.results[next.results.length - 1]! : null;
    if (result?.laidDown) {
      // Laid down: hold the table on the open hands before anything moves on. (No event of its own: the table draws
      // it from the state, and an event here would replace the bid's or the discard's.)
      setAnim('layDown');
      later(t.layDown, () => setAnim(null));
      return 'held';
    }
  },
  sweep: (trick, _prev, { emit }) => emit({ kind: 'sweep', winner: trick.winner, plays: trick.plays }),
};

export function useEuchre(timing: Timing, net: RoomSeatContext, lab = false): EuchreController {
  const c = useTrickController(RULES, timing, net, lab);
  const { game, still, mine } = c;

  const legal = useMemo(() => legalCards(game, YOU), [game]);
  const yourTurn = game.turn === YOU && still && RULES.acting(game);

  const act = useCallback(
    (action: Action) => {
      if (!yourTurn) return;
      mine(action);
    },
    [yourTurn, mine],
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
    legal,
    yourTurn,
    event: c.event,
    toDeal: c.toDeal as Seat | null,
    undealt: !c.dealShown,
    act,
    play,
    deal: c.deal,
    record: c.record,
  };
}

export { cardName };
