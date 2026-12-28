// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Near-universal Euchre table conventions (docs/notebook.md, entries 134 and 136; the owner, 2026-10-14: follow the
 * conventions that approach universality, so that people partnering the app are not frustrated, and measure what
 * following them costs). Each is a spot, where the convention applies, and the actions that keep it.
 *
 *  partner-winner   last to play, partner already winning the trick, out of the led suit: don't trump it.
 *  lead-trump       partner named trump (not alone), my first lead of the hand: lead a trump.
 *  next             round two, the seat after the Dealer calling: call next (the turned-down suit's colour).
 *                   Measured only; a convention about which hands call, not one a single action can keep.
 */
import { effectiveSuit, partnerOf, sameColour, trickWinner, type Action, type EuchreView } from '../../engine/euchre';

export type Convention = 'partner-winner' | 'lead-trump' | 'next';

export interface Spot {
  convention: Convention;
  /** Whether `a` keeps the convention. */
  keeps(a: Action): boolean;
}

/** The convention that applies at `view`, if any, given the legal actions. */
export function conventionSpot(view: EuchreView, legal: readonly Action[]): Spot | null {
  const me = view.seat;
  const partner = partnerOf(me);
  if (view.phase === 'play' && view.trump !== null) {
    const trump = view.trump;
    const isTrump = (a: Action) => a.type === 'play' && effectiveSuit(a.card, trump) === trump;
    const players = view.sittingOut === null ? 4 : 3;
    if (view.trick.length === players - 1 && view.trick.length > 0) {
      const led = effectiveSuit(view.trick[0]!.card, trump);
      const following = legal.some((a) => a.type === 'play' && effectiveSuit(a.card, trump) === led);
      if (!following && trickWinner(view.trick, trump) === partner && legal.some((a) => !isTrump(a)) && legal.some(isTrump))
        return { convention: 'partner-winner', keeps: (a) => !isTrump(a) };
    }
    if (view.trick.length === 0 && view.maker === partner && !view.alone) {
      const ledBefore = view.tricks.some((t) => t.leader === me);
      if (!ledBefore && legal.some(isTrump)) return { convention: 'lead-trump', keeps: isTrump };
    }
  }
  if (view.phase === 'bid2' && me === (view.dealer + 1) % 4) {
    const next = sameColour(view.upcard[1] as never);
    return { convention: 'next', keeps: (a) => a.type !== 'call' || a.suit === next };
  }
  return null;
}
