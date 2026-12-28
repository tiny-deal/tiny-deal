// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How long somebody may take over a move at a table with other people at it (docs/decisions/0013): the limits, the table
 * rule that chooses them, and how a wait goes by: the ring rests, it knocks, it runs out. Pure, and shared: the server
 * checks a limit has passed (rooms.ts, `timeup`), and every browser draws the same clock (ui/turnClock.ts).
 */
import type { HouseRule } from '../engine/houseRules';
import type { Owed, TableRuleSet } from './protocol';

export type Pace = 'fast' | 'medium' | 'slow';

export const LIMITS_MS: Readonly<Record<Pace, Readonly<Record<Owed, number>>>> = {
  fast: { deal: 10_000, play: 15_000, choose: 30_000 },
  medium: { deal: 15_000, play: 30_000, choose: 60_000 },
  slow: { deal: 30_000, play: 60_000, choose: 120_000 },
};

/** The table's own rule, beside whatever the game declares. It never reaches the game's log: no engine reads it. */
export const PACE_RULE: HouseRule = {
  key: 'pace',
  label: 'Pace',
  choices: [
    { value: 'fast', label: 'Fast' },
    { value: 'medium', label: 'Medium' },
    { value: 'slow', label: 'Slow' },
  ],
  default: 'medium',
};

export function paceOf(rules: TableRuleSet | undefined): Pace {
  const said = rules?.[PACE_RULE.key];
  return said === 'fast' || said === 'slow' ? said : 'medium';
}

export function isOwed(v: unknown): v is Owed {
  return v === 'deal' || v === 'play' || v === 'choose';
}

/** The count at the end: the last third of the wait, but never under five seconds nor over ten. */
export function countMs(limit: number): number {
  return Math.min(10_000, Math.max(5_000, Math.round(limit / 3000) * 1000));
}

/** The ring rests for the first third, then knocks until the count. */
export function restMs(limit: number): number {
  return Math.round(limit / 3000) * 1000;
}
