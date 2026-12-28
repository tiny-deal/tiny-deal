// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Choosing some cards of your hand for something other than a play: Hearts' pass, Ninety-Nine's bid. A tap adds a card
 * or puts it back, the button says how many are still to choose, and the cards leave from where they lie lifted.
 *
 * In a table: `choose: choosing ? pick.tap : null` and `pick.has(card)` in `yourHand`, and `pick.buttons(…)` as
 * `t.action`'s first argument. `picked` is the app's state when the strip counts it too, or the table's own `useState`;
 * whoever holds it clears it on a new hand and once the cards are in.
 */
import type { ReactNode } from 'react';
import type { Card } from '../../engine/cards';

export interface Picked {
  picked: readonly Card[];
  onPick(cards: readonly Card[]): void;
}

export function pickOf({ count, picked, onPick, table }: Picked & {
  count: number;
  /** `useTrickTable`'s `t.table`. */
  table: { elementFor(card: Card): HTMLElement | null | undefined; remember(card: Card, el: HTMLElement): void };
}) {
  const send = (go: (cards: readonly Card[]) => void) => {
    // They leave from the lifted fan, where they are now, whenever they go in.
    for (const card of picked) {
      const el = table.elementFor(card);
      if (el) table.remember(card, el);
    }
    go(picked);
  };
  return {
    has: (card: Card) => picked.includes(card),
    tap: (card: Card) => onPick(picked.includes(card) ? picked.filter((x) => x !== card) : picked.length < count ? [...picked, card] : picked),
    /** The action slot's buttons: `say` is the word on the first once enough are chosen (*Pass left to Bea*). */
    buttons: (say: string, go: (cards: readonly Card[]) => void): ReactNode => (
      <div className="bid">
        <button type="button" className="btn btn--primary btn--play" disabled={picked.length !== count} onClick={() => send(go)}>
          {picked.length === count ? say : `Choose ${count - picked.length} more`}
        </button>
        {picked.length > 0 && (
          <button type="button" className="btn btn--pass" onClick={() => onPick([])}>
            Clear
          </button>
        )}
      </div>
    ),
  };
}
