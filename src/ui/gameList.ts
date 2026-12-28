// SPDX-License-Identifier: AGPL-3.0-or-later
import { GAME_KEYS, gameEntry, mostSeats, type GameKey } from '../rooms/protocol';

export type { GameKey };

/**
 * Every game, with the two names it goes by (the short one where a tile is
 * too narrow for the long: German Whist in the middle of a phone's table) and the path it lives at. The
 * order is the ballot's (`GAME_KEYS`), so the game choices read the same in a
 * solo game's between-games panel and at a room's seating.
 */
export interface GameInfo {
  key: GameKey;
  label: string;
  short: string;
  path: string;
  /** The most it seats. */
  seats: number;
  /** The fewest it can be played with, for a game that seats a range (Oh Sh*t, four to six). */
  fewest?: number;
}

export const GAMES: GameInfo[] = GAME_KEYS.map((key) => {
  const { label, short = label, fewest } = gameEntry(key);
  return { key, label, short, path: key, seats: mostSeats(key), ...(fewest === undefined ? {} : { fewest }) };
});

/** How many it seats, as the picker says it: "4", or a range, "3–7". */
export const seatsText = (g: GameInfo): string => (g.fewest !== undefined && g.fewest < g.seats ? `${g.fewest}–${g.seats}` : String(g.seats));

export const gameLabel = (game: GameKey): string => GAMES.find((g) => g.key === game)!.label;

export function gameHref(path: string): string {
  const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
  return `${base}${path}`;
}

/** The splash: all games (phase F). */
export const homeHref = (): string => gameHref('');
