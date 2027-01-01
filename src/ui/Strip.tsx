// SPDX-License-Identifier: AGPL-3.0-or-later
import type { CSSProperties, ReactNode } from 'react';

/**
 * One column of the score sheet (docs/design.md → The scoreboard): a player,
 * or a team where there are teams, their name over their running total, and
 * one small line under it for what decides the hand. `under` is either given
 * on every column of a game or on none, so a game's strip never changes height.
 */
export interface ScoreColumn {
  name: string;
  total: ReactNode;
  under?: ReactNode;
  /** At a hand's end (and the game's), what that hand just gave, beside the total. */
  delta?: number;
  me?: boolean;
  /** Out of the game: the name is struck through, and the rest quiet. */
  out?: boolean;
}

/** What a game's strip function gives the shell: the columns and the target. Line 2 is the game's events (events/LineTwo.tsx). */
export interface StripParts {
  columns: ScoreColumn[];
  target: readonly string[];
}

/** A hand's points, signed the way the scoreboard says them: +3, −10, +0. */
export function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '+0';
}

/**
 * The strip under the playing surface, set like a score sheet: a column per
 * player (starting with you, then round the table), then the rest of the
 * scoreboard. Fixed height, so the surface above never moves. Tapping it opens
 * the game log, when there is one.
 *
 * At a game, what just happened or what is wanted now (`status`) is not shown:
 * the felt says it (the action row, the seat the table waits on, the cards
 * themselves), and its line was worth more as card size (the owner,
 * 2026-10-04). It is still announced to a screen reader, from a line nobody
 * sees. Seating has no columns yet: it writes one line in their place
 * (`score`), and keeps its status line in sight, since room errors land there.
 *
 * The game's target (`target`) is a standard part
 * of every scoreboard, in the gutter left of the columns: *to 50*. A grab handle on the
 * strip's top edge says it pulls up into the log.
 */
export function Strip({
  columns,
  score,
  target,
  hand,
  meta,
  status,
  tone,
  onOpen,
}: {
  columns?: readonly ScoreColumn[];
  score?: ReactNode;
  target?: readonly string[];
  /** The hand being played (1 on), on the strip as `data-hand`: the strip no longer writes it, and the probes read it. */
  hand?: number;
  meta: ReactNode;
  status: ReactNode;
  tone?: 'you' | 'quiet';
  onOpen?(): void;
}) {
  const lines = (
    <>
      {columns ? (
        <span className="strip__board">
          {target && <Target lines={target} />}
          <ScoreColumns columns={columns} />
          {/* The same again, unseen, on the right: it keeps the columns centred on the strip. */}
          {target && <Target lines={target} mirror />}
        </span>
      ) : (
        <span className="strip__score">{score}</span>
      )}
      <span className="strip__meta">{meta}</span>
      <span className={`strip__status ${onOpen ? 'strip__status--unseen' : ''}`} role="status" aria-live="polite">
        {status}
      </span>
    </>
  );
  // Between games there is no log to open: the same strip, not a button.
  if (!onOpen) return <div className={`strip ${columns ? 'strip--paused' : 'strip--still'} ${tone ? `strip--${tone}` : ''}`}>{lines}</div>;
  return (
    <button type="button" className={`strip ${tone ? `strip--${tone}` : ''}`} onClick={onOpen} title="Open the game log" data-hand={hand}>
      <span className="strip__grab" aria-hidden="true" />
      {lines}
    </button>
  );
}

function Target({ lines, mirror }: { lines: readonly string[]; mirror?: boolean }) {
  return (
    <span className={`strip__target ${mirror ? 'strip__target--mirror' : ''}`} aria-hidden={mirror || undefined}>
      {lines.map((t) => (
        <span key={t}>{t}</span>
      ))}
    </span>
  );
}

function ScoreColumns({ columns }: { columns: readonly ScoreColumn[] }) {
  const under = columns.some((c) => c.under !== undefined);
  return (
    <span className={`strip__cols strip__cols--${columns.length}`} style={{ '--cols': columns.length } as CSSProperties}>
      {columns.map((c, i) => (
        <span key={i} className={`strip__col ${c.me ? 'strip__col--me' : ''} ${c.out ? 'strip__col--out' : ''}`}>
          <span className="strip__name">{c.out ? <s>{c.name}</s> : c.name}</span>
          <span className="strip__total">
            {c.total}
            {c.delta !== undefined && <span className="strip__delta">{signed(c.delta)}</span>}
            {under && c.delta === undefined && <span className="strip__under">{c.under ?? ''}</span>}
          </span>
        </span>
      ))}
    </span>
  );
}

/** One segment of the meta line; segments are separated by a dot. */
export function Seg({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return <span className={`strip__seg ${strong ? 'strip__seg--strong' : ''}`}>{children}</span>;
}
