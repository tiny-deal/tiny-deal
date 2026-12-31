// SPDX-License-Identifier: AGPL-3.0-or-later
/** The strength dashboard's numbers (docs/lab-dashboard.md, Strength), as scripts/lab/strength.mts writes them. */

export interface StrengthRow {
  kind: 'level' | 'outside';
  label: string;
  /** Where people meet it: on both sites, only the live one, only pre-release, or nowhere (an outside engine). */
  where: 'both' | 'live' | 'pre' | 'neither';
  /** Null until it has played a match. */
  elo: number | null;
  range: [number, number] | null;
  /** Duplicate deals it has played, and the day of the latest. */
  deals: number;
  on: string | null;
}

export interface StrengthPlayer {
  group: 'top' | 'middle' | 'bottom' | 'all';
  /** Finds the player's number in the usage dashboard's file; it says nothing by itself, and differs in every game. */
  ref?: string;
  elo: number;
  range: [number, number];
  hands: string;
}

export interface StrengthGame {
  game: string;
  label: string;
  /** On the live site. */
  offered: boolean;
  levels: StrengthRow[];
  outside: StrengthRow[];
  /** Everyone who has played it on the live site, together. */
  everyone: { elo: number; range: [number, number] } | null;
  /** `regular`: the share of those hands that one player played; `enough`: players with enough hands to place. */
  /** The owner's own devices, together, on the live site; in none of the numbers about other people. */
  you: { elo: number | null; range: [number, number] | null; hands: number } | null;
  people: { hands: number; regular: number; keepers: number; enough: number };
  players: StrengthPlayer[];
}

export interface Strength {
  at: string;
  live: { commit: string; on: string };
  pre: string;
  games: StrengthGame[];
}

export async function fetchStrength(): Promise<Strength | null> {
  try {
    const r = await fetch('/lab/strength.json', { cache: 'no-cache' });
    // A site without the file answers with the app's own page.
    return r.ok && (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as Strength) : null;
  } catch {
    return null;
  }
}
