// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Runs post-game analysis in a worker once a deal is over, and exposes a
 * review cursor for stepping through the positions one card at a time.
 *
 * Each step plays one card. When a card completes a trick the table first
 * shows the finished trick (the "linger" state), and the next step clears it
 * and shows the following decision. Lines from the explanation panel step
 * the same way.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { GameAnalysis, MoveAnalysis } from '../analysis/analyze';
import type { Card } from '../engine/cards';
import { replay, type GameState, type Trick } from '../engine/germanWhist';
import type { AnalyzeRequest, AnalyzeResponse } from './analysisWorker';
import { FEATURES } from './features';

export type LineKind = 'played' | 'best';

/** A point in the review: `n` cards applied; `linger` shows the trick those cards just completed. */
interface Cursor {
  n: number;
  linger: boolean;
}

export interface LineCursor {
  which: LineKind;
  cursor: Cursor;
}

export interface Review {
  /** Index of the move at the decision being reviewed (the game move, not a line card). */
  moveIndex: number;
  /** The position to draw. */
  state: GameState;
  /** A just-completed trick to leave on the table, if lingering. */
  shownTrick: Trick | null;
  /** Grading of the decision, when the shown position *is* that decision point. */
  annotation: MoveAnalysis | null;
  /** When set, the shown state is along one of the explanation lines. */
  line: { which: LineKind; cardsIn: number; trickIndex: number | null } | null;
}

export interface AnalysisController {
  analysis: GameAnalysis | null;
  analyzing: boolean;
  review: Review | null;
  /** Jump to the decision before game move `i`; null returns to the live table. */
  goTo(i: number | null): void;
  /** Step one card forward or back (through a line if one is open). */
  step(delta: number): void;
  /** Show the completed trick `trick` (0-based) of a line; null returns to the decision. */
  goToLine(which: LineKind, trick: number): void;
  leaveLine(): void;
  byMove: Map<number, MoveAnalysis>;
}

/** Does applying card number `n` (1-based) of `cards` on top of `base` complete a trick? */
function completesTrick(base: GameState, cards: readonly Card[], n: number): boolean {
  void cards;
  // A trick completes on every second card counted from the base's partial trick.
  return n > 0 && (base.trick.length + n) % 2 === 0;
}

/**
 * One visual step over `cards` played on top of `base`. The sequence is:
 * (0) → (1) → … where a trick-completing card is shown twice: first with the
 * trick still on the table (linger), then with the board cleared. Returns
 * null when stepping past the end.
 */
function advance(c: Cursor, delta: number, base: GameState, cards: readonly Card[]): Cursor | null {
  const len = cards.length;
  const done = (n: number) => completesTrick(base, cards, n);
  if (delta > 0) {
    if (c.linger) return c.n < len ? { n: c.n, linger: false } : null;
    if (c.n >= len) return null;
    const n = c.n + 1;
    return { n, linger: done(n) };
  }
  if (c.linger) return { n: c.n - 1, linger: false };
  if (c.n === 0) return c;
  if (done(c.n)) return { n: c.n, linger: true };
  return { n: c.n - 1, linger: false };
}

export function useAnalysis(game: GameState, enabled: boolean = FEATURES.analysis): AnalysisController {
  const [result, setResult] = useState<{ key: string; analysis: GameAnalysis } | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [lineCursor, setLineCursor] = useState<LineCursor | null>(null);

  const worker = useMemo(
    () => (enabled ? new Worker(new URL('./analysisWorker.ts', import.meta.url), { type: 'module' }) : null),
    [enabled],
  );

  const key = `${game.seed}:${game.firstLeader}:${game.moves.length}`;
  const analysis = result?.key === key ? result.analysis : null;

  useEffect(() => {
    if (game.phase !== 'over') {
      setCursor(null);
      setLineCursor(null);
    }
  }, [game.phase, game.seed]);

  useEffect(() => {
    if (!worker || game.phase !== 'over' || analysis !== null) return;
    setAnalyzing(true);
    const id = Date.now();
    const onMessage = (e: MessageEvent<AnalyzeResponse>) => {
      if (e.data.type !== 'analyze' || e.data.id !== id) return;
      setResult({ key, analysis: e.data.analysis });
      setAnalyzing(false);
    };
    worker.addEventListener('message', onMessage);
    const req: AnalyzeRequest = {
      type: 'analyze',
      id,
      seed: game.seed,
      firstLeader: game.firstLeader,
      moves: [...game.moves],
    };
    worker.postMessage(req);
    return () => worker.removeEventListener('message', onMessage);
  }, [game, analysis, key, worker]);

  const byMove = useMemo(() => {
    const m = new Map<number, MoveAnalysis>();
    for (const a of analysis?.moves ?? []) m.set(a.moveIndex, a);
    return m;
  }, [analysis]);

  const start = useMemo(() => replay(game.seed, game.firstLeader, []), [game.seed, game.firstLeader]);

  const review = useMemo<Review | null>(() => {
    if (!enabled || cursor === null || game.phase !== 'over') return null;
    const moveIndex = Math.max(0, Math.min(cursor.n, game.moves.length - 1));
    const decision = replay(game.seed, game.firstLeader, game.moves.slice(0, moveIndex));
    const annotation = byMove.get(moveIndex) ?? null;
    const ex = annotation?.explanation;

    if (lineCursor && ex) {
      const l = lineCursor.which === 'played' ? ex.playedLine : ex.bestLine;
      const n = Math.max(0, Math.min(lineCursor.cursor.n, l.cards.length));
      const state = n === 0 ? decision : replay(game.seed, game.firstLeader, [...game.moves.slice(0, moveIndex), ...l.cards.slice(0, n)]);
      const linger = lineCursor.cursor.linger && n > 0 && completesTrick(decision, l.cards, n);
      const trickIndex = n === 0 ? null : l.cardsAfterTrick.findIndex((c) => c >= n);
      return {
        moveIndex,
        state,
        shownTrick: linger ? state.tricks[state.tricks.length - 1]! : null,
        annotation: n === 0 ? annotation : null,
        // At the start of a line we are simply at the decision point.
        line: n === 0 ? null : { which: lineCursor.which, cardsIn: n, trickIndex: trickIndex === -1 ? null : trickIndex },
      };
    }

    const linger = cursor.linger && cursor.n > 0 && completesTrick(start, game.moves, cursor.n);
    const state = linger ? replay(game.seed, game.firstLeader, game.moves.slice(0, cursor.n)) : decision;
    return {
      moveIndex,
      state,
      shownTrick: linger ? state.tricks[state.tricks.length - 1]! : null,
      annotation: linger ? null : annotation,
      line: null,
    };
  }, [enabled, cursor, lineCursor, game, byMove, start]);

  const goTo = useCallback((i: number | null) => {
    setLineCursor(null);
    setCursor(i === null ? null : { n: i, linger: false });
  }, []);

  const goToLine = useCallback(
    (which: LineKind, trick: number) => {
      const moveIndex = Math.max(0, Math.min(cursor?.n ?? 0, game.moves.length - 1));
      const ex = byMove.get(moveIndex)?.explanation;
      if (!ex) return;
      const l = which === 'played' ? ex.playedLine : ex.bestLine;
      const n = l.cardsAfterTrick[Math.max(0, Math.min(trick, l.cardsAfterTrick.length - 1))] ?? 0;
      setLineCursor({ which, cursor: { n, linger: true } });
    },
    [cursor, byMove, game.moves.length],
  );

  const leaveLine = useCallback(() => setLineCursor(null), []);

  const step = useCallback(
    (delta: number) => {
      if (lineCursor) {
        const moveIndex = Math.max(0, Math.min(cursor?.n ?? 0, game.moves.length - 1));
        const ex = byMove.get(moveIndex)?.explanation;
        if (!ex) return;
        const l = lineCursor.which === 'played' ? ex.playedLine : ex.bestLine;
        const decision = replay(game.seed, game.firstLeader, game.moves.slice(0, moveIndex));
        if (delta < 0 && lineCursor.cursor.n === 0) {
          setLineCursor(null); // stepping back off the start of a line returns to the decision
          return;
        }
        const next = advance(lineCursor.cursor, delta, decision, l.cards);
        if (next !== null) setLineCursor({ ...lineCursor, cursor: next });
        return;
      }
      setCursor((c) => {
        // From the live table, stepping back lands on the final trick, still on the table.
        if (c === null) return delta < 0 ? { n: game.moves.length, linger: true } : null;
        return advance(c, delta, start, game.moves); // null = past the end: back to live
      });
    },
    [lineCursor, cursor, byMove, game, start],
  );

  return { analysis, analyzing, review, goTo, step, goToLine, leaveLine, byMove };
}
