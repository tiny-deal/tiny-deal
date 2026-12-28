/**
 * __Label__'s controller. The machine every trick game shares (the deal, a trick's linger and sweep, the AI seats,
 * the room) is `useTrickController`; `RULES` is what is __Label__'s, and each move of your own is a function on
 * `c.mine`. A bid or a pass is another kind of `Action`: `acting` says its phase, `said` what the table shows of it,
 * and one more function here makes it (Oh Sh*t's bid; Hearts' pass, chosen by everyone at once: useQueuedChoice).
 */
import { useCallback, useMemo } from 'react';
import ai from '../../ai/__name__';
import { policy } from '../../ai/__name__/player';
import type { Card } from '../../engine/cards';
import { HAND_SIZE, legalCards, PACK, rotate__Name__, __name__Spec, type Action, type Seat, type TrickPlay, type __Name__State, type __Name__Trick, type __Name__View } from '../../engine/__name__';
import type { Timing } from '../motion/Motion';
import type { TableController } from '../trickApp';
import { useTrickController, type TrickRules } from '../trickController';
import type { RoomSeatContext } from '../useRoomLink';

export const YOU: Seat = 0;
//#seats 2
/** Each seat's name by where it sits, until an AI's or a player's is written in (roomNames.ts). */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'Opponent' };
//#end
//#seats 3
/** Each seat's name by where it sits, until an AI's or a player's is written in (roomNames.ts). */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'East' };
//#end
//#seats 4
/** Each seat's name by where it sits, until an AI's or a player's is written in (roomNames.ts). */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'North', 3: 'East' };
//#end
/** What every label and sentence calls a seat. */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };

/** What the table animates. */
export type TableEvent =
  | { kind: 'deal'; dealer: Seat }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; plays: readonly TrickPlay[] };

export interface __Name__Controller extends TableController<__Name__State, __Name__Trick> {
  event: { seq: number; event: TableEvent } | null;
  toDeal: Seat | null;
  /** The cards you may play right now. */
  legal: readonly Card[];
  play(card: Card): void;
}

const RULES: TrickRules<__Name__State, Action, TableEvent, __Name__Trick, __Name__View> = {
  key: '__key__',
  spec: __name__Spec,
  rotate: rotate__Name__,
  newWorker: () => new Worker(new URL('./__name__Worker.ts', import.meta.url), { type: 'module' }),
  dealtAtStart: (g) => g.actions.length > 0,
  // Every card's flight, then your hand turning over.
  deal: (dealer, _g, t) => ({ event: { kind: 'deal', dealer: dealer as Seat }, ms: PACK.length * t.dealStep + t.deal + t.settle + HAND_SIZE * t.revealStep + 360 }),
  acting: (g) => g.phase === 'play',
  view: ai.view,
  easy: policy,
  aiDelay: (_g, t) => t.aiPlay,
  said(_prev, _next, action, seat, { emit }) {
    if (action.type === 'play') emit({ kind: 'play', seat: seat as Seat, card: action.card });
  },
  sweep: (trick, _prev, { emit }) => emit({ kind: 'sweep', winner: trick.winner, plays: trick.plays }),
};

export function use__Name__(timing: Timing, net: RoomSeatContext): __Name__Controller {
  const c = useTrickController(RULES, timing, net);
  const { game, mine } = c;
  const yourTurn = game.turn === YOU && c.still && game.phase === 'play';
  const legal = useMemo(() => legalCards(game, YOU), [game]);
  const play = useCallback(
    (card: Card) => {
      if (yourTurn && legal.includes(card)) mine({ type: 'play', card });
    },
    [yourTurn, legal, mine],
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
    play,
    deal: c.deal,
    record: c.record,
  };
}

/** The controller of a table that is a picture (the reference match): what may be done shows, and does nothing. */
export function frozen(base: TableController<__Name__State, __Name__Trick>): __Name__Controller {
  return { ...base, toDeal: base.toDeal as Seat | null, event: null, legal: base.yourTurn ? legalCards(base.game, YOU) : [], play: () => {} };
}
