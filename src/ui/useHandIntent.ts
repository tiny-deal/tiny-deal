// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What you are trying to do with your hand, the ordinary way, one owner for every game (the design review's round 9,
 * step 7): a lifted card, confirm or direct play, premoves, the lone legal card lifted for you, and where you tapped
 * (so the card flies from under your finger). A game's exceptional taps (Hearts' pass, Ninety-Nine's bid, Euchre's
 * discard) come first in its own handler and fall through to `tap` for an ordinary play; this never learns them.
 */
import { useEffect, useLayoutEffect, useState } from 'react';
import type { Card } from '../engine/cards';
import { useLoneCard } from './useLoneCard';
import { usePremove } from './usePremove';

export function useHandIntent({ hand, legal, hidden, playing, confirm, resetKey, delay, remember, elementFor, play }: {
  hand: readonly Card[];
  legal: readonly Card[];
  hidden: ReadonlySet<Card>;
  /** It is your turn to play a card, and the table is quiet. */
  playing: boolean;
  /** Plays are confirmed: a tap lifts, the Play button plays. */
  confirm: boolean;
  /** Changes whenever a new deal or hand starts: the lifted card and any premove drop. */
  resetKey: string;
  /** From your turn arriving to a premove leaving the hand. */
  delay: number;
  remember(card: Card, el: HTMLElement): void;
  elementFor(card: Card): HTMLElement | null;
  play(card: Card): void;
}) {
  const [selected, setSelected] = useState<Card | null>(null);
  // A lifted card survives the other seats' moves (it may be a premove in the making); it drops when it leaves the
  // hand, when the deal changes, or when confirming is switched. The new deal's drop is a layout effect, so a new hand
  // is never painted with the old one's card lifted (Astra, round 10).
  useLayoutEffect(() => setSelected(null), [confirm, resetKey]);
  useEffect(() => {
    if (selected !== null && !hand.includes(selected)) setSelected(null);
  }, [hand, selected]);
  const { premove, setPremove } = usePremove({
    ready: playing,
    legal,
    hand,
    delay,
    resetKey,
    play: (card) => {
      const el = elementFor(card);
      if (el) remember(card, el);
      play(card);
    },
  });
  // One legal card on your turn: lift it, so one tap on Play confirms it.
  useLoneCard({ on: confirm && playing && premove === null, legal: legal.filter((c) => !hidden.has(c)), selected, select: setSelected, turnKey: `${resetKey}:${hand.join()}` });

  /** A tap on a card you may play or premove. */
  const tap = (card: Card, el?: HTMLElement) => {
    if (el) remember(card, el);
    if (!playing) {
      if (premove === card) setPremove(null);
      else if (!confirm) {
        setSelected(null);
        setPremove(card);
      } else setSelected(selected === card ? null : card);
      return;
    }
    if (!confirm) {
      play(card);
      return;
    }
    // With confirm on, only the Play button plays: tapping the lifted card again lowers it, which is what a second
    // tap means on a phone.
    setSelected(selected === card ? null : card);
  };

  /** The Play (or Premove) button: with confirm on, the only thing that commits a lifted card. */
  const commit = (card: Card, el?: HTMLElement | null) => {
    if (!hand.includes(card) || hidden.has(card)) return;
    if (playing && !legal.includes(card)) return;
    if (el) remember(card, el);
    setSelected(null);
    if (playing) play(card);
    else setPremove(card);
  };

  return { selected, setSelected, premove, setPremove, tap, commit };
}
