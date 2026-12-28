// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The trick a four- or two-seat table shows (the design review's round 9, Astra): what is painted and where its
 * papers lie are two questions, because the engine empties the trick before the table has finished showing it.
 * Pure: no hooks, timers, measurements or game phases.
 */
import type { Card } from '../../engine/cards';

export interface TrickPlay {
  seat: number;
  card: Card;
}

export interface CompletedTrick {
  plays: readonly TrickPlay[];
  winner: number;
}

export interface TrickView {
  /** The hand the papers' rest poses are keyed on (not an animation sequence). */
  hand: number;
  /** The cards painted now, in play order. */
  plays: readonly TrickPlay[];
  /** The plays that set the papers' poses: during a sweep the painted trick is already empty, the poses are not. */
  posePlays: readonly TrickPlay[];
  /** Set only while the finished trick is shown. */
  winner: number | null;
}

/** The trick on show: the finished one while it is shown, else the live one; poses held by `sweeping` while it goes. */
export function trickView(hand: number, live: readonly TrickPlay[], shown: CompletedTrick | null | undefined, sweeping?: readonly TrickPlay[]): TrickView {
  const plays = shown?.plays ?? live;
  return { hand, plays, posePlays: plays.length === 0 && sweeping !== undefined ? sweeping : plays, winner: shown?.winner ?? null };
}

/** The tricks a seat has won and the table has put away: not the one still shown in the middle. For its pile (TrickPile). */
export function wonTricks<T extends { readonly winner: number }>(tricks: readonly T[], cardsOf: (trick: T) => readonly Card[], shown: readonly Card[] | null, seat: number): Card[][] {
  const inMiddle = new Set<Card>(shown ?? []);
  return tricks.filter((t) => t.winner === seat && !cardsOf(t).some((card) => inMiddle.has(card))).map((t) => [...cardsOf(t)]);
}

/** The cards of a trick kept as plays. */
export const cardsPlayed = (trick: { readonly plays: readonly TrickPlay[] }): Card[] => trick.plays.map((p) => p.card);
