// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Another seat's hand, face down (the design review's round 9, step 5). One invariant: during a deal every
 * destination already exists. The fan is laid out for the hand it will hold (`slots`), each place marked for the
 * deal's flights (`data-deal-slot`, useTableMotion's dealRound); a back shows only once it has landed (`visible`).
 * So each back is thrown at its own place, never faded at the seat's middle, and the fan never re-spaces under it.
 */
import type { CSSProperties } from 'react';
import { CardBack } from '../CardView';
import { fanStyle } from './Kit';

export function BackFan({ anchor, visible, slots, spread, layout, className = '', label }: {
  anchor: string;
  /** Backs shown now. */
  visible: number;
  /** Places laid out: the hand's full size while it is dealt, else `visible`. */
  slots: number;
  /** Degrees per card of the fan. */
  spread: number;
  /**
   * across: the kit's hand across, each place a back-sized wrapper carrying the fan's angle (.kit-backs);
   * side: a side seat's stack (.kit-side, --n and --i for its curl); plain: bare backs, for a game's own fan (Oh Sh*t).
   */
  layout: 'across' | { side: 'left' | 'right' | 'top' } | { plain: string };
  className?: string;
  label?: string;
}) {
  const shown = (i: number) => (i < visible ? 'visible' : 'hidden');
  const places = Array.from({ length: slots }, (_, i) => i);
  const aria = label ?? `${visible} cards`;
  if (layout === 'across')
    return (
      <div role="group" className={`kit-backs ${className}`} data-anchor={anchor} aria-label={aria}>
        {places.map((i) => (
          <span key={i} className="kit-deal-back" data-deal-slot="" style={{ ...fanStyle(i, slots, spread), visibility: shown(i) }}>
            <CardBack size="mini" />
          </span>
        ))}
      </div>
    );
  if ('side' in layout)
    return (
      <div role="group" className={`kit-side kit-side--${layout.side} ${className}`} data-anchor={anchor} aria-label={aria} style={{ '--n': slots } as CSSProperties}>
        {places.map((i) => (
          <span key={i} className="kit-side__card" data-deal-slot="" style={{ '--i': i, ...fanStyle(i, slots, spread), visibility: shown(i) } as CSSProperties}>
            <CardBack size="mini" />
          </span>
        ))}
      </div>
    );
  return (
    <div className={`${layout.plain} ${className}`} data-anchor={anchor} aria-label={aria}>
      {places.map((i) => (
        <CardBack key={i} size="mini" dealSlot style={{ ...fanStyle(i, slots, spread), visibility: shown(i) }} />
      ))}
    </div>
  );
}
