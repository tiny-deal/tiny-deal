// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A trick's slots, one per seat, there even when the trick is empty (rule 1). The slot owns the place, its paper the
 * card's rest pose, the card its face. The DOM is what each table drew by hand before (the design review's round 9,
 * steps 1 and 3): the same classes and anchors, so flights and CSS find the same things.
 */
import type { Card } from '../../engine/cards';
import { CardView } from '../CardView';
import { poseIn, TrickPaper } from './trickMotion';
import type { TrickView } from './trickView';

export function TrickSlots<S extends number>({ view, hidden, order, className, slotClass }: {
  view: TrickView;
  hidden: ReadonlySet<Card>;
  /** The slots' DOM order; which card lies on top comes from the plays, not from this. */
  order: readonly S[];
  /** The game's own classes (rule 8), not another game's geometry. */
  className: string;
  slotClass: (seat: S) => string;
}) {
  const { hand, plays, posePlays } = view;
  return (
    <div className={className}>
      {order.map((seat) => {
        const index = plays.findIndex((p) => p.seat === seat);
        const card = plays[index]?.card;
        return (
          // Later plays lie on top, flight or no flight (the card must not slip under the one it lands on).
          <div key={seat} data-anchor={`slot-${seat}`} style={{ zIndex: index + 1 }} className={slotClass(seat)}>
            <TrickPaper seat={seat} pose={poseIn(hand, posePlays, seat)}>
              {card !== undefined ? <CardView card={card} size="table" ghost={hidden.has(card)} /> : <div className="slot" />}
            </TrickPaper>
          </div>
        );
      })}
    </div>
  );
}

/** You at the bottom; play goes to your left, so 1 is west, 2 north, 3 east. */
export const CROSS_POSITION = { 0: 'bottom', 1: 'left', 2: 'top', 3: 'right' } as const;
export type CrossSeat = keyof typeof CROSS_POSITION;

/** The four-seat trick (Hearts, Euchre), on the kit's cross. */
export function TrickCross({ order, slotClass, ...rest }: Omit<Parameters<typeof TrickSlots<CrossSeat>>[0], 'slotClass'> & { slotClass: string }) {
  return <TrickSlots {...rest} order={order} slotClass={(seat) => `kit4__slot kit4__slot--${CROSS_POSITION[seat]} ${slotClass}`} />;
}
