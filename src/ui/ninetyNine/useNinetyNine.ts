// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Controller for the Ninety-Nine table: owns the game, drives the two AI
 * seats through a worker, paces the table, and emits table events the view
 * animates.
 *
 * Every table is a room now (docs/plans/02-unify.md), solo included, so this
 * always opens from `net.game`'s seed and dealer and replays `net.room.log`
 * to get there. Dealing another game, or ending this one, is the room's job
 * (the ballot, and `GameOver`); this hook only plays the one it's given.
 *
 * The machine every trick game shares (the deal, a trick's linger and sweep,
 * the AI seats, the room) is `trickController.ts`; this is what is Ninety-Nine's.
 */
import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { easyNinetyNine } from '../../ai/ninetyNine/agent';
import { rotateNinetyNine } from '../../engine/rotate';
import type { Timing } from '../motion/Motion';
import { ninetyNineSpec, type RecordSoFar } from '../games';
import { useSayChosen, withMine } from '../round';
import { useQueuedChoice, useTrickController, type TrickRules } from '../trickController';
import type { RoomSeatContext } from '../useRoomLink';
import { cardName, sortCards, type Card, type Suit } from '../../engine/cards';
import {
  bidOf,
  SEATS,
  eldest,
  legalCards,
  ninetyNineView,
  type Action,
  type Declaration,
  type NinetyNineState,
  type NinetyNineTrick,
  type NinetyNineView,
  type Seat,
  type TrickPlay,
} from '../../engine/ninetyNine';

const newWorker = () => new Worker(new URL('./ninetyNineWorker.ts', import.meta.url), { type: 'module' });

export const YOU: Seat = 0;
/** Each seat's name solo, by where it sits. */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'East' };
/** What every label and sentence calls a seat. A room writes its players' names in (see roomNames.ts). */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };

export type TableEvent =
  | { kind: 'deal'; dealer: Seat }
  /** A seat has set its three cards aside. */
  | { kind: 'bid'; seat: Seat; cards: readonly Card[] | null }
  | { kind: 'offer'; seat: Seat; text: string }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; plays: readonly TrickPlay[] };

export interface StampedEvent {
  seq: number;
  event: TableEvent;
}

export interface NinetyNineController {
  game: NinetyNineState;
  shownTrick: NinetyNineTrick | null;
  thinking: boolean;
  dealing: boolean;
  legal: readonly Card[];
  /** True when you may act right now: bid, offer, or play. */
  yourTurn: boolean;
  /** In a round everyone answers at once, whether each seat has yet to (round.ts). Null in any other phase. */
  owing: readonly boolean[] | null;
  /** You may set your three aside now: bidding is open and you haven't. Not only on your turn. */
  choosing: boolean;
  /** Your bid is chosen and waits for the engine to reach your seat. */
  bidQueued: boolean;
  /** You may answer the premium now: it is offered and you haven't. Not only on your turn. */
  deciding: boolean;
  event: StampedEvent | null;
  /**
   * The seat the table is waiting on to deal, once it is still: a room's
   * first hand before anyone has dealt it, or the next hand once one is
   * over. Null otherwise. When it is you, `deal` deals; an AI dealer deals by
   * itself after `timing.dealBeat`.
   */
  toDeal: Seat | null;
  /** Nothing has been dealt yet: show no hands and no backs. */
  undealt: boolean;
  act(action: Action): void;
  bid(cards: readonly Card[]): void;
  play(card: Card): void;
  /** You deal: the first hand of a room game, or the next hand. Only when `toDeal` is you. */
  deal(): void;
  /** Set once the game is over: what a local table sends to the archive. */
  record?: RecordSoFar<Action>;
}

function offerText(action: Action, seat: Seat): string {
  if (action.type === 'decline') return 'pass';
  if (action.type === 'offer') return action.declaration === 'reveal' ? 'reveals' : 'declares';
  return SEAT_NAME[seat];
}

const RULES: TrickRules<NinetyNineState, Action, TableEvent, NinetyNineTrick, NinetyNineView> = {
  key: 'ninety-nine',
  spec: ninetyNineSpec,
  rotate: rotateNinetyNine,
  newWorker,
  dealtAtStart: (g) => !(g.phase === 'bid' && g.actions.length === 0),
  deal: (dealer, _g, t) => ({ event: { kind: 'deal', dealer: dealer as Seat }, ms: 36 * t.dealStep + t.deal + t.settle + 12 * t.revealStep + 360 }),
  acting: (g) => ['bid', 'declare', 'play'].includes(g.phase),
  view: (g, seat) => ninetyNineView(g, seat as Seat),
  easy: (view, rng) => easyNinetyNine.act(view, rng),
  // With no premium bids, the first lead follows the bids: they are down before it.
  aiDelay: (g, t) => (g.phase === 'play' && (g.rules.premium !== 'off' || g.tricks.length > 0 || g.trick.length > 0) ? t.aiPlay : t.aiBid),
  said(_prev, next, action, seat, { emit }) {
    const at = seat as Seat;
    // A bid is said as it is confirmed, which may be before the engine has it (useLaidBids).
    if ((action.type === 'offer' || action.type === 'decline') && next.phase !== 'declare') {
      // The answers are heard together, once the last is in (the owner's ruling, 2026-10-16).
      for (const o of next.offers) {
        const said: Action = o.declaration === null ? { type: 'decline' } : { type: 'offer', declaration: o.declaration };
        emit({ kind: 'offer', seat: o.seat, text: offerText(said, o.seat) });
      }
    } else if (action.type === 'play') {
      emit({ kind: 'play', seat: at, card: action.card });
    }
  },
  sweep: (trick, _prev, { emit }) => emit({ kind: 'sweep', winner: trick.winner, plays: trick.plays }),
};

/**
 * The bids as they lie on the table: each goes down as it is confirmed, though the engine takes them one seat at a
 * time. Until it has them all, another seat's three are any three of its cards, face down: which they are, only the
 * browser that made the bid knows, and nobody sees.
 */
function useLaidBids(game: NinetyNineState, owing: readonly boolean[] | null, yours: readonly Card[] | null, dealing: boolean, event: StampedEvent | null, emit: (e: TableEvent) => void): NinetyNineState {
  const early = game.phase === 'bid' && !dealing ? owing : null;
  const down = SEATS.map((seat) => game.bids[seat] !== null || (seat === YOU ? early !== null && yours !== null : early?.[seat] === false));
  const key = down.join();
  const shown = useMemo<NinetyNineState>(() => {
    if (game.phase !== 'bid' && game.phase !== 'declare') return game;
    const laid = key.split(',').map((is) => is === 'true');
    const three = SEATS.map((seat) => {
      if (!laid[seat]) return [];
      if (seat === YOU) return yours ?? game.bidCards[seat];
      return sortCards([...game.hands[seat], ...game.bidCards[seat]]).slice(0, 3);
    });
    const held = (seat: Seat) => [...game.hands[seat], ...game.bidCards[seat]].filter((c) => !three[seat]!.includes(c));
    return {
      ...game,
      hands: SEATS.map((seat) => (laid[seat] ? held(seat) : game.hands[seat])) as unknown as NinetyNineState['hands'],
      bidCards: three.map((cards) => sortCards(cards)) as unknown as NinetyNineState['bidCards'],
      bids: SEATS.map((seat) => game.bids[seat] ?? (laid[seat] ? bidOf(three[seat]!) : null)) as unknown as NinetyNineState['bids'],
    };
  }, [game, key, yours]);

  // One at a time, each on a render of its own: the table's timeline holds one event.
  const hand = `${game.seed}:${game.handIndex}`;
  const said = useRef({ hand, down });
  useLayoutEffect(() => {
    if (said.current.hand !== hand) said.current = { hand, down: SEATS.map(() => false) };
    const next = SEATS.find((seat) => down[seat] && !said.current.down[seat]);
    said.current = { hand, down: SEATS.map((seat) => down[seat]! && (said.current.down[seat]! || seat === next)) };
    // Your own three are shown as they turn; the others stay face down.
    if (next !== undefined) emit({ kind: 'bid', seat: next, cards: next === YOU ? shown.bidCards[YOU] : null });
    // `key` is `down`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hand, key, event, emit]);
  return shown;
}

export function useNinetyNine(timing: Timing, net: RoomSeatContext, lab = false): NinetyNineController {
  const c = useTrickController(RULES, timing, net, lab);
  const { game, still, mine } = c;

  const legal = useMemo(() => legalCards(game, YOU), [game]);
  const yourTurn = game.turn === YOU && still && RULES.acting(game);

  // The bid is chosen at once, by everyone: yours waits for the engine to reach your seat (useQueuedChoice).
  const sendBid = useCallback((cards: readonly Card[]) => mine({ type: 'bid', cards }), [mine]);
  const bidOpen = game.phase === 'bid' && game.bids[YOU] === null;
  const { queued, choose } = useQueuedChoice(`${game.seed}:${game.handIndex}`, bidOpen, yourTurn, sendBid);
  const choosing = bidOpen && c.dealShown && !c.link.behind && queued === null;
  // So is the answer to the premium: nobody hears anyone's until all are in.
  const offerOpen = game.phase === 'declare' && !game.offers.some((o) => o.seat === YOU);
  const { queued: answer, choose: act } = useQueuedChoice<Action>(`${game.seed}:${game.handIndex}`, offerOpen, yourTurn, mine);
  const deciding = offerOpen && c.dealShown && !c.link.behind && answer === null;
  useSayChosen(net, 'ninety-nine', game, queued !== null || answer !== null);
  const bid = useCallback((cards: readonly Card[]) => cards.length === 3 && choose(cards), [choose]);
  const play = useCallback(
    (card: Card) => {
      if (!yourTurn || game.phase !== 'play' || !legal.includes(card)) return;
      mine({ type: 'play', card });
    },
    [yourTurn, game.phase, legal, mine],
  );

  const owing = withMine(c.owing, queued !== null || answer !== null);
  const shown = useLaidBids(game, owing, queued, c.anim === 'deal', c.event, c.emit);

  return {
    game: shown,
    shownTrick: c.shownTrick,
    thinking: c.thinking,
    dealing: c.anim === 'deal',
    legal,
    yourTurn,
    owing,
    choosing,
    bidQueued: queued !== null,
    deciding,
    event: c.event,
    toDeal: c.toDeal as Seat | null,
    undealt: !c.dealShown,
    act,
    bid,
    play,
    deal: c.deal,
    record: c.record,
  };
}

export { bidOf, cardName, eldest };
export type { Declaration, Suit };
