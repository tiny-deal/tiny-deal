// SPDX-License-Identifier: AGPL-3.0-or-later
import type { Card } from '../engine/cards';
import type { PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { APP_LEVEL_KEYS, appLevel, isLabKey, type Algorithm, type AppLevel, type LabKey } from '../rooms/protocol';

/**
 * An agent sees only a PlayerView and returns a legal card. It may use the
 * rng for tie-breaking or deliberate imperfection; it must not keep hidden
 * state about cards it should not know.
 */
export interface Agent {
  readonly name: string;
  chooseCard(view: PlayerView, rng: Rng): Card;
}

/**
 * How an AI plays (docs/flows.md: AI personas). Easy, Medium and Hard are one
 * scale; Random picks among its legal moves at random; Chart plays a
 * deliberately mechanical flow chart (src/ai/chart.ts). Every game's agents
 * have all five, for the lab, the league and old records; the app offers
 * only the first three (APP_LEVELS).
 */
export type Level = 'easy' | 'medium' | 'hard' | 'random' | 'chart';
/** Every agent there is, as the lab and the league know them. */
export const LEVELS: readonly Level[] = ['easy', 'medium', 'hard', 'random', 'chart'];
/**
 * What the app offers an AI seat, in the order a tap cycles through them
 * (docs/design.md: the AI picker; the owner, 2026-10-14). A stored Random or
 * Chart loads as Medium (`appLevel`).
 */
export const APP_LEVELS: readonly AppLevel[] = APP_LEVEL_KEYS;
export { appLevel, type AppLevel };
export const DEFAULT_LEVEL: Level = 'medium';

export function isLevel(v: unknown): v is Level {
  return typeof v === 'string' && (LEVELS as readonly string[]).includes(v);
}

/** The old name, from when there were three. */
export type Difficulty = Level;

export const DIFFICULTY_LABEL: Record<Level, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
  random: 'Random',
  chart: 'Chart',
};

export const DIFFICULTY_BLURB: Record<Level, string> = {
  easy: 'For learning the game. Picks sensible cards from a quick look at a few deals, forgets what the table has shown, and slips between close choices.',
  medium: 'For a decent casual player. Remembers every card, imagines a handful of deals, and now and then plays a card nearly as good as its best.',
  hard: 'For a fun challenge. Imagines dozens of deals, judges each card by solving the deal a trick ahead, works out the last building tricks exactly, and plays the scoring phase perfectly.',
  random: 'Plays any legal card, at random.',
  chart: 'Plays by a flow chart: win it cheap if it is worth winning, otherwise throw the lowest card.',
};

/**
 * What an AI would do from a position, and how it rates each move it
 * weighed, in its game's own units (docs/backlog.md, phase 2: Ask the AIs).
 * An agent's play is its assessment's pick, so the two never disagree.
 */
export interface Assessment<A> {
  pick: A;
  /** Each move it weighed and what it expects from it; null when it plays by rule and weighs nothing. A value is null where its search ran out; `odds`, where a game has them, is the chance of landing a contract (Ninety-Nine's bid). */
  scores: readonly { action: A; value: number | null; odds?: number }[] | null;
}

/** The lab's engines by name (src/ai/lab.ts; docs/notebook.md, entry 104), as the lab and a finished game show them. */
export const LAB_LABEL: Record<LabKey, string> = {
  'hard@4': 'Hard v4',
  'mo-ismcts/medium': 'MO-ISMCTS · Medium',
  'hard@2+settled': 'Hard v2',
  'bare/blind': 'Bare · BlindCount',
  'gsearch@2XL+d1': 'Hard v7 · network search',
  'hard@2': 'Hard v2 · nsearch',
  'hard@3': 'Hard v3 · nsearch + value network',
  tuned: 'Hard, on the knob sheet’s knobs',
};

/** A lab engine's name in its game, where two games' leagues use the same id (Euchre's hard@2 is its network). */
export function labLabel(key: LabKey, game?: string): string {
  if (game === 'euchre' && key === 'hard@2') return 'Network Hard · euchre-lab';
  return LAB_LABEL[key];
}

/** What a record says chose a move, by name: a level's label, or a lab engine's. */
export function algorithmLabel(a: Algorithm): string {
  return isLabKey(a) ? LAB_LABEL[a] : DIFFICULTY_LABEL[a];
}
