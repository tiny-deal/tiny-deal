// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Another seat's hand, face up (the daily moonshot: docs/daily.md): upright whichever side it is on, so it reads as your
 * own does. The hand across is a row; a side seat's is a column, each card's index laid along the strip of it that shows.
 */
import type { CSSProperties } from 'react';
import type { Card } from '../../engine/cards';
import { CardView } from '../CardView';

export function OpenHand({ anchor, at, cards, out, label }: {
  anchor: string;
  at: 'left' | 'top' | 'right';
  /** In the order they lie. */
  cards: readonly Card[];
  /** Those already played, whose place is kept empty: a flight leaves from it. */
  out: readonly Card[];
  label: string;
}) {
  return (
    <div role="group" className={`openhand openhand--${at === 'top' ? 'row' : 'column'}`} data-anchor={anchor} aria-label={label} style={{ '--n': cards.length } as CSSProperties}>
      {cards.map((card, i) => (
        <CardView key={card} card={card} size="mini" style={{ '--i': i, ...(out.includes(card) ? { visibility: 'hidden' } : {}) } as CSSProperties} />
      ))}
    </div>
  );
}
