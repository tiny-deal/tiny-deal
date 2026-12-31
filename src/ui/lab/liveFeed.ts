// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The TV page's feed (docs/lab-dashboard.md, TV), as src/live/feed.ts answers it. Pure, but for the fetches.
 */
import type { Names, UsageGame } from './usage';

export interface LiveGame extends UsageGame {
  /** What to ask for it by. */
  key: string;
  /** When it was first and last heard from in the last day: a hand finished, to the minute. Null for a game before that. */
  first: string | null;
  last: string | null;
  /** Somebody is still playing it. */
  now: boolean;
  /** How many moves it has so far. */
  moves: number;
  /** Today's rules can play it back, as far as its last finished hand. */
  ready: boolean;
}
/** A table somebody is at that has no game in the list yet: gathering, or in its first hand. */
export interface LiveTable {
  game: string;
  phase: 'seating' | 'playing' | 'over';
  people: number;
  seats: number;
}
export interface LiveFeed {
  at: string;
  names?: Names;
  /** The latest first. */
  games: LiveGame[];
  tables: LiveTable[];
}
/** One game to play back: its deal, and every move. */
export interface LiveReplay {
  game: string;
  seed: number;
  dealer: number;
  actions: unknown[];
}

/** Null where there isn't one (a site without the feed answers with the app's own page). Throws when it can't be reached. */
async function get<T>(what: string): Promise<T | null> {
  const r = await fetch(`/lab/live/${what}.json`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) });
  if (r.status >= 500) throw new Error(`live feed: ${r.status}`);
  return r.ok && (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as T) : null;
}
export const fetchLive = () => get<LiveFeed>('now');
export const fetchReplay = (key: string) => get<LiveReplay>(key);

const MINUTE = 60_000;
/** When a game was: how long ago, or its date if that is all there is. */
export function when(g: Pick<LiveGame, 'last' | 'date'>, now: number): string {
  if (g.last === null) return new Date(`${g.date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const m = Math.floor((now - Date.parse(g.last)) / MINUTE);
  if (m < 2) return 'just now';
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
}
