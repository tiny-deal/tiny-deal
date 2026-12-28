// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The knob sheet's settings (the Lab's Knobs tab; docs/backlog.md, phase A): a game's Hard with its knobs turned,
 * kept on this device, played by that game's Hard seats at a solo table while it is on. A game on turned knobs is
 * recorded as such: its AI moves say `tuned`, not `hard`, so it never counts as a game against Hard.
 */
import { knobProblems, type KnobValues } from '../ai/engine/knobs';
import type { Algorithm, GameKey } from '../rooms/protocol';
import { GAME_UI } from './gameRegistry';

const KEY = 'whimsy-whist:knobs:v1';

function readAll(): Partial<Record<GameKey, KnobValues>> {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Partial<Record<GameKey, KnobValues>>) : {};
  } catch {
    return {};
  }
}

/** This game's turned knobs, if it has any that make sense; otherwise null. */
export function loadTuned(game: GameKey): KnobValues | null {
  const v = readAll()[game];
  if (!v) return null;
  return knobProblems(GAME_UI[game].knobs.knobs, v).length === 0 ? v : null;
}

/** Keep (or, with null, drop) this game's turned knobs. */
export function saveTuned(game: GameKey, values: KnobValues | null): void {
  try {
    const all = readAll();
    if (values) all[game] = values;
    else delete all[game];
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Private mode: the sheet works for this visit only.
  }
}

/**
 * What a seat plays at a table, with the knob sheet in mind: a Hard seat at a solo table plays the turned knobs, as
 * `tuned`, and says which knobs in the request. Anything else is unchanged.
 */
export function withTuned(game: GameKey, local: boolean, level: Algorithm): { level: Algorithm; knobs?: KnobValues } {
  if (!local || level !== 'hard') return { level };
  const knobs = loadTuned(game);
  return knobs ? { level: 'tuned', knobs } : { level };
}
