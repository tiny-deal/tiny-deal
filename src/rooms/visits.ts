// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Visit totals (docs/decisions/0015-count-visits-not-visitors.md): how many browsers came, and how many came back, with
 * nothing kept that belongs to any one of them. A browser says a few plain facts about itself, at most twice a day
 * ("I'm new", "I was here yesterday", "I finished a hand"); each fact adds one to a total, and the message is gone. No
 * ID is sent, and nothing here may ever store a message, log one, or add a fact that could tell two browsers apart.
 *
 * Two totals are kept per site: one for the day, and one for the week, which holds how many browsers from each starting
 * week came during it (each counted once, on its first day that week).
 */
export type Gap = 'yesterday' | 'week' | 'month' | 'longer';

/** What a browser says. `from` is the Monday of the week it first came, or `before`: it was here before we counted. */
export type VisitMessage = { channel: string; day: string } & (
  | { kind: 'new'; invited: boolean }
  | { kind: 'before' }
  | { kind: 'back'; from: string; gap: Gap; second: boolean; week: boolean; month: boolean }
  | { kind: 'played' }
);

export interface VisitStore {
  /** Add one to each of `totals` in the `row` of `channel` (`day#2026-12-28`, `week#2026-12-28`). */
  add(channel: string, row: string, totals: readonly string[]): Promise<void>;
}

export class VisitError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function memoryVisitStore(): VisitStore & { rows: Record<string, Record<string, number>> } {
  const rows: Record<string, Record<string, number>> = {};
  return {
    rows,
    async add(channel, row, totals) {
      const r = (rows[`${channel} ${row}`] ??= {});
      for (const t of totals) r[t] = (r[t] ?? 0) + 1;
    },
  };
}

const DAY = 86_400_000;
const CHANNELS = ['pre', 'prod', 'dev'];
const GAPS: readonly unknown[] = ['yesterday', 'week', 'month', 'longer'] satisfies Gap[];
/** A browser's note lasts 13 months, so no starting week is older than this. */
const OLDEST = 430;

/** A YYYY-MM-DD as a count of days, or null if it isn't a real date. */
export function dayNumber(v: unknown): number | null {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return null;
  const t = Date.parse(`${v}T00:00:00Z`);
  return Number.isNaN(t) || new Date(t).toISOString().slice(0, 10) !== v ? null : t / DAY;
}
export const dayName = (n: number): string => new Date(n * DAY).toISOString().slice(0, 10);
/** The Monday of a day's week (day 0, 1970-01-01, was a Thursday). */
export const mondayOf = (n: number): number => n - ((n + 3) % 7);

export async function countVisit(store: VisitStore, now: number, body: unknown): Promise<{ ok: true }> {
  const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const day = dayNumber(b.day);
  // The player's own day, which can be one either side of the server's.
  if (day === null || Math.abs(day - Math.floor(now / DAY)) > 1) throw new VisitError(400, 'a visit is today');
  if (!CHANNELS.includes(b.channel as string)) throw new VisitError(400, 'a visit is to one of the sites');
  const channel = b.channel as string;
  const totals: string[] = [];
  let from: string | null = null;

  if (b.kind === 'played') totals.push('played');
  else if (b.kind === 'new') {
    totals.push('browsers', 'new', 'month');
    if (b.invited === true) totals.push('newInvited');
    from = dayName(mondayOf(day));
  } else if (b.kind === 'before') {
    totals.push('browsers', 'before', 'month');
    from = 'before';
  } else if (b.kind === 'back') {
    if (!GAPS.includes(b.gap)) throw new VisitError(400, 'unknown gap');
    const start = b.from === 'before' ? null : dayNumber(b.from);
    if (b.from !== 'before' && (start === null || start !== mondayOf(start) || start > day || day - start > OLDEST)) throw new VisitError(400, 'unknown starting week');
    totals.push('browsers', `back:${b.gap as Gap}`);
    if (b.month === true) totals.push('month');
    // Back the day after the first visit ever: only a browser counted from its start can say so.
    if (b.second === true && b.gap === 'yesterday' && start !== null) totals.push('nextDay');
    if (b.week === true) from = b.from as string;
  } else throw new VisitError(400, 'unknown kind of visit');

  await store.add(channel, `day#${dayName(day)}`, totals);
  if (from !== null) await store.add(channel, `week#${dayName(mondayOf(day))}`, ['browsers', `from:${from}`]);
  return { ok: true };
}
