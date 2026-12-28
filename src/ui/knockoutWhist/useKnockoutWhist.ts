// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Knockout Whist's controller. The machine every trick game shares (the deal, a trick's linger and sweep, the AI seats,
 * the room) is `useTrickController`; `RULES` is what is Knockout Whist's: a hand one card shorter each time, dealt only
 * to whoever is in, and trump named by whoever took the most tricks.
 */
import { useCallback, useMemo } from 'react';
import ai from '../../ai/knockoutWhist';
import { policy } from '../../ai/knockoutWhist/player';
import type { Card, Suit } from '../../engine/cards';
import { knockoutWhistSpec, legalCards, mayKnock, rotateKnockoutWhist, seatsAt, sizes, sizeOf, type Action, type KnockoutWhistState, type KnockoutWhistTrick, type KnockoutWhistView, type Seat, type TrickPlay } from '../../engine/knockoutWhist';
import type { Timing } from '../motion/Motion';
import type { TableController } from '../trickApp';
import { useTrickController, type TrickRules } from '../trickController';
import { peopleIn, type RoomSeatContext } from '../useRoomLink';

export const YOU: Seat = 0;
/** Each seat's name by where it sits, until an AI's or a player's is written in (roomNames.ts). */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'North', 3: 'East', 4: 'South-east', 5: 'South' };
/** What every label and sentence calls a seat. */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };

/** Everyone at this table, from you round to your right: four, five or six of them. */
export const seatsOf = (game: KnockoutWhistState): readonly Seat[] => seatsAt(game.rules.seats);

/** What the table animates. */
export type TableEvent =
  | { kind: 'deal'; dealer: Seat }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; plays: readonly TrickPlay[] };

export interface KnockoutWhistController extends TableController<KnockoutWhistState, KnockoutWhistTrick> {
  event: { seq: number; event: TableEvent } | null;
  toDeal: Seat | null;
  /** The cards you may play right now. */
  legal: readonly Card[];
  /** You may name trump right now. */
  naming: boolean;
  /** You are on a dog's life and may keep your card for a later trick. */
  knocking: boolean;
  play(card: Card): void;
  knock(): void;
  /** End the game and go back to the table: where nobody else playing is a person. Null otherwise. */
  leave: (() => void) | null;
  name(suit: Suit): void;
}

/** The turned card, first hand only: a beat after the last card lands, and the time it takes to turn. */
export const TRUMP_TURN_MS = 600;

const RULES: TrickRules<KnockoutWhistState, Action, TableEvent, KnockoutWhistTrick, KnockoutWhistView> = {
  key: 'knockout-whist',
  spec: knockoutWhistSpec,
  rotate: rotateKnockoutWhist,
  newWorker: () => new Worker(new URL('./knockoutWhistWorker.ts', import.meta.url), { type: 'module' }),
  dealtAtStart: (g) => g.actions.length > 0,
  // Every card's flight, your hand turning over, what is left of the pack going aside, and the first hand's trump turned.
  deal: (dealer, g, t) => {
    const size = sizeOf(g.handIndex);
    return { event: { kind: 'deal', dealer: dealer as Seat }, ms: sizes(g).reduce((n, x) => n + x, 0) * t.dealStep + t.deal + t.settle + size * t.revealStep + (g.turned ? TRUMP_TURN_MS : 0) + 360 };
  },
  acting: (g) => g.phase === 'play' || g.phase === 'trump',
  view: ai.view,
  easy: policy,
  aiDelay: (g, t) => (g.phase === 'trump' ? t.aiBid : t.aiPlay),
  said(_prev, _next, action, seat, { emit }) {
    if (action.type === 'play') emit({ kind: 'play', seat: seat as Seat, card: action.card });
  },
  sweep: (trick, _prev, { emit }) => emit({ kind: 'sweep', winner: trick.winner, plays: trick.plays }),
};

export function useKnockoutWhist(timing: Timing, net: RoomSeatContext): KnockoutWhistController {
  const c = useTrickController(RULES, timing, net);
  const { game, mine } = c;
  const yourTurn = game.turn === YOU && c.still && RULES.acting(game);
  const naming = yourTurn && game.phase === 'trump';
  const legal = useMemo(() => legalCards(game, YOU), [game]);
  const play = useCallback(
    (card: Card) => {
      if (yourTurn && legal.includes(card)) mine({ type: 'play', card });
    },
    [yourTurn, legal, mine],
  );
  const name = useCallback(
    (suit: Suit) => {
      if (naming) mine({ type: 'trump', suit });
    },
    [naming, mine],
  );
  const knocking = yourTurn && mayKnock(game, YOU);
  const knock = useCallback(() => {
    if (knocking) mine({ type: 'knock' });
  }, [knocking, mine]);
  const alone = !net.watching && peopleIn(net).every((p) => p.id === net.room.me?.you);
  const leave = useCallback(() => void net.room.move({ type: 'stop', stop: true }), [net.room]);
  return {
    game,
    shownTrick: c.shownTrick,
    thinking: c.thinking,
    dealing: c.anim === 'deal',
    yourTurn,
    legal,
    naming,
    knocking,
    event: c.event,
    toDeal: c.toDeal as Seat | null,
    undealt: !c.dealShown,
    play,
    knock,
    leave: alone ? leave : null,
    name,
    deal: c.deal,
    record: c.record,
  };
}

/** The controller of a table that is a picture (the reference match): what may be done shows, and does nothing. */
export function frozen(base: TableController<KnockoutWhistState, KnockoutWhistTrick>): KnockoutWhistController {
  return { ...base, toDeal: base.toDeal as Seat | null, event: null, legal: base.yourTurn ? legalCards(base.game, YOU) : [], naming: base.yourTurn && base.game.phase === 'trump', knocking: base.yourTurn && mayKnock(base.game, YOU), play: () => {}, knock: () => {}, leave: () => {}, name: () => {} };
}
