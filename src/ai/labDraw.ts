// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Which lab opponent a game gets (src/ai/lab.ts; docs/notebook.md, entry
 * 104): for German Whist a well-mixed hash of its seed, one of the five; for
 * Ninety-Nine, the newest Hard, Hard v3 (entry 174); for Euchre, its network Hard (hard@2). Its own module, so the table can ask
 * without loading the engines (they live in the worker).
 */
import type { GameKey, LabKey, WhistLabKey } from '../rooms/protocol';

/** German Whist's lab engines in a fixed order: the seed's draw indexes it. */
const ORDER: readonly WhistLabKey[] = ['hard@4', 'mo-ismcts/medium', 'hard@2+settled', 'bare/blind', 'gsearch@2XL+d1'];

/** The lab engine a game of `game` plays at a solo table with the lab's opponents on, or null if it has none. */
export function labOpponentFor(game: GameKey, seed: number): LabKey | null {
  if (game === 'german-whist') return labOpponent(seed);
  if (game === 'ninety-nine') return 'hard@3';
  if (game === 'euchre') return 'hard@2';
  return null;
}

export function labOpponent(seed: number): WhistLabKey {
  let h = (seed ^ 0x51ab0104) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return ORDER[h % ORDER.length]!;
}
