// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Controller for the Ocean’s Eleven table: owns the game, drives the AI seat through a worker, paces the table, and
 * emits the events the view animates. Built like Schnapsen's (useSchnapsen.ts) on the controller toolkit
 * (gameController.ts); see docs/rules-oceans-eleven.md for the game.
 *
 * The seat that is behind draws or folds. When both owe a card (a new hand, or level rows), each says it is ready
 * with Flip, and the cards turn up once both have: the engine takes the two words one seat at a time, as Hearts takes
 * passes, so a tap made before the engine is taking yours is queued and sent once it is. An AI is ready after a
 * beat. Everything else (a hand given up for want of a card, every hand left once a deck is out) the engine does by
 * itself, so one action can turn up several cards: the table is told which, and flies them in order (CLAUDE.md rule
 * 3: the engine runs ahead, the table shows each card as it lands).
 *
 * Draw and Fold come back only once the card has landed: the moment to weigh the next choice (the owner, 2026-12-21).
 */
import { withTuned } from '../tuned';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { standIn as standInOceans } from '../../ai/oceans/heuristic';
import type { Card } from '../../engine/cards';
import { bothOwe, mayConcede, oceansView, other, type Action, type HandResult, type OceansState, type Seat } from '../../engine/oceans';
import { decidingCards, type Wild } from '../../engine/poker';
import { isRulesEntry } from '../../engine/houseRules';
import { mulberry32 } from '../../engine/rng';
import { rotateOceans } from '../../engine/rotate';
import { rotatedSpec } from '../../engine/spec';
import { pseudoSeed, useDealGate, useEventTimeline, useRoomJump } from '../gameController';
import type { Timing } from '../motion/Motion';
import { oceansSpec, recordSoFar, type RecordSoFar } from '../games';
import { useAiWorker } from '../useAiWorker';
import { gameFromLog, useRoomLink, type RoomSeatContext, seatLevel } from '../useRoomLink';
import { roundOf } from '../owed';
import { useSayChosen } from '../round';
import type { OceansRequest, OceansResponse } from './oceansWorker';

const newWorker = () => new Worker(new URL('./oceansWorker.ts', import.meta.url), { type: 'module' });

export const YOU: Seat = 0;
/** Each seat's name solo, by where it sits. */
export const COMPASS: Readonly<Record<Seat, string>> = { 0: 'You', 1: 'Opponent' };
/** What every label and sentence calls a seat. A room writes its players' names in (see roomNames.ts). */
export const SEAT_NAME: Record<Seat, string> = { ...COMPASS };

export type Rows = readonly [readonly Card[], readonly Card[]];

export type TableEvent =
  /** Cards turned up: each row's cards from `from[seat]` on, in order, from that seat's deck. */
  | { kind: 'flips'; from: readonly [number, number]; rows: Rows }
  /** A seat said it is ready to flip. */
  | { kind: 'ready'; seat: Seat }
  /** A deck ran out: every hand left decided at once, a card each, flown straight to the winner's stack. */
  | { kind: 'finish'; hands: readonly HandResult[] }
  /** A hand's rows swept off to the discards before the next is turned up. */
  | { kind: 'gather'; rows: Rows }
  | { kind: 'concede'; seat: Seat }
  /** A hand given up for want of a card to deal. */
  | { kind: 'out'; seat: Seat };

export interface StampedEvent {
  seq: number;
  event: TableEvent;
}

type Anim = 'deal' | 'flip' | 'gather' | 'linger' | 'finish' | null;

export interface OceansController {
  game: OceansState;
  /** The last hand's rows, still on the table while they are swept off; null otherwise. */
  held: Rows | null;
  thinking: boolean;
  /** The opening cards are being turned up. */
  dealing: boolean;
  /** Nothing is moving. */
  settled: boolean;
  /** You are behind and it is yours to deal or concede. */
  yourTurn: boolean;
  /** You may concede (not to a seat on five hands). */
  canConcede: boolean;
  /** Both owe a card and you have not said you are ready: Flip is yours to tap. */
  canFlip: boolean;
  /** Who is ready to flip, as the table shows it: said so, or (an AI) about to. */
  readyShown: readonly [boolean, boolean];
  event: StampedEvent | null;
  /** The seat the table waits on to start a hand, once it is still; null otherwise. */
  toDeal: Seat | null;
  /** Nothing has been turned up yet. */
  undealt: boolean;
  dealCard(): void;
  concede(): void;
  /** You are ready to flip. */
  flip(): void;
  record?: RecordSoFar<Action>;
}

/** How long turning up `n` cards a row takes, from the first throw to the last settle. */
export function flipMs(t: Timing, n: number): number {
  return Math.max(0, n - 1) * Math.round(t.play * 0.7) + t.play + t.settle + 80;
}

/**
 * The places in a row that show its best hand against the other row, from its first card on: the pair but not its
 * kickers unless a kicker decides (the owner, 2026-12-21). The table greys every other card.
 */
export function bestOf(row: readonly Card[], other: readonly Card[], wild: Wild): Set<number> {
  const places = new Set<number>();
  for (const card of decidingCards(row, other, wild)) places.add(row.indexOf(card));
  return places;
}

/** A hand decided at once when a deck was out: one row is empty. */
export function isQuick(r: HandResult): boolean {
  return r.rows[0].length === 0 || r.rows[1].length === 0;
}

export function useOceans(timing: Timing, net: RoomSeatContext): OceansController {
  const me = net.me;
  const engine = useMemo(() => rotatedSpec(oceansSpec, rotateOceans, me), [me]);
  const [game, setGame] = useState<OceansState>(() => gameFromLog(engine, net.game.seed, net.game.dealer, net.room.log));
  const [held, setHeld] = useState<Rows | null>(null);
  const [anim, setAnim] = useState<Anim>(null);
  const [thinking, setThinking] = useState(false);
  const [dealShown, setDealShown] = useState(() => game.actions.length > 0);
  const { event, emit, later, clearTimers } = useEventTimeline<TableEvent>();
  const ask = useAiWorker<OceansRequest, OceansResponse, Action>(newWorker);
  const timingRef = useRef(timing);
  timingRef.current = timing;
  const gameRef = useRef(game);
  gameRef.current = game;

  /** Turn up a hand's rows from nothing, and hold the AI until they have landed (and the result has been read). */
  const flipIn = useCallback(
    (rows: Rows, ended: boolean) => {
      const t = timingRef.current;
      if (rows[0].length + rows[1].length === 0) {
        setAnim(null);
        return;
      }
      emit({ kind: 'flips', from: [0, 0], rows });
      later(flipMs(t, Math.max(rows[0].length, rows[1].length)) + (ended ? t.linger : 0), () => setAnim(null));
    },
    [emit, later],
  );

  const startDealAnim = useCallback(() => {
    setAnim('deal');
    const g = gameRef.current;
    flipIn(g.rows, g.phase !== 'play');
  }, [flipIn]);

  const apply = useCallback(
    (action: Action) => {
      setGame((prev) => {
        let next: OceansState;
        try {
          next = engine.apply(prev, action);
        } catch {
          return prev;
        }
        // House rules, set before anything is turned up: nothing to show.
        if (isRulesEntry(action)) return next;
        const t = timingRef.current;
        const fresh = next.results.slice(prev.results.length);
        const ended = fresh.length > 0;
        const quick = fresh.filter(isQuick);
        // When a deck runs out, the hands left are flown straight to the winner's stack after everything else lands.
        const finish = (after: number) => {
          if (quick.length === 0) return after;
          later(after, () => emit({ kind: 'finish', hands: quick }));
          return after + quick.length * Math.round(t.play * 0.35) + t.play + t.settle + t.linger;
        };
        if (action.type === 'flip' && bothOwe(next.phase) && next.phase === prev.phase) {
          // The first of the two words: nothing turns up yet.
          emit({ kind: 'ready', seat: prev.turn });
        } else if (action.type === 'flip' && prev.phase === 'handOver') {
          // Both are ready for a new hand: the last hand's rows are swept off, then the new hand is turned up.
          clearTimers();
          const swept = prev.results.length > 0;
          if (swept) {
            setHeld(prev.rows);
            setAnim('gather');
            emit({ kind: 'gather', rows: prev.rows });
          } else setAnim('deal');
          later(swept ? t.gather + 140 : 0, () => {
            setHeld(null);
            setAnim('flip');
            const rows = ended ? fresh[0]!.rows : next.rows;
            emit({ kind: 'flips', from: [0, 0], rows });
            const flown = flipMs(t, Math.max(rows[0].length, rows[1].length));
            later(finish(flown + (ended ? t.linger : 0)), () => setAnim(null));
          });
        } else if (action.type === 'concede') {
          setAnim('linger');
          emit({ kind: 'concede', seat: prev.turn });
          later(Math.round(t.linger * 0.6), () => setAnim(null));
        } else {
          // A card drawn, or both rows' cards on level rows.
          setAnim('flip');
          const rows = ended && !isQuick(fresh[0]!) ? fresh[0]!.rows : next.rows;
          emit({ kind: 'flips', from: [prev.rows[0].length, prev.rows[1].length], rows });
          const n = Math.max(rows[0].length - prev.rows[0].length, rows[1].length - prev.rows[1].length);
          const flown = flipMs(t, n);
          const last = fresh[0];
          if (last && last.end === 'out' && last.winner !== null) later(flown, () => emit({ kind: 'out', seat: other(last.winner!) }));
          later(finish(flown + (ended ? t.linger : 0)), () => setAnim(null));
        }
        return next;
      });
    },
    [emit, later, clearTimers, engine],
  );

  const jump = useRoomJump<OceansState>(clearTimers, () => setHeld(null), setAnim, setThinking, setDealShown, setGame);

  const settled = anim === null;
  const link = useRoomLink({
    net,
    spec: engine,
    rules: oceansSpec,
    game,
    ready: settled && dealShown,
    over: game.phase === 'over',
    apply,
    jump,
    dealDelay: timing.aiBid,
    pace: game.phase === 'handOver' ? timing.dealBeat : timing.aiBid,
  });
  const { runs } = link;

  const { toDeal: toDealSeat, still } = useDealGate(game, oceansSpec, link, settled, dealShown, setDealShown, startDealAnim);
  const toDeal = toDealSeat as Seat | null;

  // An AI is ready to flip a beat after both owe a card, and shows it; the engine takes its word when its turn comes.
  // Whose turn it is goes first, since the engine takes only that seat's word. Whichever seats this browser runs: your own too, when you are watching (`runs` never says yes to a seat you play).
  const [aiReady, setAiReady] = useState<Seat | null>(null);
  const owe = bothOwe(game.phase) && dealShown && settled && !link.behind;
  const aiSeat = owe ? ([game.turn, other(game.turn)].find((x) => runs(x) && !game.ready[x]) ?? null) : null;
  useEffect(() => {
    if (aiSeat === null) return;
    const id = window.setTimeout(() => setAiReady(aiSeat), Math.round(timing.aiBid * 0.6));
    return () => {
      window.clearTimeout(id);
      setAiReady(null);
    };
  }, [aiSeat, game.actions.length, timing.aiBid]);

  // Drive the AI seat: whichever this browser runs.
  useEffect(() => {
    const aiTurn = link.runs(game.turn) && !link.behind && dealShown && (game.phase === 'play' || (bothOwe(game.phase) && aiReady === game.turn));
    if (!aiTurn || anim !== null) return;
    if (bothOwe(game.phase)) {
      // Its readiness has shown already: say it at once.
      link.note({ type: 'flip' }, game.turn, seatLevel(net, game.turn));
      apply({ type: 'flip' });
      return;
    }
    const view = oceansView(game, game.turn);
    const level = seatLevel(net, game.turn);
    const tuned = withTuned('oceans-eleven', net.local, level);
    return ask({
      request: (id) => ({ id, view, difficulty: tuned.level, knobs: tuned.knobs, seed: pseudoSeed(game.seed, game.actions.length, game.handIndex) }),
      delay: timing.aiBid,
      fallback: (id) => standInOceans.act(view, mulberry32(id)),
      onStart: () => setThinking(true),
      onSettle: (action, fellBack) => {
        setThinking(false);
        link.note(action, game.turn, fellBack ? 'easy' : tuned.level);
        apply(action);
      },
    });
  }, [game, net, anim, apply, timing, ask, link, dealShown, aiReady]);

  const yourTurn = game.turn === YOU && still && game.phase === 'play';
  const canConcede = yourTurn && mayConcede(game);
  // You may say you are ready before the engine is taking your word: it is queued, and sent when it is.
  const [queued, setQueued] = useState<number | null>(null);
  const canFlip = still && !net.watching && bothOwe(game.phase) && !game.ready[YOU] && queued === null;
  useSayChosen(net, 'oceans-eleven', game, queued !== null);
  // The other player's word may wait in their browser as yours does: the room says it is there (round.ts).
  const { chosen } = net.game;
  const theirs = !!chosen && roundOf('oceans-eleven', game, game.actions.length)?.from === chosen.from && chosen.seats.includes(other(me as Seat));
  const readyShown: readonly [boolean, boolean] = [
    game.ready[0] || (bothOwe(game.phase) && (queued !== null || aiReady === 0)),
    game.ready[1] || (bothOwe(game.phase) && (theirs || aiReady === 1)),
  ];

  const mine = useCallback(
    (action: Action) => {
      link.note(action, YOU);
      apply(action);
    },
    [link, apply],
  );
  const dealCard = useCallback(() => {
    if (yourTurn) mine({ type: 'deal' });
  }, [yourTurn, mine]);
  const concede = useCallback(() => {
    if (canConcede) mine({ type: 'concede' });
  }, [canConcede, mine]);
  const flip = useCallback(() => {
    if (canFlip) setQueued(game.actions.length);
  }, [canFlip, game.actions.length]);
  useEffect(() => {
    if (queued === null) return;
    if (!bothOwe(game.phase) || game.ready[YOU]) {
      setQueued(null);
      return;
    }
    if (game.turn === YOU && still) {
      setQueued(null);
      mine({ type: 'flip' });
    }
  }, [queued, game, still, mine]);
  // A room's first hand needs no Deal tap here: both players tap Flip before
  // anything turns up, so the Dealer's client deals the moment it can.
  const dealNow = toDeal === YOU && link.awaitingDeal;
  const linkDeal = link.deal;
  useEffect(() => {
    if (dealNow) linkDeal();
  }, [dealNow, linkDeal]);

  const record = useMemo(() => recordSoFar(engine, game, 'medium', net.game.levels), [engine, game, net.game.levels]);

  return {
    game,
    held,
    thinking,
    dealing: anim === 'deal',
    settled,
    yourTurn,
    canConcede,
    canFlip,
    readyShown,
    event,
    toDeal,
    undealt: !dealShown,
    dealCard,
    concede,
    flip,
    record,
  };
}
