// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Your hand as drawn (the design review's round 9, step 6): one even arc; a card a flight carries is a ghost holding
 * its place (rule 4), or a back while it is dealt and not yet picked up; every other card is drawn as the game says.
 * What the hand does (selection, confirmation, premoves) is the game's; this is only what is drawn.
 */
import type { CSSProperties, ReactNode, Ref } from 'react';
import type { Card } from '../../engine/cards';
import { CardBack, CardView, type CardViewProps } from '../CardView';
import { fanStyle } from './Kit';

/** What the game says about one card of the hand: CardView's props, less what the fan owns. */
export type HandCard = Omit<CardViewProps, 'card' | 'size' | 'style' | 'ghost' | 'arriveDelay'>;

export function HandFan({ handRef, className, style, cards, spread, hidden, dealtBacks, arriving, showHidden = false, draw }: {
  handRef: Ref<HTMLDivElement>;
  className: string;
  style?: CSSProperties;
  cards: readonly Card[];
  /** Degrees per card; the arc's default when left out. */
  spread?: number;
  hidden: ReadonlySet<Card>;
  /** Your dealt cards that have landed: drawn as backs until the pick-up. */
  dealtBacks: number;
  arriving: ReadonlyMap<Card, number>;
  /** Draw every card face up and still, flights or none (German Whist's review). */
  showHidden?: boolean;
  draw(card: Card, i: number): HandCard;
}): ReactNode {
  return (
    <div ref={handRef} className={className} data-anchor="hand" aria-label="Your hand" style={style}>
      {cards.map((card, i) => {
        const arc = fanStyle(i, cards.length, spread);
        // In the air, or dealt and not yet picked up.
        if (hidden.has(card) && !showHidden)
          return i < dealtBacks ? <CardBack key={card} size="hand" flipKey={card} style={arc} /> : <CardView key={card} card={card} size="hand" ghost style={arc} />;
        return <CardView key={card} card={card} size="hand" style={arc} arriveDelay={showHidden ? undefined : arriving.get(card)} {...draw(card, i)} />;
      })}
    </div>
  );
}
