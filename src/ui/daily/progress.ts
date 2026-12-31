// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * How a day's hand, or a numbered puzzle, has gone in this browser: kept here and nowhere else, so a reload comes back to the try it left.
 * Never throws (CLAUDE.md rule 9): with nothing kept, or nothing sensible, the day starts afresh.
 */
import type { LoggedAction } from '../../rooms/protocol';
import { gameHref } from '../gameList';

export interface Progress {
  /** The hand's seed: a day given another hand starts afresh. */
  hand: number;
  /** Each try that lost the moon: how many point cards it had by then. */
  fails: number[];
  shot: boolean;
  /** The try being played, as its log stands. */
  log: LoggedAction[] | null;
}

/** Days and puzzles are counted apart. */
export type Kind = 'day' | 'puzzle';
const KEY: Record<Kind, string> = { day: 'whimsy-whist:daily:v1', puzzle: 'whimsy-whist:moonshots:v1' };
/** Days kept: enough for a hand left over midnight, or a look back. Puzzles are all kept. */
const KEEP: Record<Kind, number> = { day: 14, puzzle: Infinity };

function readAll(kind: Kind): Record<string, Progress> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY[kind]) ?? '{}');
    return typeof all === 'object' && all !== null ? (all as Record<string, Progress>) : {};
  } catch {
    return {};
  }
}

export function loadProgress(kind: Kind, day: number, hand: number): Progress {
  const p = readAll(kind)[day];
  if (!p || p.hand !== hand || !Array.isArray(p.fails) || !p.fails.every((n) => typeof n === 'number')) return { hand, fails: [], shot: false, log: null };
  return { hand, fails: p.fails, shot: p.shot === true, log: Array.isArray(p.log) ? p.log : null };
}

export function saveProgress(kind: Kind, day: number, p: Progress): void {
  try {
    const all = { ...readAll(kind), [day]: p };
    const kept = Object.entries(all).sort(([a], [b]) => Number(b) - Number(a));
    localStorage.setItem(KEY[kind], JSON.stringify(Object.fromEntries(kept.filter(([d], i) => i < KEEP[kind] || Number(d) === day))));
  } catch {
    // Private mode: it lasts as long as the page.
  }
}

/** The most moons a shared line shows; a longer day keeps its last ones. */
const MOONS = 10;

/** A try as a moon: fuller the more point cards it had. */
const moon = (points: number) => (points < 3 ? '🌑' : points < 7 ? '🌒' : points < 11 ? '🌓' : '🌔');

/** Every try as a moon, the last one full if it was shot. */
export function moons(p: Pick<Progress, 'fails' | 'shot'>): string {
  const all = [...p.fails.map(moon), ...(p.shot ? ['🌕'] : [])];
  return (all.length > MOONS ? '…' : '') + all.slice(-MOONS).join('');
}

export const tries = (p: Pick<Progress, 'fails'>): string => (p.fails.length === 0 ? 'on the first try' : `in ${p.fails.length + 1} tries`);

/** What a player sends their friends: no cards, so it gives nothing away. No button sends it yet. */
export const shareText = (day: number, p: Progress): string => `tiny-deal moonshot #${day}, shot ${tries(p)}\n${moons(p)}\n${new URL(gameHref('daily'), location.href).href}`;
