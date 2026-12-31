// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The controller every trick-taking table shares: Euchre, Ninety-Nine, Hearts, Oh Sh*t and Schnapsen were each a
 * ~300-line hook, two-thirds of it the same machine written out again. That machine is here, once:
 *
 * - the game, held from this browser's chair (seat 0 is you), built from the room's log;
 * - the deal's animation, and the table held still (`anim`) until it lands;
 * - `apply`: the engine first, then the game's own events (`rules.said`), then the pacing every trick game shares
 *   (a new hand deals; a finished trick lingers, then sweeps, and the AI waits for it);
 * - the room's link, the deal gate, an AI Dealer's own deal, the room's jump;
 * - the AI seats, driven through the game's worker, each at its seat's level (or the lab's, or the knob sheet's);
 * - your own moves (`mine`), the Deal tap, and the record a finished local game sends.
 *
 * What a game says when an action lands, how long its deal takes, which phases are someone's to act in, and how its
 * sweep reads are the game's own (`TrickRules`). Its own moves (play, bid, pass, exchange) are built on `mine` in
 * the game's hook, which stays the table's one controller.
 *
 * Ocean's Eleven (not a trick game) and German Whist (dealt once, a stock between tricks) keep their own.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { labOpponentFor } from '../ai/labDraw';
import { isRulesEntry } from '../engine/houseRules';
import { mulberry32 } from '../engine/rng';
import { rotatedSpec, specAt } from '../engine/spec';
import type { Algorithm, GameKey } from '../rooms/protocol';
import { pseudoSeed, useAutoRedeal, useDealGate, useEventTimeline, useRoomJump, type Stamped } from './gameController';
import { recordSoFar, type RecordSoFar, type TableSpec } from './games';
import type { Timing } from './motion/Motion';
import { withTuned } from './tuned';
import { useAiWorker } from './useAiWorker';
import { rulesDrawn, rulesToDeal } from './dealRules';
import { roundOf } from './owed';
import { useRound } from './round';
import { gameFromLog, seatLevel, useRoomLink, type RoomLink, type RoomSeatContext } from './useRoomLink';
import type { WorkerRequest, WorkerResponse } from './workerFactory';

/** What every trick game's state has, by the same names. */
export interface TrickState<Trick> {
  readonly seed: number;
  readonly dealer: number;
  readonly turn: number;
  readonly phase: string;
  readonly handIndex: number;
  readonly actions: readonly unknown[];
  readonly tricks: readonly Trick[];
}

/** The timeline a game's own events run on, inside `apply`. */
export interface Pace<Ev, Anim extends string> {
  emit(e: Ev): void;
  later(ms: number, fn: () => void): void;
  setAnim(a: Anim | null): void;
  t: Timing;
}

export interface TrickRules<State extends TrickState<Trick>, Action extends { type: string }, Ev, Trick, View, Anim extends string = never> {
  /** For the knob sheet and the lab (tuned.ts, labDraw.ts). */
  key: GameKey;
  spec: TableSpec<State, Action>;
  rotate(state: State, by: number): State;
  newWorker(): Worker;
  /** Whether a game built from the log has been dealt to the table already (a resumed game, a room joined late). */
  dealtAtStart(state: State): boolean;
  /** The deal's event and how long it takes to show: every card's flight, your hand turning over, what is turned. */
  deal(dealer: number, state: State, t: Timing): { event: Ev; ms: number };
  /** Whether the seat to move acts now: a bid, a pass, a play. */
  acting(state: State): boolean;
  view(state: State, seat: number): View;
  /** The Easy agent, which answers if the worker cannot. */
  easy(view: View, rng: () => number): Action;
  /** How long an AI takes over this decision. */
  aiDelay(state: State, t: Timing): number;
  /**
   * The events this action says, before any trick or hand pacing. Return `'held'` to take the pacing over (Euchre's
   * hand laid down holds the table on its open hands): no new deal and no trick is shown for this action.
   */
  said(prev: State, next: State, action: Action, seat: number, pace: Pace<Ev, Anim>): void | 'held';
  /** The sweep's event once a trick has lingered. Return any extra ms the sweep holds the table (Schnapsen's draw). */
  sweep(trick: Trick, prev: State, pace: Pace<Ev, Anim>): number | void;
}

type BaseAnim = 'deal' | 'linger' | 'sweep';

export interface TrickCore<State, Action, Ev, Trick, Anim extends string> {
  game: State;
  shownTrick: Trick | null;
  thinking: boolean;
  anim: BaseAnim | Anim | null;
  /** Nothing is moving: no deal, no trick lingering or sweeping, nothing the game holds the table for. */
  settled: boolean;
  /** The opening deal has been shown. */
  dealShown: boolean;
  /** Settled, dealt and caught up with the room: you may act if it is yours. */
  still: boolean;
  event: Stamped<Ev> | null;
  toDeal: number | null;
  /** In a round everyone answers at once, whether each seat has yet to; yours by what the engine has. Null in any other. */
  owing: readonly boolean[] | null;
  link: RoomLink<Action>;
  /** Say something on the table's timeline, for what a game shows before the engine has it. */
  emit(e: Ev): void;
  /** Apply an action you take, telling the room. */
  mine(action: Action): void;
  /** You deal: the first hand of a room game, or the next hand. Only when `toDeal` is you. */
  deal(): void;
  record?: RecordSoFar<Action>;
}

const YOU = 0;
/** How long a set hand waits for an AI, its worker's first download included, before a stand-in plays for it. */
const PUZZLE_GRACE = 25_000;

export function useTrickController<State extends TrickState<Trick>, Action extends { type: string }, Ev, Trick, View, Anim extends string = never>(
  rules: TrickRules<State, Action, Ev, Trick, View, Anim>,
  timing: Timing,
  net: RoomSeatContext,
  lab = false,
): TrickCore<State, Action, Ev, Trick, Anim> {
  // The game is held from this browser's chair, so the table's seat 0 is always you. See useRoomLink.
  const me = net.me;
  const seats = net.game.seats.length;
  const spec = useMemo(() => specAt(rules.spec, seats), [rules, seats]);
  const engine = useMemo(() => rotatedSpec(spec, rules.rotate, me), [spec, rules, me]);
  const [game, setGame] = useState<State>(() => gameFromLog(engine, net.game.seed, net.game.dealer, net.room.log));
  const [shownTrick, setShownTrick] = useState<Trick | null>(null);
  const [anim, setAnim] = useState<BaseAnim | Anim | null>(null);
  const [thinking, setThinking] = useState(false);
  /** The opening deal has been shown. Until it is, the table shows nothing dealt. */
  const [dealShown, setDealShown] = useState(() => rules.dealtAtStart(game));
  const { event, emit, later, clearTimers } = useEventTimeline<Ev>();
  const timingRef = useRef(timing);
  timingRef.current = timing;
  const gameRef = useRef(game);
  gameRef.current = game;

  const ask = useAiWorker<WorkerRequest<View, Algorithm>, WorkerResponse<Action>, Action>(net.puzzle?.worker ?? rules.newWorker);

  /** Start the deal animation for a fresh hand and hold the AI until it lands. */
  const startDeal = useCallback(
    (dealer: number, state: State) => {
      const { event: e, ms } = rules.deal(dealer, state, timingRef.current);
      setAnim('deal');
      emit(e);
      later(ms, () => setAnim(null));
    },
    [rules, emit, later],
  );
  const startDealAnim = useCallback((dealer: number) => startDeal(dealer, gameRef.current), [startDeal]);

  const apply = useCallback(
    (action: Action) => {
      setGame((prev) => {
        let next: State;
        try {
          next = engine.apply(prev, action);
        } catch {
          return prev;
        }
        // House rules, set before the deal is shown: nothing to say.
        if (isRulesEntry(action)) return next;
        const t = timingRef.current;
        const pace: Pace<Ev, Anim> = { emit, later, setAnim, t };
        if (rules.said(prev, next, action, prev.turn, pace) === 'held') return next;

        if (next.handIndex !== prev.handIndex) {
          clearTimers();
          setShownTrick(null);
          startDeal(next.dealer, next);
        } else if (next.tricks.length > prev.tricks.length) {
          const trick = next.tricks[next.tricks.length - 1]!;
          setShownTrick(trick);
          setAnim('linger');
          later(t.linger, () => {
            setShownTrick(null);
            setAnim('sweep');
            const extra = rules.sweep(trick, prev, pace) ?? 0;
            later(t.gather + extra + 60, () => setAnim(null));
          });
        }
        return next;
      });
    },
    [rules, emit, later, clearTimers, startDeal, engine],
  );

  const jump = useRoomJump<State>(clearTimers, setShownTrick, setAnim, setThinking, setDealShown, setGame);

  const settled = anim === null;
  const link = useRoomLink({
    net,
    spec: engine,
    rules: spec,
    game,
    ready: settled && dealShown,
    over: game.phase === 'over',
    apply,
    jump,
    dealDelay: timing.aiBid,
    pace: game.phase === 'handOver' ? timing.dealBeat : rules.aiDelay(game, timing),
  });
  const { runs, note } = link;

  const { toDeal, still } = useDealGate(game, spec, link, settled, dealShown, setDealShown, startDealAnim);

  // An AI dealer deals by itself, after a beat to read the hand by. Only the runner's browser deals for it (and for
  // a player who is lost).
  useAutoRedeal(toDeal, link.awaitingDeal, runs, timing.dealBeat, () => {
    if (toDeal === null) return;
    const next = { type: 'next' } as Action;
    note(next, toDeal);
    apply(next);
  });

  /** How an AI seat is asked, as the game stands: at its level now, or the lab's, or the knob sheet's. */
  const askSeat = useCallback(
    (state: State, seat: number) => {
      // The level it plays at as things stand; a change mid-game re-asks at the new one (plan 17). At a solo table
      // with the lab's opponents on, the lab's engine (src/ai/labDraw.ts).
      const level: Algorithm = (lab && net.local ? labOpponentFor(rules.key, state.seed) : null) ?? seatLevel(net, seat);
      // A Hard seat at a solo table plays the knob sheet's knobs, if it has any (tuned.ts).
      return { view: rules.view(state, seat), tuned: withTuned(rules.key, net.local, level) };
    },
    [rules, net, lab],
  );

  // In a round everyone answers at once, the AIs this browser runs think as it opens, a beat each, and their answers
  // are held for the engine as a person's is (useQueuedChoice): nobody waits for them to be reached and then to think.
  const round = useMemo(() => roundOf(rules.key, game, game.actions.length), [rules, game]);
  const from = round?.from ?? null;
  const [held, setHeld] = useState<{ key: string; answers: ReadonlyMap<number, { action: Action; by: Algorithm }> }>({ key: '', answers: new Map() });
  const roundKey = `${game.seed}:${from}`;
  const answers = held.key === roundKey ? held.answers : null;
  const open = round !== null && settled && dealShown && !link.behind;
  const real = (local: number) => (local + me) % seats;
  const thinker = open ? (round.taken.map((_, seat) => seat).filter((seat) => !round.taken[seat] && !answers?.has(seat) && runs(seat)).sort((a, b) => real(a) - real(b))[0] ?? null) : null;
  const askRef = useRef(askSeat);
  askRef.current = askSeat;
  const thinkerLevel = thinker === null ? null : seatLevel(net, thinker);
  useEffect(() => {
    if (thinker === null || from === null) return;
    // As if the engine were at its seat: nothing it may see depends on who has answered.
    const state = { ...gameRef.current, turn: thinker };
    const { view, tuned } = askRef.current(state, thinker);
    return ask({
      request: (id) => ({ id, view, difficulty: tuned.level, knobs: tuned.knobs, seed: pseudoSeed(state.seed, from + thinker, state.handIndex) }),
      delay: timingRef.current.aiBid,
      fallback: (id) => rules.easy(view, mulberry32(id)),
      onSettle: (action, fellBack) =>
        setHeld((h) => ({ key: roundKey, answers: new Map(h.key === roundKey ? h.answers : []).set(thinker, { action, by: fellBack ? 'easy' : tuned.level }) })),
    });
  }, [thinker, thinkerLevel, from, roundKey, ask, rules]);
  const answer = open && runs(game.turn) ? (answers?.get(game.turn) ?? null) : null;
  useEffect(() => {
    if (!answer) return;
    link.note(answer.action, gameRef.current.turn, answer.by);
    apply(answer.action);
  }, [answer, link, apply]);

  // Drive the AI seats: whichever this browser runs.
  useEffect(() => {
    if (round) return;
    const aiTurn = link.runs(game.turn) && !link.behind && dealShown && rules.acting(game);
    if (!aiTurn || anim !== null || net.puzzle?.held) return;
    const { view, tuned } = askSeat(game, game.turn);
    return ask({
      // A set hand's own worker answers from the whole table (`state`), and a slow phone waits for it rather than
      // getting another answer.
      request: (id) => ({ id, view, difficulty: tuned.level, knobs: tuned.knobs, seed: pseudoSeed(game.seed, game.actions.length, game.handIndex), ...(net.puzzle ? { state: game } : {}) }),
      grace: net.puzzle ? PUZZLE_GRACE : undefined,
      delay: rules.aiDelay(game, timing),
      fallback: (id) => rules.easy(view, mulberry32(id)),
      onStart: () => setThinking(true),
      onSettle: (action, fellBack) => {
        setThinking(false);
        // Which algorithm chose it, for the records: the fallback is the Easy agent.
        link.note(action, game.turn, fellBack ? 'easy' : tuned.level);
        apply(action);
      },
    });
  }, [rules, round, game, askSeat, anim, apply, timing, ask, link, dealShown, net.puzzle]);

  const owing = useRound(net, rules.key, game, dealShown && settled, timing.aiBid);

  /** Every action this browser takes for you goes through here, so a room hears of it. */
  const mine = useCallback(
    (action: Action) => {
      link.note(action, YOU);
      apply(action);
    },
    [link, apply],
  );
  const deal = useCallback(() => {
    if (toDeal !== YOU) return;
    if (link.awaitingDeal) link.deal();
    else mine({ type: 'next' } as Action);
  }, [toDeal, link, mine]);

  const record = useMemo(() => recordSoFar(engine, game, 'medium', net.game.levels), [engine, game, net.game.levels]);

  // Not dealt yet, the table already says the rules it will be dealt by: its scoreboard's target is one of them.
  const shown = useMemo(() => {
    const entry = link.awaitingDeal ? rulesToDeal(net.game.game, rulesDrawn(net.game)) : null;
    return entry ? engine.apply(game, entry as unknown as Action) : game;
  }, [link.awaitingDeal, net.game, engine, game]);

  return { game: shown, shownTrick, thinking, anim, settled, dealShown, still, event, toDeal, owing, link, emit, mine, deal, record };
}

/**
 * A simultaneous choice (Hearts' pass, Ninety-Nine's bid): everyone chooses at once, but the engine takes them one
 * seat at a time, so yours is held like a premove, chosen the moment the hand is dealt and sent when the engine
 * reaches your seat. Nobody waits in a queue to think (docs/flows.md: simultaneous decisions).
 *
 * `open` says the choice is yours to make now (the phase, and you haven't made it); `due` that the engine has
 * reached your seat for it. Returns the queued choice, and `choose`, which sends it at once when it is due and holds
 * it otherwise. The hold clears with each new hand.
 */
export function useQueuedChoice<C>(handKey: string, open: boolean, due: boolean, send: (choice: C) => void): { queued: C | null; choose(choice: C): void } {
  const [queued, setQueued] = useState<C | null>(null);
  useEffect(() => setQueued(null), [handKey]);
  const choose = useCallback(
    (choice: C) => {
      if (!open) return;
      if (due) send(choice);
      else setQueued(() => choice);
    },
    [open, due, send],
  );
  useEffect(() => {
    if (queued === null || !due || !open) return;
    setQueued(null);
    send(queued);
  }, [queued, due, open, send]);
  return { queued, choose };
}
