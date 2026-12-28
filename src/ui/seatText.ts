// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Naming a seat and then saying what it is doing.
 *
 * "You" takes the plural form of a verb — "You deal", not "You deals" — and
 * every game's narration names a seat and then puts a verb after it, so every
 * game needs this. Three of the four shipped the same line wrong ("You
 * deals.") because the name and the verb were written apart from each other,
 * each correct on its own. `does` keeps them together, so there is nowhere
 * left for them to disagree.
 */
export interface SeatText<S extends number> {
  /** A seat's name on its own. */
  name(seat: S): string;
  /**
   * A seat and its verb, agreeing. Third person singular is the stem plus an s
   * for every verb these games need — deals, takes, wins, shoots, picks — and
   * "you" takes the bare stem. Pass `third` for an irregular ('are', 'is').
   */
  does(seat: S, bare: string, third?: string): string;
  /** Just the agreeing verb, for a sentence that names the seat elsewhere. */
  verb(seat: S, bare: string, third?: string): string;
}

export function seatText<S extends number>(names: Record<S, string>, you: S): SeatText<S> {
  const verb = (seat: S, bare: string, third?: string) => (seat === you ? bare : (third ?? `${bare}s`));
  return {
    name: (seat) => names[seat],
    does: (seat, bare, third) => `${names[seat]} ${verb(seat, bare, third)}`,
    verb,
  };
}
