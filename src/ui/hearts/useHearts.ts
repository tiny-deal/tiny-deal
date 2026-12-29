// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Controller for the Hearts table: owns the game, drives the three AI seats
 * through a worker, paces the table, and emits table events the view
 * animates.
 *
 * Every table is a room now (docs/plans/02-unify.md), solo included, so this
 * always opens from `net.game`'s seed and dealer and replays `net.room.log`
 * to get there. Dealing another game, or ending this one, is the room's job
 * (the ballot, and `GameOver`); this hook only plays the one it's given.
 *
 * The one thing this controller does that no other does: the pass is
 * simultaneous, so it resolves in a single engine action — the fourth seat's
 * choice moves twelve cards at once. The table cannot show that as it happens,
 * so the resolve is emitted as one event carrying your three and the three you
 * were given, and the table holds still until its flights are away.
 *
 * The machine every trick game shares (the deal, a trick's linger and sweep,
 * the AI seats, the room) is `trickController.ts`; this is what is Hearts'.
 */
import { useCallback, useMemo } from 'react';
import { easyHearts } from '../../ai/hearts/agent';
import { cardName, type Card } from '../../engine/cards';
import { directionFor, heartsView, legalCards, passTarget, type Action, type HeartsState, type HeartsTrick, type HeartsView, type PassDirection, type Seat, type TrickPlay } from '../../engine/hearts';
import { rotateHearts } from '../../engine/rotate';
import type { Timing } from '../motion/Motion';
import { heartsSpec, type RecordSoFar } from '../games';
import { useSayChosen, withMine } from '../round';
import { useQueuedChoice, useTrickController, type TrickRules } from '../trickController';
import type { RoomSeatContext } from '../useRoomLink';

const newWorker = () => new Worker(new URL('./heartsWorker.ts', import.meta.url), { type: 'module' });

export const YOU: Seat = 0;
/** Each seat's name solo, by where it sits. */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'West', 2: 'North', 3: 'East' };
/** What every label and sentence calls a seat. A room writes its players' names in (see roomNames.ts). */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };
export const SEATS: readonly Seat[] = [0, 1, 2, 3];

export type TableEvent =
  | { kind: 'deal'; dealer: Seat }
  /** A seat has chosen its three, which is public; the cards are not. */
  | { kind: 'chose'; seat: Seat }
  /** The pass has landed: everyone's three moved at once. */
  | { kind: 'passed'; direction: PassDirection; mine: readonly Card[]; received: readonly Card[] }
  | { kind: 'play'; seat: Seat; card: Card }
  | { kind: 'sweep'; winner: Seat; plays: readonly TrickPlay[] };

export interface StampedEvent {
  seq: number;
  event: TableEvent;
}

export interface HeartsController {
  game: HeartsState;
  shownTrick: HeartsTrick | null;
  thinking: boolean;
  dealing: boolean;
  /** True while the pass is in flight, so the felt stays still. */
  passing: boolean;
  /** You may choose your three now: the pass is open and you haven't chosen yet. Not only on your turn. */
  choosing: boolean;
  /** Your three are chosen and wait for the engine to reach your seat. */
  passQueued: boolean;
  legal: readonly Card[];
  /** True when you may act right now: choose a pass, or play. */
  yourTurn: boolean;
  /** In a round everyone answers at once, whether each seat has yet to (round.ts). Null in any other phase. */
  owing: readonly boolean[] | null;
  /** Where your three are going this hand, and the seat they go to. */
  direction: PassDirection;
  passTo: Seat;
  event: StampedEvent | null;
  /**
   * The seat the table is waiting on to deal, once it is still: a room's
   * first hand before anyone has dealt it, or the next hand once one is
   * over. Null otherwise. When it is you, `deal` deals; an AI dealer deals by
   * itself after `timing.dealBeat`.
   */
  toDeal: Seat | null;
  /** Nothing has been dealt yet: show no hands, no backs, nothing that was dealt. */
  undealt: boolean;
  pass(cards: readonly Card[]): void;
  play(card: Card): void;
  /** A set hand that is won or lost with cards still to play (daily/Daily.tsx). */
  decided?: boolean;
  /** Every hand lies face up (daily/Daily.tsx). */
  open?: boolean;
  /** You deal: the first hand of a room game, or the next hand. Only when `toDeal` is you. */
  deal(): void;
  /** Set once the game is over: what a local table sends to the archive. */
  record?: RecordSoFar<Action>;
}

const RULES: TrickRules<HeartsState, Action, TableEvent, HeartsTrick, HeartsView, 'pass'> = {
  key: 'hearts',
  spec: heartsSpec,
  rotate: rotateHearts,
  newWorker,
  dealtAtStart: (g) => g.actions.length > 0,
  deal: (dealer, _g, t) => ({ event: { kind: 'deal', dealer: dealer as Seat }, ms: 52 * t.dealStep + t.deal + t.settle + 13 * t.revealStep + 360 }),
  acting: (g) => g.phase === 'pass' || g.phase === 'play',
  view: (g, seat) => heartsView(g, seat as Seat),
  easy: (view, rng) => easyHearts.act(view, rng),
  aiDelay: (g, t) => (g.phase === 'play' ? t.aiPlay : t.aiBid),
  said(prev, next, action, seat, { emit, later, setAnim, t }) {
    if (action.type === 'pass') {
      // The fourth choice resolves the whole pass; the first three are only worth saying happened.
      if (next.phase === 'play') {
        const mine = seat === YOU ? action.cards : (prev.passing[YOU] ?? []);
        emit({ kind: 'passed', direction: prev.direction, mine, received: next.received[YOU] ?? [] });
        setAnim('pass');
        later(t.play + t.settle + 420, () => setAnim(null));
      } else {
        emit({ kind: 'chose', seat: seat as Seat });
      }
    } else if (action.type === 'play') {
      emit({ kind: 'play', seat: seat as Seat, card: action.card });
    }
  },
  sweep: (trick, _prev, { emit }) => emit({ kind: 'sweep', winner: trick.winner, plays: trick.plays }),
};

export function useHearts(timing: Timing, net: RoomSeatContext): HeartsController {
  const c = useTrickController(RULES, timing, net);
  const { game, still, mine } = c;

  const legal = useMemo(() => legalCards(game, YOU), [game]);
  const yourTurn = game.turn === YOU && still && (game.phase === 'pass' || game.phase === 'play');

  // The pass is chosen at once, by everyone: yours waits for the engine to reach your seat (useQueuedChoice).
  const sendPass = useCallback((cards: readonly Card[]) => mine({ type: 'pass', cards }), [mine]);
  const passOpen = game.phase === 'pass' && game.passing[YOU] === null;
  const { queued, choose } = useQueuedChoice(`${game.seed}:${game.handIndex}`, passOpen, yourTurn, sendPass);
  const choosing = passOpen && c.dealShown && !c.link.behind && queued === null;
  useSayChosen(net, 'hearts', game, queued !== null);
  const pass = useCallback((cards: readonly Card[]) => cards.length === 3 && choose(cards), [choose]);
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
    passing: c.anim === 'pass',
    choosing,
    passQueued: queued !== null,
    legal,
    yourTurn,
    owing: withMine(c.owing, queued !== null),
    direction: game.direction,
    passTo: passTarget(YOU, game.direction),
    event: c.event,
    toDeal: c.toDeal as Seat | null,
    undealt: !c.dealShown,
    pass,
    play,
    deal: c.deal,
    record: c.record,
  };
}

export { cardName, directionFor };
export type { PassDirection };
