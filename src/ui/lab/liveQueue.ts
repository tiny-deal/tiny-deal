// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the live page plays next (docs/lab-dashboard.md, Live). A game joins the queue when it has finished or been left,
 * and each is played once, the oldest first. With nothing waiting, the recent ones go round again, the latest first,
 * until something new comes in. Pure, but for what this browser remembers having shown.
 */
import type { LiveGame } from './liveFeed';

/** How many moves of each game this screen has shown. */
export type Shown = Readonly<Record<string, number>>;
export interface Turn {
  key: string;
  /** The moves already seen: a game left and come back to carries on from there. */
  from: number;
  /** Seen before, and only filling the time: anything new takes its place. */
  again: boolean;
}

/** The games waiting for their first showing. Only the last day's: what came before was never news here. */
export const waiting = (games: readonly LiveGame[], shown: Shown): LiveGame[] =>
  games.filter((g) => g.ready && g.last !== null && g.moves > (shown[g.key] ?? 0)).sort((a, b) => (a.last! < b.last! ? -1 : a.last! > b.last! ? 1 : 0));

export function nextTurn(games: readonly LiveGame[], shown: Shown, lastKey: string | null): Turn | null {
  const fresh = waiting(games, shown).find((g) => g.key !== lastKey) ?? waiting(games, shown)[0];
  if (fresh) return { key: fresh.key, from: shown[fresh.key] ?? 0, again: false };
  const recent = games.filter((g) => g.ready);
  const g = recent[(recent.findIndex((r) => r.key === lastKey) + 1) % recent.length];
  return g ? { key: g.key, from: 0, again: true } : null;
}

const KEY = 'whimsy-whist:live-shown:v1';
export function loadShown(): Shown {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Shown) : {};
  } catch {
    return {};
  }
}
/** Remember it, and forget games no longer listed. */
export function saveShown(shown: Shown, games: readonly LiveGame[]): void {
  try {
    const listed = new Set(games.map((g) => g.key));
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(Object.entries(shown).filter(([k]) => listed.has(k)))));
  } catch {
    // Not kept: after a reload the day is played again.
  }
}
