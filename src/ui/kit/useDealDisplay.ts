// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a deal under way has put on the table, one owner for every game (the design review's round 9, step 5): how
 * many of your dealt backs have landed, how many have landed at each other seat, and how many have left the pack.
 * dealRound (useTableMotion) reports into it through `report` (and `setThrown`); the table resets it in its new-hand layout effect,
 * declared before its event effect (rule 2).
 */
import { useCallback, useState } from 'react';

export function useDealDisplay(undealt: boolean, dealing: boolean) {
  /** Your dealt cards that have landed, drawn as backs until the pick-up. */
  const [dealtBacks, setDealtBacks] = useState(0);
  /** Each seat's landed backs while a deal is in the air; null once it is done; undefined before a deal reports. */
  const [backsLanded, setBacksLanded] = useState<readonly number[] | null | undefined>(undefined);
  /** Cards that have left the pack in the deal running now; null between deals. */
  const [thrown, setThrown] = useState<number | null>(null);
  const reset = useCallback(() => {
    setDealtBacks(0);
    setBacksLanded(undefined);
    setThrown(null);
  }, []);
  /** A seat's backs on show: none before the deal, the landed ones during it, all of `held` after. */
  const visibleBacks = (seat: number, held: number) => {
    if (undealt) return 0;
    // A deal under way that hasn't reported yet shows nothing landed, not the whole hand (Astra, round 10).
    if (backsLanded === undefined) return dealing ? 0 : held;
    if (backsLanded === null) return held;
    return Math.min(backsLanded[seat] ?? 0, held);
  };
  /** The places its fan lays out: the full hand while it is dealt, so every back has its destination. */
  const slots = (seat: number, held: number) => (dealing || Array.isArray(backsLanded) ? held : visibleBacks(seat, held));
  return {
    dealtBacks,
    thrown,
    setThrown,
    reset,
    visibleBacks,
    slots,
    /** dealRound's landing callbacks; a game that counts the pack passes `onThrown` (setThrown) itself. */
    report: { onLanded: setDealtBacks, onSeatsLanded: setBacksLanded },
  };
}
