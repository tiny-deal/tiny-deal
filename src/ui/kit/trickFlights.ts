// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The ordinary physical behaviour of a trick (the design review's round 9, Astra, step 2): a played card flies to its
 * paper and lands at its pose; the winner takes the trick away as one packet. Games decide when to play or sweep, and
 * where won tricks go; this owns the flights' bookkeeping. Build it inside the stamped event's layout effect:
 * building it measures nothing, only `play` and `sweep` do.
 */
import type { useTableMotion } from '../motion/useTableMotion';
import { angleAt, poseIn, sweepPacket } from './trickMotion';
import type { Card } from '../../engine/cards';
import type { CompletedTrick, TrickPlay, TrickView } from './trickView';

type TableMotion = ReturnType<typeof useTableMotion>;

export function trickFlights({ table, root, view, seq, you, posed = true }: {
  table: TableMotion;
  root: HTMLElement | null;
  /** The trick on show this render (trickView). */
  view: TrickView;
  seq: number;
  /** Your seat, after a room's rotation. */
  you: number;
  /** false where the slot itself carries the whole pose (Oh Sh*t's pile): no paper pose on top of it. */
  posed?: boolean;
}) {
  const { motion, rect, lieIn, hide, landing, takeFrom } = table;

  /** A card from its seat (yours from where you tapped it) to its paper, at the slot's angle plus its rest pose. */
  function play({ seat, card }: TrickPlay): void {
    // A remembered tap is only ever yours: another seat's card must never fly from where you tapped a same-named one. It
    // leaves from its own place if its hand is face up (OpenHand.tsx), or the middle of its backs.
    const tapped = seat === you ? takeFrom(card) : (lieIn(card, `seat-${seat}`) ?? undefined);
    const from = tapped?.rect ?? rect(seat === you ? 'hand' : `seat-${seat}`);
    const slot = `slot-${seat}`;
    // Every measure before any card is hidden.
    const to = posed ? (rect(`paper-${seat}`) ?? rect(slot)) : rect(slot);
    const toAngle = angleAt(root, slot) + (posed ? poseIn(view.hand, view.posePlays, seat).angle : 0);
    // The hand this flight belongs to, taken now: a flight that lands in the next hand reveals nothing.
    const land = landing();
    hide([card]);
    void motion.fly({ card, from, to, kind: 'play', seed: seq, fromAngle: tapped?.angle, fromElev: tapped && 'raised' in tapped && tapped.raised ? 'raised' : 'rest', toAngle }).then(() => land([card]));
  }

  /**
   * The winner gathers the trick over their own card, turns it down and takes it to `pileAnchor` as one packet.
   * Resolves once it has landed; a game doing more after that guards it with currentHand() itself.
   */
  async function sweep(trick: CompletedTrick, pileAnchor: string): Promise<void> {
    const { plays, winner } = trick;
    const last = plays[plays.length - 1];
    if (!last) return;
    const land = landing();
    // Each card to its own place on the pile, turned as it lies there: every other trick lies across.
    const to = (card: Card) => lieIn(card, pileAnchor) ?? { rect: rect(pileAnchor), angle: 0 };
    const { cards, landed } = sweepPacket({ motion, root, rect, plays, winner, to, hand: view.hand, duration: motion.timing.gather, seq, posed });
    hide(cards);
    await landed;
    land(cards);
  }

  return { play, sweep };
}
