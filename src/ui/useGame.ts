// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The controller between the pure engine and the screen: owns the current
 * game, drives the AI (in a worker), and paces the table so completed tricks
 * stay visible for a beat before being swept away.
 *
 * Every table is a room now (docs/plans/02-unify.md), solo included, so this
 * always opens from `net.game`'s seed and dealer and replays `net.room.log`
 * to get there — a local table's `useLocalRoom` has already put the right
 * seed and log in place (a fresh deal, a resumed save, a deal link, or a
 * Replay) before this ever mounts. Dealing another game, or ending this one,
 * is the room's job (the ballot, and `GameOver`); this hook only plays the
 * one it's given.
 *
 * `gameController.ts` (docs/plans/04-controller-toolkit.md) holds the pieces
 * of this that turned out to be identical across all four games; what's left
 * here is the reducer's own pacing (a trick's linger, then sweep, then the
 * draw that is German Whist's alone) and the effect that drives its one AI
 * seat, which stay hand-written and lint-checked rather than forced flat.
 */
import { withTuned } from './tuned';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Card } from '../engine/cards';
import { legalPlays, legalPlaysFromView, viewFor, type Action, type GameState, type PlayerId, type Trick } from '../engine/germanWhist';
import { rotateWhist } from '../engine/rotate';
import { rotatedSpec } from '../engine/spec';
import { pseudoSeed, useDealGate, useEventTimeline, useRoomJump } from './gameController';
import type { Timing } from './motion/Motion';
import { recordSoFar, whistSpec, type RecordSoFar } from './games';
import { useAiWorker } from './useAiWorker';
import { gameFromLog, seatLevel, useRoomLink, type RoomSeatContext } from './useRoomLink';
import type { WhistRequest, WhistResponse } from './whistWorker';
import { labOpponent } from '../ai/labDraw';
import type { Algorithm } from '../rooms/protocol';
import { useBackdrop } from './stage';

const newWorker = () => new Worker(new URL('./whistWorker.ts', import.meta.url), { type: 'module' });

export const HUMAN: PlayerId = 0;
export const AI: PlayerId = 1;

export type WhistEvent =
  | { kind: 'play'; player: PlayerId; card: Card }
  | { kind: 'sweep'; winner: PlayerId; cards: readonly [Card, Card]; leader: PlayerId; build: boolean }
  | { kind: 'draw'; winner: PlayerId; faceUp: Card }
  | { kind: 'deal' };

export interface StampedWhistEvent {
  seq: number;
  event: WhistEvent;
}

type Anim = 'linger' | 'sweep' | 'deal' | 'turn' | null;

/**
 * The turn (Table.tsx): the build tricks flip where they lie, then all 26
 * sweep into one heap where the stock was, 18 ms apart. Nobody plays until
 * it is over, or the first lead flies through the sweep.
 */
export const turnFlipMs = (t: Timing) => t.play + 40;
export const turnSweepMs = (t: Timing, cards = 26) => cards * 18 + t.gather + 60;

export interface GameController {
  game: GameState;
  shownTrick: Trick | null;
  thinking: boolean;
  dealing: boolean;
  legal: readonly Card[];
  canPlay: boolean;
  event: StampedWhistEvent | null;
  /** The stock is gone and the played pile waits, face up, for the player to turn it over. */
  awaitingTurnOver: boolean;
  /** Keep the pile face up (from the moment the stock empties until it is turned). */
  pileHeld: boolean;
  turnPileOver(): void;
  /** Before the deal: the seat the table is waiting on to deal it (the Dealer). */
  toDeal: PlayerId | null;
  /** Nothing has been dealt yet: show no hands, and the stock face down. */
  undealt: boolean;
  /** You deal (the Dealer's tap). */
  deal(): void;
  play(card: Card): void;
  /** Set once the game is over: what a local table sends to the archive. */
  record?: RecordSoFar<Action>;
}

/**
 * `lab`: the player has the lab's opponents on (src/ai/lab.ts). At a local table the AI then plays as the engine
 * the game's seed draws, whatever its level says; at a real room it never does.
 */
export function useGame(timing: Timing, net: RoomSeatContext, lab = false): GameController {
  // The game is held from this browser's chair, so the table's HUMAN seat is
  // always you. See useRoomLink.
  const me = net.me;
  const engine = useMemo(() => rotatedSpec(whistSpec, rotateWhist, me), [me]);
  const [game, setGame] = useState<GameState>(() => gameFromLog(engine, net.game.seed, net.game.dealer, net.room.log));
  const [shownTrick, setShownTrick] = useState<Trick | null>(null);
  const [anim, setAnim] = useState<Anim>(null);
  const [thinking, setThinking] = useState(false);
  const [pileTurned, setPileTurned] = useState(false);
  /** The deal has been shown. Until it is, the table shows nothing dealt. */
  const [dealShown, setDealShown] = useState(() => game.moves.length > 0);
  const { event, emit, later, clearTimers } = useEventTimeline<WhistEvent>();
  const timingRef = useRef(timing);
  timingRef.current = timing;

  const ask = useAiWorker<WhistRequest, WhistResponse, Card>(newWorker);

  const startDealAnim = useCallback(() => {
    const t = timingRef.current;
    setAnim('deal');
    emit({ kind: 'deal' });
    // Throws, then the pick-up and the staggered reveal.
    later(26 * t.dealStep + t.deal + t.settle + 13 * t.revealStep + 360, () => setAnim(null));
  }, [emit, later]);

  /** Apply a card for whoever's turn it is, then linger on the trick if it completed one. */
  const applyCard = useCallback(
    (card: Card) => {
      setGame((prev) => {
        const next = engine.apply(prev, { type: 'play', card });
        const t = timingRef.current;
        emit({ kind: 'play', player: prev.turn, card });
        const completed = next.tricks.length > prev.tricks.length;
        if (completed) {
          const trick = next.tricks[next.tricks.length - 1]!;
          setShownTrick(trick);
          setAnim('linger');
          later(t.linger, () => {
            setShownTrick(null);
            setAnim('sweep');
            emit({ kind: 'sweep', winner: trick.winner, cards: trick.cards, leader: trick.leader, build: trick.faceUp !== undefined });
            // Order: gather the trick, then the winner draws, then the loser draws, each settling in.
            const drawMs = trick.faceUp !== undefined ? t.draw * 0.45 + t.draw + t.settle + 320 : 0;
            if (trick.faceUp !== undefined) later(t.gather * 0.85, () => emit({ kind: 'draw', winner: trick.winner, faceUp: trick.faceUp! }));
            later(t.gather + drawMs + 40, () => setAnim(null));
          });
        }
        return next;
      });
    },
    [emit, later, engine],
  );

  const jump = useRoomJump<GameState>(clearTimers, setShownTrick, setAnim, setThinking, setDealShown, setGame);

  // Between the phases the pile stays face up until you turn it over, and a
  // room's next card waits for that too.
  const pileHeld = game.phase === 'score' && game.tricks.length === 13 && !pileTurned;
  const settled = anim === null && !pileHeld;
  const applyAction = useCallback((a: Action) => applyCard(a.card), [applyCard]);
  const link = useRoomLink({
    net,
    spec: engine,
    rules: whistSpec,
    game,
    ready: settled && dealShown,
    over: game.phase === 'over',
    apply: applyAction,
    jump,
    dealDelay: timing.aiBid,
    pace: timing.aiPlay,
  });

  const { toDeal } = useDealGate(game, whistSpec, link, settled, dealShown, setDealShown, startDealAnim);
  const toDealSeat = toDeal as PlayerId | null;

  // The AI seat plays at its level as it stands: any player may change it mid-game (plan 17). Or, a lab engine.
  // A watcher's browser may run both seats, the watched one too (sync.ts, watcherRunner).
  const mover = game.turn;
  const level = seatLevel(net, mover);
  const aiLevel: Algorithm = lab && net.local && mover === AI ? labOpponent(game.seed) : level;

  // Drive the AI whenever it is its turn and the table is not animating or
  // paused, and only if this browser runs that seat.
  useEffect(() => {
    if (game.phase === 'over' || !link.runs(game.turn) || link.behind || anim !== null || !dealShown) return;
    if (game.phase === 'score' && game.tricks.length === 13 && !pileTurned) return;
    const seat = game.turn;
    const view = viewFor(game, seat);
    // A Hard seat at a solo table plays the knob sheet's knobs, if it has any (tuned.ts).
    const tuned = withTuned('german-whist', net.local, aiLevel);
    return ask({
      request: (id) => ({ id, view, difficulty: tuned.level, knobs: tuned.knobs, seed: pseudoSeed(game.seed, game.moves.length) }),
      delay: timing.aiPlay,
      fallback: () => legalPlaysFromView(view)[0]!,
      onStart: () => setThinking(true),
      onSettle: (card, fellBack) => {
        setThinking(false);
        // Which algorithm chose it, for the records; the fallback is no algorithm, just the first legal card.
        link.note({ type: 'play', card }, seat, fellBack ? undefined : tuned.level);
        applyCard(card);
      },
    });
  }, [game, aiLevel, anim, applyCard, timing, pileTurned, ask, link, dealShown, net.local]);

  const legal = useMemo(() => legalPlays(game, HUMAN), [game]);
  const awaitingTurnOver = pileHeld && anim === null;
  const turnPileOver = useCallback(() => {
    const t = timingRef.current;
    setPileTurned(true);
    setAnim('turn');
    later(turnFlipMs(t) + turnSweepMs(t), () => setAnim(null));
  }, [later]);
  // Behind the splash, or watching, nobody sits in your chair: the tricks turn over by themselves, after a beat to see them by.
  const backdrop = useBackdrop() || !!net.watching;
  useEffect(() => {
    if (!backdrop || !awaitingTurnOver) return;
    const id = window.setTimeout(turnPileOver, timingRef.current.linger);
    return () => window.clearTimeout(id);
  }, [backdrop, awaitingTurnOver, turnPileOver]);
  const canPlay = game.phase !== 'over' && game.turn === HUMAN && anim === null && dealShown && !thinking && !awaitingTurnOver && !link.behind;

  const deal = useCallback(() => {
    if (toDealSeat === HUMAN) link.deal();
  }, [toDealSeat, link]);

  const play = useCallback(
    (card: Card) => {
      if (!canPlay || !legal.includes(card)) return;
      link.note({ type: 'play', card }, HUMAN);
      applyCard(card);
    },
    [canPlay, legal, applyCard, link],
  );

  const record = useMemo(() => recordSoFar(engine, game, 'medium', net.game.levels), [engine, game, net.game.levels]);

  return {
    game,
    shownTrick,
    thinking,
    dealing: anim === 'deal',
    legal,
    canPlay,
    event,
    awaitingTurnOver,
    pileHeld,
    turnPileOver,
    toDeal: toDealSeat,
    undealt: !dealShown,
    deal,
    play,
    record,
  };
}
