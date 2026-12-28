// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Controller for the Schnapsen table: owns the game, drives the one AI seat
 * through a worker, paces the table, and emits table events the view
 * animates.
 *
 * Every table is a room now (docs/plans/02-unify.md), solo included, so this
 * always opens from `net.game`'s seed and dealer and replays `net.room.log`
 * to get there. Dealing another game, or ending this one, is the room's job
 * (the ballot, and `GameOver`); this hook only plays the one it's given.
 *
 * The machine every trick game shares (the deal, a trick's linger and sweep,
 * the AI seats, the room) is `trickController.ts`; this is what is Schnapsen's.
 */
import { useCallback, useMemo } from 'react';
import { easySchnapsen } from '../../ai/schnapsen/agent';
import { cardName, SUITS, type Card, type Suit } from '../../engine/cards';
import {
  canCloseFromView,
  canDeclareMarriageFromView,
  canExchangeTrumpFromView,
  legalCardsFromView,
  schnapsenView,
  type Action,
  type Seat,
  type SchnapsenState,
  type SchnapsenView,
  type Trick,
} from '../../engine/schnapsen';
import { rotateSchnapsen } from '../../engine/rotate';
import type { Timing } from '../motion/Motion';
import { schnapsenSpec, type RecordSoFar } from '../games';
import { useTrickController, type TrickRules } from '../trickController';
import type { RoomSeatContext } from '../useRoomLink';

const newWorker = () => new Worker(new URL('./schnapsenWorker.ts', import.meta.url), { type: 'module' });

export const YOU: Seat = 0;
/** Each seat's name solo, by where it sits. */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'Opponent' };
/** What every label and sentence calls a seat. A room writes its players' names in (see roomNames.ts). */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };

export type TableEvent =
  | { kind: 'deal'; dealer: Seat }
  | { kind: 'marriage'; seat: Seat; card: Card; points: number }
  /** The trump Jack goes under the talon and the trump card that lay there into the seat's hand. Both are public. */
  | { kind: 'exchange'; seat: Seat; jack: Card; taken: Card }
  | { kind: 'close'; seat: Seat }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; cards: readonly [Card, Card]; leader: Seat }
  /** Cards each seat drew from the talon after the trick above, in draw order (winner then loser). Null once the talon and trump card are both gone. */
  | { kind: 'draw'; winnerCard: Card | null; loserCard: Card | null; winner: Seat };

export interface StampedEvent {
  seq: number;
  event: TableEvent;
}

export interface SchnapsenController {
  game: SchnapsenState;
  shownTrick: Trick | null;
  thinking: boolean;
  /** Your hand is being dealt (cards fly in); render it hidden meanwhile. */
  dealing: boolean;
  legal: readonly Card[];
  /** True when the human may act right now: play, exchange, or close. */
  yourTurn: boolean;
  canExchange: boolean;
  canClose: boolean;
  /** Suits you could declare a marriage in right now, trump first. */
  marriageSuits: readonly Suit[];
  event: StampedEvent | null;
  /**
   * The seat the table is waiting on to deal, once it is still: a room's
   * first hand before anyone has dealt it, or the next hand once one is
   * over. Null otherwise. When it is you, `deal` deals; an AI dealer deals by
   * itself after `timing.dealBeat`.
   */
  toDeal: Seat | null;
  /** Nothing has been dealt yet: show no hands, no backs, no trump card. */
  undealt: boolean;
  play(card: Card): void;
  playMarriage(card: Card): void;
  exchangeTrump(): void;
  close(): void;
  /** You deal: the first hand of a room game, or the next hand. Only when `toDeal` is you. */
  deal(): void;
  /** Set once the game is over: what a local table sends to the archive. */
  record?: RecordSoFar<Action>;
}

const RULES: TrickRules<SchnapsenState, Action, TableEvent, Trick, SchnapsenView> = {
  key: 'schnapsen',
  spec: schnapsenSpec,
  rotate: rotateSchnapsen,
  newWorker,
  dealtAtStart: (g) => g.actions.length > 0,
  deal: (dealer, _g, t) => ({ event: { kind: 'deal', dealer: dealer as Seat }, ms: 10 * t.dealStep + t.deal + t.settle + 5 * t.revealStep + 360 }),
  acting: (g) => g.phase === 'play',
  view: (g, seat) => schnapsenView(g, seat as Seat),
  easy: (view, rng) => easySchnapsen.act(view, rng),
  aiDelay: (g, t) => (g.trick.length === 0 ? t.aiBid : t.aiPlay),
  said(prev, next, action, seat, { emit }) {
    const at = seat as Seat;
    if (action.type === 'exchangeTrump') {
      emit({ kind: 'exchange', seat: at, jack: next.trumpCard, taken: prev.trumpCard });
    } else if (action.type === 'close') {
      emit({ kind: 'close', seat: at });
    } else if (action.type === 'play') {
      if (action.marriage) emit({ kind: 'marriage', seat: at, card: action.card, points: next.points[at] - prev.points[at] });
      emit({ kind: 'play', seat: at, card: action.card });
    }
  },
  sweep(trick, prev, { emit, later, t }) {
    emit({ kind: 'sweep', winner: trick.winner, cards: trick.cards, leader: trick.leader });
    if (prev.closed) return 0;
    // Work out exactly what each seat drew, in order: winner then loser.
    let talon = prev.talon;
    let trumpDrawn = prev.trumpDrawn;
    const drawn: [Card | null, Card | null] = [null, null];
    for (const s of [trick.winner, trick.winner === 0 ? 1 : 0] as const) {
      if (talon.length > 0) {
        drawn[s] = talon[0]!;
        talon = talon.slice(1);
      } else if (!trumpDrawn) {
        drawn[s] = prev.trumpCard;
        trumpDrawn = true;
      }
    }
    if (!drawn[0] && !drawn[1]) return 0;
    later(t.gather * 0.85, () => emit({ kind: 'draw', winner: trick.winner, winnerCard: drawn[trick.winner], loserCard: drawn[trick.winner === 0 ? 1 : 0] }));
    return t.draw * 0.45 + t.draw + t.settle + 320;
  },
};

export function useSchnapsen(timing: Timing, net: RoomSeatContext): SchnapsenController {
  const c = useTrickController(RULES, timing, net);
  const { game, still, mine } = c;

  const view = useMemo(() => schnapsenView(game, YOU), [game]);
  const legal = useMemo(() => legalCardsFromView(view), [view]);
  const yourTurn = game.turn === YOU && still && RULES.acting(game);
  const canExchange = yourTurn && canExchangeTrumpFromView(view);
  const canClose = yourTurn && canCloseFromView(view);
  const marriageSuits = useMemo(
    () => (yourTurn && game.trick.length === 0 ? [view.trumpSuit, ...SUITS.filter((s) => s !== view.trumpSuit)].filter((s) => canDeclareMarriageFromView(view, s)) : []),
    [yourTurn, game.trick.length, view],
  );

  const play = useCallback(
    (card: Card) => {
      if (!yourTurn || !legal.includes(card)) return;
      mine({ type: 'play', card });
    },
    [yourTurn, legal, mine],
  );
  const playMarriage = useCallback(
    (card: Card) => {
      if (!yourTurn || game.trick.length !== 0) return;
      mine({ type: 'play', card, marriage: true });
    },
    [yourTurn, game.trick.length, mine],
  );
  const exchangeTrump = useCallback(() => {
    if (!canExchange) return;
    mine({ type: 'exchangeTrump' });
  }, [canExchange, mine]);
  const close = useCallback(() => {
    if (!canClose) return;
    mine({ type: 'close' });
  }, [canClose, mine]);
  return {
    game,
    shownTrick: c.shownTrick,
    thinking: c.thinking,
    dealing: c.anim === 'deal',
    legal,
    yourTurn,
    canExchange,
    canClose,
    marriageSuits,
    event: c.event,
    toDeal: c.toDeal as Seat | null,
    undealt: !c.dealShown,
    play,
    playMarriage,
    exchangeTrump,
    close,
    deal: c.deal,
    record: c.record,
  };
}

export { cardName };
