// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The usage dashboard's method (docs/lab-dashboard.md, Usage): records and visit totals in, a row a game and a count
 * a month out. Pure; src/live/usageNow.ts does the reading.
 */
import { rulesInWords } from '../engine/houseRules';
import { HOUSE, specOfLog } from '../engine/specs';
import type { GameKey } from '../rooms/protocol';
import type { Usage, UsageGame, UsageSeat } from '../ui/lab/usage';

/** A record as `records-pull.mjs pull --pseudonyms` writes it: `player` is a letter for a Keep-stats player, or `me`. */
export interface PulledRecord {
  id: string;
  game: string;
  date: string;
  seed: number;
  dealer: number;
  /** The zone of `date`; absent on older records, which are in UTC. */
  zone?: string;
  channel?: string;
  complete: boolean;
  assisted?: boolean;
  result: { score: number[]; winner: number | null };
  seats: { kind: 'human' | 'ai'; difficulty?: string; player?: string; own?: OwnBrowser; ref?: string }[];
  actions: { seat: number; action: unknown }[];
}

/** One of the owner's own browsers: which code in lab-digest/my-devices.json, and who it was before it was theirs. */
export interface OwnBrowser {
  code: number;
  player: string;
}
/**
 * The first codes in the file came before the numbers did, and never had one. A browser enrolled since may have been
 * `Player 5`: it leaves its number empty, so nobody else's moves. So codes are only ever added at the end.
 */
const NEVER_NUMBERED = 3;
/** The day numbering began. */
const BEGAN = '2026-12-29';

/** What numbering the players reads of a record. */
export type SeatedRecord = Pick<PulledRecord, 'id' | 'date' | 'channel'> & { readonly seats: readonly { readonly player?: string; readonly own?: OwnBrowser }[] };

const inOrder = <R extends SeatedRecord>(records: readonly R[]): R[] => [...records].sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.id < b.id ? -1 : 1));

/**
 * Players by number, the same on every dashboard: in the order they first played, so that a new one never changes
 * another's. Those from when numbering began keep that day's order, the live site's players first. Only a player deleting or unlinking all their games moves those
 * after them, since nothing of theirs is kept to hold the place.
 */
export function numbered(all: readonly SeatedRecord[]): Map<string, number> {
  const records = inOrder(all);
  const out = new Map<string, number>();
  const old = records.filter((r) => r.date <= BEGAN);
  const live = (r: SeatedRecord) => r.channel === 'prod';
  for (const r of [...old.filter(live), ...old, ...records]) for (const s of r.seats) {
    const who = s.own ? (s.own.code < NEVER_NUMBERED ? null : s.own.player) : s.player === 'me' ? null : s.player;
    if (who && !out.has(who)) out.set(who, out.size + 1);
  }
  return out;
}

/** The players the owner has named, by their numbers. `nameOf` knows a person by who they are, so a name stays theirs if their number moves. */
export function namesOf(number: ReadonlyMap<string, number>, nameOf: (player: string) => string | undefined): Record<number, string> {
  return Object.fromEntries([...number].flatMap(([who, n]) => {
    const name = nameOf(who);
    return name ? [[n, name]] : [];
  }));
}

/** Players' numbers by what finds their rows on the strength dashboard (`ref`): its file is in the repository, so it can't say them itself. */
export function strengthNumbers(records: readonly PulledRecord[]): Record<string, number> {
  const number = numbered(records);
  return Object.fromEntries(records.flatMap((r) => r.seats.flatMap((s) => (s.ref && s.player ? [[s.ref, number.get(s.player)!]] : []))));
}

/** How many hands were finished or begun: the engine's own count, or the deals in the log where an old game no longer replays. */
export function handsOf(r: PulledRecord): number {
  const log = r.actions.map((a) => a.action);
  try {
    const s = specOfLog(r.game as GameKey, log).replay({ seed: r.seed, dealer: r.dealer, actions: log as never }) as { handIndex?: number };
    return (s.handIndex ?? 0) + 1;
  } catch {
    return 1 + log.filter((a) => (a as { type?: string }).type === 'next').length;
  }
}
/** The table rules changed from the usual, in words. */
export const rulesOf = (r: PulledRecord): string[] => rulesInWords(HOUSE[r.game as GameKey], r.actions[0]?.action);

/** One record as a row, its players by their numbers. */
export function usageGame(r: PulledRecord, number: ReadonlyMap<string, number>, hands: (r: PulledRecord) => number, rules: (r: PulledRecord) => string[]): UsageGame {
  return {
    date: r.date,
    zone: r.zone ?? 'UTC',
    // Oh Sh*t's first key.
    game: r.game === 'oh-shit' ? 'oh-sht' : r.game,
    site: r.channel === 'prod' ? 'live' : r.channel === 'pre' ? 'pre' : 'before',
    seats: r.seats.map((s): UsageSeat => (s.kind === 'ai' ? (s.difficulty ?? 'medium') : s.player === 'me' ? 'me' : s.player ? (number.get(s.player) ?? 0) : 0)),
    score: r.result.score,
    winner: r.complete ? r.result.winner : null,
    hands: hands(r),
    done: r.complete,
    assisted: r.assisted === true,
    rules: rules(r),
  };
}

export function usageOf(
  records: readonly PulledRecord[],
  visits: Readonly<Record<string, Readonly<Record<string, number>>>>,
  at: string,
  hands: (r: PulledRecord) => number,
  rules: (r: PulledRecord) => string[],
): Usage {
  const number = numbered(records);
  // A local build's games are nobody's.
  const games = inOrder(records).filter((r) => r.channel !== 'dev').map((r) => usageGame(r, number, hands, rules));

  // People a month, on the live site: the browsers counted, or, where counting covered only part of the month, the
  // fewest there can have been (the players keeping stats who played, if they are more).
  const days = Object.keys(visits).filter((k) => k.startsWith('day#')).map((k) => k.slice(4)).sort();
  const counted = days[0] ?? null;
  const seen = new Map<string, { browsers: number; players: Set<number> }>();
  const month = (m: string) => seen.get(m) ?? seen.set(m, { browsers: 0, players: new Set() }).get(m)!;
  for (const d of days) month(d.slice(0, 7)).browsers += visits[`day#${d}`]!.month ?? 0;
  for (const g of games) if (g.site === 'live') for (const s of g.seats) if (typeof s === 'number' && s > 0) month(g.date.slice(0, 7)).players.add(s);
  const months = [...seen]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([m, { browsers, players }]) => {
      const whole = counted !== null && counted <= `${m}-01`;
      return { month: m, people: whole ? browsers : Math.max(browsers, players.size), least: !whole };
    });
  return { at, counted, months, games };
}
