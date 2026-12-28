// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The league (docs/backlog.md, the AI workshop): any agents, on
 * identical deals, rated. These are the shapes it plays through; a game
 * and its roster live beside them (whist.ts).
 */
import type { Rng } from '../engine/rng';
import type { Evaluation } from '../ai/probe';

/** What the league needs to know about a game. Seat 0 acts first on every deal. */
export interface LeagueGame<S, V, A> {
  readonly key: string;
  readonly seats: number;
  /** The deal for a seed: the same seed is the same cards in the same seats. */
  deal(seed: number): S;
  turn(s: S): number;
  over(s: S): boolean;
  view(s: S, seat: number): V;
  apply(s: S, a: A): S;
  /** Each seat's result at the end: points (1 a win, 0 a loss, ½ a draw) and margin, in the game's own units. */
  result(s: S): { points: number[]; margin: number[] };
  /** An action as a record stores it (records.md), for the league's logs. */
  record(a: A): unknown;
}

/**
 * A player on the league's roster. Its id carries a version (`hard@1`), and
 * a frozen agent's play is fixed for good: fingerprints.test.ts fails if it
 * changes, and the change must ship as a new version instead.
 *
 * Only a `privileged` agent (an oracle) is handed the whole state; every
 * other agent sees what its seat sees, and nothing else.
 */
export interface LeagueAgent<S, V, A> {
  readonly id: string;
  readonly frozen: boolean;
  readonly privileged: boolean;
  /** One line on what it is, for the roster. */
  readonly about: string;
  /** Duplicate pairs its fingerprint plays (fingerprint.ts); fewer for an agent too slow for six. */
  readonly fingerprintPairs?: number;
  /** The fingerprint test's time limit for an agent slow even at one pair (default 60 s). */
  readonly fingerprintMs?: number;
  act(input: { view: V; state: S | null; seat: number; rng: Rng }): A;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type AnyGame = LeagueGame<any, any, any>;
export type AnyAgent = LeagueAgent<any, any, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface League {
  game: AnyGame;
  agents: Readonly<Record<string, AnyAgent>>;
  /**
   * The reference panel (docs/league.md, the ledger): a few frozen agents spanning the field, each with its rating
   * (Elo). A challenger plays the panel and is rated against these, held fixed (`challenge`).
   */
  panel?: Readonly<Record<string, number>>;
}

/** Two agents meeting over duplicate pairs: `a` sits first in each pair's first game. */
export interface Matchup {
  a: string;
  b: string;
}

/** One duplicate pair: the same deal twice, the seats swapped. Scores are the matchup's `a`'s. */
export interface PairResult {
  /** Index of the matchup, and of the pair within it. */
  m: number;
  i: number;
  seed: number;
  points: [number, number];
  margins: [number, number];
  ms: number;
  logs?: GameLog[];
}

/** A league game, in the records' shape (records.md rule 5), with the agent behind every move. */
export interface GameLog {
  id: string;
  game: string;
  seed: number;
  seats: { kind: 'ai'; agent: string }[];
  /** Each move, who made it, how long it took (ms), and in sampled games what the search thought of its options. */
  actions: { seat: number; action: unknown; by: string; ms?: number; eval?: Evaluation }[];
  result: { points: number[]; margin: number[] };
  /** The game's own time (ms); its matchup, pair and which game of the pair; whether its decisions were evaluated. */
  ms?: number;
  matchup?: number;
  pair?: number;
  gameNo?: number;
  evals?: boolean;
}
