// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Spades's controller. The machine every trick game shares (the deal, a trick's linger and sweep, the AI seats,
 * the room) is `useTrickController`; `RULES` is what is Spades's, and each move of your own, a bid or a card, is a
 * function on `c.mine`.
 */
import { useCallback, useMemo } from 'react';
import ai from '../../ai/spades';
import { policy } from '../../ai/spades/player';
import type { Card } from '../../engine/cards';
import { HAND_SIZE, legalBids, legalCards, PACK, rotateSpades, spadesSpec, type Action, type Seat, type TrickPlay, type SpadesState, type SpadesTrick, type SpadesView } from '../../engine/spades';
import type { Timing } from '../motion/Motion';
import type { TableController } from '../trickApp';
import { useTrickController, type TrickRules } from '../trickController';
import type { RoomSeatContext } from '../useRoomLink';

export const YOU: Seat = 0;
/** Each seat's name by where it sits, until an AI's or a player's is written in (roomNames.ts). */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'North', 3: 'East' };
/** What every label and sentence calls a seat. */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };

/** What the table animates. */
export type TableEvent =
  | { kind: 'deal'; dealer: Seat }
  /** Said out loud: the chip on the seat's place is all there is to see. */
  | { kind: 'bid'; seat: Seat; bid: number }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; plays: readonly TrickPlay[] };

export interface SpadesController extends TableController<SpadesState, SpadesTrick> {
  event: { seq: number; event: TableEvent } | null;
  toDeal: Seat | null;
  /** The cards you may play right now. */
  legal: readonly Card[];
  /** The bids you may make right now; empty unless it is yours to bid. */
  bids: readonly number[];
  bid(n: number): void;
  play(card: Card): void;
}

const RULES: TrickRules<SpadesState, Action, TableEvent, SpadesTrick, SpadesView> = {
  key: 'spades',
  spec: spadesSpec,
  rotate: rotateSpades,
  newWorker: () => new Worker(new URL('./spadesWorker.ts', import.meta.url), { type: 'module' }),
  dealtAtStart: (g) => g.actions.length > 0,
  // Every card's flight, then your hand turning over.
  deal: (dealer, _g, t) => ({ event: { kind: 'deal', dealer: dealer as Seat }, ms: PACK.length * t.dealStep + t.deal + t.settle + HAND_SIZE * t.revealStep + 360 }),
  acting: (g) => g.phase === 'bid' || g.phase === 'play',
  view: ai.view,
  easy: policy,
  aiDelay: (g, t) => (g.phase === 'play' ? t.aiPlay : t.aiBid),
  said(_prev, _next, action, seat, { emit }) {
    if (action.type === 'bid') emit({ kind: 'bid', seat: seat as Seat, bid: action.bid });
    else if (action.type === 'play') emit({ kind: 'play', seat: seat as Seat, card: action.card });
  },
  sweep: (trick, _prev, { emit }) => emit({ kind: 'sweep', winner: trick.winner, plays: trick.plays }),
};

export function useSpades(timing: Timing, net: RoomSeatContext): SpadesController {
  const c = useTrickController(RULES, timing, net);
  const { game, mine } = c;
  const yourTurn = game.turn === YOU && c.still && RULES.acting(game);
  const legal = useMemo(() => legalCards(game, YOU), [game]);
  const bids = useMemo(() => (yourTurn ? legalBids(game, YOU) : []), [yourTurn, game]);
  const bid = useCallback(
    (n: number) => {
      if (bids.includes(n)) mine({ type: 'bid', bid: n });
    },
    [bids, mine],
  );
  const play = useCallback(
    (card: Card) => {
      if (yourTurn && game.phase === 'play' && legal.includes(card)) mine({ type: 'play', card });
    },
    [yourTurn, game.phase, legal, mine],
  );
  return {
    game,
    shownTrick: c.shownTrick,
    thinking: c.thinking,
    dealing: c.anim === 'deal',
    yourTurn,
    legal,
    event: c.event,
    toDeal: c.toDeal as Seat | null,
    undealt: !c.dealShown,
    bids,
    bid,
    play,
    deal: c.deal,
    record: c.record,
  };
}

/** The controller of a table that is a picture (the reference match): what may be done shows, and does nothing. */
export function frozen(base: TableController<SpadesState, SpadesTrick>): SpadesController {
  return { ...base, toDeal: base.toDeal as Seat | null, event: null, legal: base.yourTurn ? legalCards(base.game, YOU) : [], bids: base.yourTurn ? legalBids(base.game, YOU) : [], bid: () => {}, play: () => {} };
}
