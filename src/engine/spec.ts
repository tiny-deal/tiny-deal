// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the rest of the app needs to know about a game, so that nothing outside
 * `src/engine` has to name four of them.
 *
 * The one fact this leans on: **a game is completely described by its seed, the
 * seat that dealt first, and the actions since.** That is already what the
 * engines replay from and what localStorage holds; a `GameSpec` just puts the
 * four games behind one shape, which is what lets the session restore, the
 * persistence and (later) the multiplayer log be written once instead of four
 * times. See `docs/multiplayer.md`.
 *
 * Deliberately *not* here: anything visual, anything about difficulty, and any
 * knowledge of what a trick is. A spec is four functions and a seat count.
 */

import type { HouseRules } from './houseRules';

export interface GameRecord<Action> {
  readonly seed: number;
  /** The seat that dealt the *first* hand, not the current one. */
  readonly dealer: number;
  readonly actions: readonly Action[];
}

export interface GameSpec<State, Action> {
  readonly seats: number;
  /** Its house rules, if it declares any (houseRules.ts). */
  readonly house?: HouseRules;
  newGame(seed: number, dealer: number): State;
  /** Apply one action. Throws if it is not legal, as each engine's does. */
  apply(state: State, action: Action): State;
  replay(record: GameRecord<Action>): State;
  /** The complete record of this state, ready to save or send. */
  record(state: State): GameRecord<Action>;
}

/**
 * The dealer a brand-new game starts with. You deal last on the first hand of
 * every game here, which puts the first deal on the seat to your right.
 */
export function firstDealer(seats: number): number {
  return seats - 1;
}

/**
 * The dealer a game *started* with, worked back from where the deal has got
 * to: each completed hand moved it on by one seat. Games that deal once per
 * game (German Whist) never need this.
 */
export function dealerAtStart(dealer: number, handIndex: number, seats: number): number {
  return (((dealer - handIndex) % seats) + seats) % seats;
}

/**
 * A spec that shows the game from seat `me`'s chair: its states are rotated so
 * `me` is seat 0, which is where every table draws "you". The engine only ever
 * sees the real table — each apply turns the state back, applies, and turns
 * it round again — because the next hand is dealt by absolute seat. Records
 * are the real game's, so they are the same from every chair.
 */
export function rotatedSpec<State, Action>(
  spec: GameSpec<State, Action>,
  rotate: (state: State, by: number) => State,
  me: number,
): GameSpec<State, Action> {
  if (me === 0) return spec;
  const toMe = (s: State) => rotate(s, me);
  const toTable = (s: State) => rotate(s, spec.seats - me);
  return {
    seats: spec.seats,
    house: spec.house,
    newGame: (seed, dealer) => toMe(spec.newGame(seed, dealer)),
    apply: (state, action) => toMe(spec.apply(toTable(state), action)),
    replay: (record) => toMe(spec.replay(record)),
    record: (state) => spec.record(toTable(state)),
  };
}

/**
 * What the table needs to know about dealing and winning, beyond the engine's
 * four functions: who the table is waiting on to deal, and how a finished
 * game came out (docs/flows.md: the Dealer; between games).
 *
 * Every function reads seats straight off the state it is given, so each
 * works as well on a room's rotated game as on the real one: rotated in,
 * local seats out. A room turns them back with `+ me` before they go on the
 * wire.
 */
export interface Dealing<State> {
  /** The seat that dealt the hand on the table. Once the game is over, the one that dealt the last hand. */
  dealer(state: State): number;
  /** Between hands, the seat that deals the next one. Null while a hand is being played, once the game is over, and always for a game dealt once. */
  nextDealer(state: State): number | null;
  /** Once the game is over, every seat that won it: a team is both its seats, a tie is everyone tied. Empty before. */
  winners(state: State): number[];
  /** Each seat's score, for the scoreboard: a team's on both its seats. */
  scores(state: State): number[];
}

export type TableSpec<State, Action> = GameSpec<State, Action> &
  Dealing<State> & {
    /**
     * For a game with no points (Knockout Whist): each seat's place once it is over, shared by those who tie, and what
     * the podium says beside it in place of a score.
     */
    readonly standings?: (state: State) => readonly { readonly place: number; readonly says: string }[];
    /**
     * For a game that seats a range (a Table Rule): the same spec for a table of `seats`. The room says how many sit
     * before the log does, so a game not yet dealt already has its seats; its record says nothing of them until the
     * Dealer's entry does (houseRules.ts).
     */
    readonly at?: (seats: number) => TableSpec<State, Action>;
  };

/** A game's spec at a table of `seats`: its own, unless it seats a range. */
export function specAt<State, Action>(spec: TableSpec<State, Action>, seats: number): TableSpec<State, Action> {
  return seats === spec.seats || !spec.at ? spec : spec.at(seats);
}
