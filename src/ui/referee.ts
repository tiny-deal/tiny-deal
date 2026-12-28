// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What scripts/reference-match.mts asks of a game to choose its reference match (docs/plans/21-reference-matches.md):
 * how it is played out, which decision types a match must hold, and how crowded a table is. The first games' referees
 * are in that script; a new game's is `referee.ts` beside its table. Types only.
 */
export interface Referee<S, A> {
  /** Where its reference.json goes. */
  out: string;
  /** Every decision type, in the order the page lists them. */
  kinds: readonly string[];
  start(seed: number): { state: S; dealer: number };
  over(s: S): boolean;
  /** The move of whoever is to move, by the app's AIs. */
  act(s: S, rng: () => number): A;
  apply(s: S, a: A): S;
  /**
   * The decision types this action shows, given the table before it and after. A decision of yours is shown as you
   * make it (the table before the action); anything else, as it lands (after).
   */
  kindsOf(before: S, action: A, after: S): { kind: string; at: 'before' | 'after' }[];
  /** How crowded the table is after the action (higher is more); 0 where it cannot be the most crowded. */
  clutter(after: S): number;
  /** Where the page's summary goes (public/design/review/<game>/match.json). */
  page: string;
  /** What this action was, in a few words, for the page's step line. */
  label(before: S, action: A, after: S): string;
  /** The hand the table is on (1-based), for the page's jumps. */
  hand(s: S): number;
}
