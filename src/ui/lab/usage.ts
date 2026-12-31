// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The usage dashboard's numbers (docs/lab-dashboard.md, Usage), as src/live/usageNow.ts makes them, and the
 * questions the page asks of them. Pure, but for the fetch.
 */
import { GAME_KEYS, PREVIEW_GAMES, gameEntry, type GameKey } from '../../rooms/protocol';

/** Who sat there: the owner's own browsers (`me`), a player who keeps stats (their number), a person nobody can tell apart (0), or an AI (its level). */
export type UsageSeat = 'me' | number | string;

export interface UsageGame {
  date: string;
  /** The zone `date` is in: US Eastern, or UTC for a game from before records said. */
  zone?: string;
  game: string;
  site: 'live' | 'pre' | 'before';
  seats: UsageSeat[];
  /** A number a seat, or a side in a game of partners. */
  score: number[];
  /** An index into `score`; null for a draw or a game that never finished. */
  winner: number | null;
  hands: number;
  done: boolean;
  assisted: boolean;
  /** The table rules changed from the usual, in words. */
  rules: string[];
}

export interface UsageMonth {
  month: string;
  people: number;
  /** Visits weren't counted for the whole month, so this is only the fewest there can have been. */
  least: boolean;
}

/** The players the owner has named, by their numbers. Everybody else is *Player N*. */
export type Names = Readonly<Record<number, string>>;

export interface Usage {
  at: string;
  /** The first day visits were counted. */
  counted: string | null;
  months: UsageMonth[];
  /** Players' numbers, by the `ref` of their rows on the strength dashboard. */
  strength?: Record<string, number>;
  names?: Names;
  games: UsageGame[];
}

export async function fetchUsage(): Promise<Usage | null> {
  try {
    const r = await fetch('/lab/live/usage.json', { cache: 'no-store' });
    // A site without the file answers with the app's own page.
    return r.ok && (r.headers.get('content-type') ?? '').includes('json') ? ((await r.json()) as Usage) : null;
  } catch {
    return null;
  }
}

export const gameLabel = (game: string): string => ((GAME_KEYS as readonly string[]).includes(game) ? gameEntry(game as GameKey).label : game);
const isPerson = (s: UsageSeat): s is number | 'me' => s === 'me' || typeof s === 'number';
export const people = (g: UsageGame): (number | 'me')[] => g.seats.filter(isPerson);
const title = (s: string) => s[0]!.toUpperCase() + s.slice(1);
/** What every dashboard calls a player who keeps stats. */
export const playerName = (n: number, names: Names = {}): string => names[n] ?? `Player ${n}`;
export const seatName = (s: UsageSeat, names?: Names): string => (s === 'me' ? 'You' : s === 0 ? 'Somebody' : typeof s === 'number' ? playerName(s, names) : title(s));

/** Whose dot it is, at a table of several: another player who keeps stats, then you, then somebody. */
export const owner = (g: UsageGame): number | 'me' => {
  const who = people(g);
  return who.find((p) => typeof p === 'number' && p > 0) ?? (who.includes('me') ? 'me' : 0);
};

/** The score, a line for each seat or side: who, how many, and whether they won. */
export function scoreLines(g: UsageGame, names?: Names): { who: string; score: number; won: boolean }[] {
  const sides = g.score.length < g.seats.length;
  return g.score.map((score, i) => ({ who: g.seats.filter((_, t) => (sides ? t % g.score.length === i : t === i)).map((s) => seatName(s, names)).join(' & '), score, won: g.winner === i }));
}

/** Kinds of dot under one colouring, in the order they stack from the bottom. `slot`: a categorical colour, or a grey. */
export interface Kind {
  key: string;
  label: string;
  slot: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 'you' | 'few' | 'nobody';
}
export const COLOURS = { player: 'Player', game: 'Game', finished: 'Finished', table: 'Opponents', rules: 'Table rules' } as const;
export type Colour = keyof typeof COLOURS;

const REGULARS = 8;
/** The players with a colour of their own: who came back on another day, the most days first, then in the order they first came, so a filter never repaints them. */
export function regulars(games: readonly UsageGame[]): number[] {
  const days = new Map<number, Set<string>>();
  for (const g of games) if (g.site === 'live') for (const p of people(g)) if (typeof p === 'number' && p > 0) days.set(p, (days.get(p) ?? new Set()).add(g.date));
  return [...days]
    .filter(([, d]) => d.size > 1)
    .sort((a, b) => b[1].size - a[1].size || a[0] - b[0])
    .slice(0, REGULARS)
    .map(([p]) => p)
    .sort((a, b) => a - b);
}

/** The colouring: its kinds, and which one a game is. `all` is every game there is, so that a filter never changes a colour. */
export function colouring(by: Colour, all: readonly UsageGame[], names?: Names): { kinds: Kind[]; of(g: UsageGame): string } {
  const slot = (i: number) => (i + 1) as Kind['slot'];
  if (by === 'game') {
    const main = GAME_KEYS.filter((g) => !PREVIEW_GAMES.includes(g)).slice(0, 8);
    return {
      kinds: [...main.map((g, i): Kind => ({ key: g, label: gameLabel(g), slot: slot(i) })), { key: 'other', label: 'Others', slot: 'few' }],
      of: (g) => ((main as readonly string[]).includes(g.game) ? g.game : 'other'),
    };
  }
  if (by === 'finished') return { kinds: [{ key: 'yes', label: 'Finished', slot: 1 }, { key: 'no', label: 'Left early', slot: 'nobody' }], of: (g) => (g.done ? 'yes' : 'no') };
  if (by === 'table') return { kinds: [{ key: 'people', label: 'With other people', slot: 2 }, { key: 'ais', label: 'Against AIs', slot: 1 }], of: (g) => (people(g).length > 1 ? 'people' : 'ais') };
  if (by === 'rules') return { kinds: [{ key: 'changed', label: 'Changed', slot: 2 }, { key: 'usual', label: 'Usual', slot: 'nobody' }], of: (g) => (g.rules.length ? 'changed' : 'usual') };
  const named = regulars(all);
  return {
    kinds: [
      ...named.map((p, i): Kind => ({ key: String(p), label: playerName(p, names), slot: slot(i) })),
      { key: 'few', label: 'Seen on one day', slot: 'few' },
      { key: 'me', label: 'You', slot: 'you' },
      { key: 'nobody', label: 'Not keeping stats', slot: 'nobody' },
    ],
    of: (g) => {
      const p = owner(g);
      return p === 'me' ? 'me' : p === 0 ? 'nobody' : named.includes(p) ? String(p) : 'few';
    },
  };
}

export interface Filters {
  days: string;
  site: string;
  game: string;
  table: string;
  finished: string;
  rules: string;
}
export const passes = (g: UsageGame, f: Filters): boolean =>
  (f.site === 'all' || g.site === f.site) &&
  (f.game === 'all' || g.game === f.game) &&
  (f.table === 'all' || (f.table === 'people') === people(g).length > 1) &&
  (f.finished === 'all' || (f.finished === 'yes') === g.done) &&
  (f.rules === 'all' || (f.rules === 'changed') === g.rules.length > 0);

/** Games are dated in US Eastern time (docs/records.md, rule 5), so the page's own clock is too, wherever it is opened. */
const ZONE = 'America/New_York';
/** An older game's day is Greenwich's, so an evening's is the day after: its date says so. */
export const zoneNote = (g: UsageGame): string => (g.zone === 'UTC' ? ' UTC' : '');
export const todayOf = (at: string): string => new Date(at).toLocaleDateString('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
export const clock = (at: string): string => `${new Date(at).toLocaleString('en-GB', { timeZone: ZONE, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} ET`;

const DAY = 86_400_000;
export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** Every day from `from` to `to`, both counted. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
