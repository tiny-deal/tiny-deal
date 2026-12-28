// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Premoves, lichess style: pick a card while it is not your turn and it plays
 * itself the moment your turn arrives, after a short beat so the card that
 * made it your turn has landed first. An illegal premove (you must follow
 * suit and it does not) is simply dropped, and so is one whose card has
 * left the hand or whose deal has ended.
 */
import { useEffect, useRef, useState } from 'react';
import type { Card } from '../engine/cards';

export function usePremove(opts: {
  /** It is your turn and the table is quiet: a queued card may go now. */
  ready: boolean;
  legal: readonly Card[];
  hand: readonly Card[];
  /** Milliseconds between the turn arriving and the card leaving the hand. */
  delay: number;
  /** Changes whenever a new deal or hand starts. */
  resetKey: string | number;
  play(card: Card): void;
}) {
  const { ready, legal, hand, delay, resetKey } = opts;
  const [premove, setPremove] = useState<Card | null>(null);
  const playRef = useRef(opts.play);
  playRef.current = opts.play;

  useEffect(() => setPremove(null), [resetKey]);
  useEffect(() => {
    if (premove !== null && !hand.includes(premove)) setPremove(null);
  }, [hand, premove]);

  const legalKey = legal.join(',');
  useEffect(() => {
    if (!ready || premove === null) return;
    if (!legalKey.split(',').includes(premove)) {
      setPremove(null);
      return;
    }
    const id = window.setTimeout(() => {
      setPremove(null);
      playRef.current(premove);
    }, delay);
    return () => window.clearTimeout(id);
  }, [ready, premove, legalKey, delay]);

  return { premove, setPremove };
}
