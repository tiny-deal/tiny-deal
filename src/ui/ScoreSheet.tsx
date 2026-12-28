// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The log's score sheet (docs/design.md → The scoreboard): the strip's
 * columns again, with a row per hand, that hand's points small above the
 * running total, and the next row left empty for the hand in progress.
 */
import type { CSSProperties } from 'react';
import { useCopy } from './Felt';

/** A hand's points as a score sheet writes them: signed, and nothing for none. */
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '');
const total = (n: number) => (n < 0 ? `−${-n}` : String(n));

export function ScoreSheet({
  caption,
  names,
  hands,
  live,
}: {
  caption: string;
  /** Column names, starting with you, as the strip has them. */
  names: readonly string[];
  /** Each finished hand's points, one per column. */
  hands: readonly (readonly number[])[];
  /** A hand is in progress (or about to be dealt): leave its row empty. */
  live: boolean;
}) {
  const run = names.map(() => 0);
  const rows = hands.map((h) => h.map((pts, i) => ({ pts, total: (run[i] = run[i]! + pts) })));
  return (
    <section>
      <h3 className="sheet__section-title">{caption}</h3>
      <div className="scoresheet" style={{ '--cols': names.length } as CSSProperties} role="table" aria-label="Score by hand">
        <span className="scoresheet__hd" role="columnheader" aria-label="Hand" />
        {names.map((n, i) => (
          <span key={i} className={`scoresheet__hd ${i === 0 ? 'scoresheet__hd--me' : ''}`} role="columnheader">
            {n}
          </span>
        ))}
        {rows.map((r, h) => (
          <Row key={h} n={h + 1} cells={r} />
        ))}
        {live && <Row n={rows.length + 1} cells={names.map(() => null)} />}
      </div>
    </section>
  );
}

function Row({ n, cells }: { n: number; cells: readonly ({ pts: number; total: number } | null)[] }) {
  return (
    <>
      <span className="scoresheet__n" role="rowheader">
        {n}
      </span>
      {cells.map((c, i) => (
        <span key={i} className="scoresheet__cell" role="cell">
          <span className="scoresheet__pts">{c ? signed(c.pts) : ''}</span>
          <span className="scoresheet__total">{c ? total(c.total) : ''}</span>
        </span>
      ))}
    </>
  );
}

/** The log's footer: the deal it is the history of, and a link to play it again. */
export function LogFoot({ what, seed, link }: { what: 'deal' | 'game'; seed: number; link: string }) {
  const [copied, copy] = useCopy();
  return (
    <div className="logfoot">
      <span className="logfoot__seed">
        {what === 'deal' ? 'Deal' : 'Game'} <code>#{seed}</code>
      </span>
      <button type="button" className="btn btn--quiet logfoot__copy" onClick={() => void copy(link)} aria-label={copied ? undefined : `Copy link to this ${what}`}>
        {copied ?? 'Copy link'}
      </button>
    </div>
  );
}
