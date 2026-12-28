// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Line 2 (docs/design.md): what you missed, as chips, since your last action.
 * One line, always: the strip never grows to hold more (the owner,
 * 2026-10-05). Newest on the right; when they don't fit, the oldest fade off
 * the left, and the log has them all.
 */
import { useLayoutEffect, useRef } from 'react';
import type { Chip } from './model';
import { ChipView } from './EventLog';
import { viewportVersion } from '../motion/Motion';

/** More than a phone line ever shows; the rest are the log's. */
const MOST = 14;

export function LineTwo({ chips, names }: { chips: readonly Chip[]; names: readonly string[] }) {
  const line = useRef<HTMLSpanElement>(null);
  const shown = chips.slice(-MOST);
  // Overflowing, the line hugs its right end and fades its left one; fitting, it is centred. Checked only when what
  // it says, or the window, changes: clearing the mark and reading the width forces a layout, and this ran after
  // every render of the table (scripts/bench/frames.mjs).
  const said = useRef('');
  useLayoutEffect(() => {
    const el = line.current;
    if (!el) return;
    const now = `${viewportVersion()}|${el.textContent ?? ''}`;
    if (now === said.current) return;
    said.current = now;
    el.dataset.over = '';
    if (el.scrollWidth > el.clientWidth + 1) el.dataset.over = 'true';
  });
  return (
    <span ref={line} className="line2" aria-label="Since your last move">
      {shown.map((c, i) => (
        <ChipView key={`${chips.length - shown.length + i}`} chip={c} names={names} />
      ))}
    </span>
  );
}
