// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The daily moonshot (docs/daily.md): one Hearts hand a day, handed to you after its pass, whose moon is yours however
 * the other three play, if you find the way. They see every card and answer the same cards the same way every time
 * (solver.ts), so a hand can be tried again and learnt. This file is what the page, the script that finds the hands
 * (scripts/daily/moonshots.mts) and the test share: how a hand opens, whether the moon is still on, and which hand is
 * whose day. Pure: no DOM.
 */
import { suitOf, type Card } from '../engine/cards';
import { QUEEN_OF_SPADES, type HeartsState, type Seat } from '../engine/hearts';
import type { RulesEntry } from '../engine/houseRules';
import { heartsSpec } from '../engine/specs';
import calendar from './calendar.json';
import { dateOf } from './day';
import pool from './moonshots.json';

/** One hand: its deal, and the three cards each seat passed, yours first, as the engine takes them. */
export interface Moonshot {
  seed: number;
  passes: Card[][];
  /** How often a player who only chases the moon, guessing as it goes, gets there: a percentage. Lower is harder. */
  ease: number;
}

export const YOU: Seat = 0;
/** East deals, so the pass is taken from you first. */
export const DAILY_DEALER: Seat = 3;
export const POINT_CARDS = 14;

/** The J♦ counts for nothing here: the goal is every heart and the queen, and nothing else needs explaining. */
const RULES: RulesEntry = { type: 'rules', v: 1, set: { jack: false } };

/** The log a hand opens with: its rules, and the pass, already made. */
export const openingLog = (m: Pick<Moonshot, 'passes'>): unknown[] => [RULES, ...m.passes.map((cards) => ({ type: 'pass', cards }))];

/** The hand after `log`, or as it is handed to you. */
export const playMoonshot = (m: Pick<Moonshot, 'seed' | 'passes'>, log: readonly unknown[] = openingLog(m)): HeartsState =>
  heartsSpec.replay({ seed: m.seed, dealer: DAILY_DEALER, actions: log as never[] });

const isPoint = (c: Card) => suitOf(c) === 'H' || c === QUEEN_OF_SPADES;

/** How many of the fourteen point cards a seat has taken. */
export const pointCards = (s: HeartsState, seat: Seat = YOU): number => (s.taken[seat] ?? []).filter(isPoint).length;

/** Whether the moon is still on, made, or gone (somebody else has taken a point card). */
export function moonOf(s: HeartsState): 'on' | 'shot' | 'gone' {
  if (([1, 2, 3] as const).some((seat) => pointCards(s, seat) > 0)) return 'gone';
  return pointCards(s) === POINT_CARDS ? 'shot' : 'on';
}

/**
 * The hand for a day: the one the calendar names for its date, or else the pool's next. Only ever add to the end of
 * the pool, or the days to come change hands. A hand the calendar has used is stepped over in the pool.
 */
export function moonshotOn(day: number, chosen: Record<string, Moonshot> = calendar as unknown as Record<string, Moonshot>, hands: readonly Moonshot[] = pool as unknown as Moonshot[]): Moonshot {
  const named = chosen[dateOf(day)];
  if (named) return named;
  const used = new Set(Object.values(chosen).map((m) => m.seed));
  for (let i = 0; i < hands.length; i++) {
    const m = hands[(day - 1 + i) % hands.length]!;
    if (!used.has(m.seed)) return m;
  }
  return hands[(day - 1) % hands.length]!;
}

/** The puzzles by number, from 1: the pool as it lies, which only ever grows at its end, so a shared number stays its hand's. */
export const PUZZLES = pool.length;
export const puzzleAt = (n: number): Moonshot | null => (pool as unknown as Moonshot[])[n - 1] ?? null;
