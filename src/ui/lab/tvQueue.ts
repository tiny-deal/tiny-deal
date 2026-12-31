// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the TV page plays next (docs/lab-dashboard.md, TV): the hands of games being played, as they come in, the
 * longest waiting first. A game whose hands come while another is on waits its turn. What was over before this screen
 * was watching is not news, and is only a list to pick from. Pure, but for what this browser remembers.
 */
import type { GameKey } from '../../rooms/protocol';
import { specOfLog } from '../../engine/specs';
import type { LiveGame, LiveReplay } from './liveFeed';

/** How many moves of each game this screen has shown, or was too late for. */
export type Shown = Readonly<Record<string, number>>;

export const waiting = (games: readonly LiveGame[], shown: Shown): LiveGame[] =>
  games.filter((g) => g.ready && g.last !== null && g.moves > (shown[g.key] ?? 0)).sort((a, b) => (a.last! < b.last! ? -1 : a.last! > b.last! ? 1 : 0));

/** This screen has only now begun to watch: only what is going on is news. */
export const beginning = (games: readonly LiveGame[], shown: Shown): Shown => ({ ...shown, ...Object.fromEntries(games.filter((g) => !g.now).map((g) => [g.key, g.moves])) });

/** The moves before each of a game's hands: its start, and wherever a hand was over and play went on. */
export function handStarts({ game, seed, dealer, actions }: LiveReplay): number[] {
  const spec = specOfLog(game as GameKey, actions) as unknown as { newGame(seed: number, dealer: number): object; apply(state: object, action: unknown): object };
  const starts = [0];
  let state = spec.newGame(seed, dealer);
  actions.forEach((action, i) => {
    if ((state as { phase?: string }).phase === 'handOver') starts.push(i);
    state = spec.apply(state, action);
  });
  return starts;
}

/** Where to pick a game up: where this screen left it; but one going on, no further back than its latest hand, or the screen would only ever fall behind. */
export function pickUp(g: LiveGame, replay: LiveReplay, shown: Shown): number {
  const seen = shown[g.key] ?? 0;
  return g.now ? Math.max(seen, handStarts(replay).at(-1)!) : seen;
}

const KEY = 'whimsy-whist:tv:v1';
/** What it had shown, and when it last had news. */
export interface Memory {
  shown: Shown;
  at: number;
}
export function loadMemory(): Memory {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Memory> | null;
    if (v && typeof v.at === 'number' && v.shown && typeof v.shown === 'object') return { shown: v.shown, at: v.at };
  } catch {
    // Unreadable: as if it had never watched.
  }
  return { shown: {}, at: 0 };
}
/** Remember it, and forget games no longer listed. */
export function saveMemory({ shown, at }: Memory, games: readonly LiveGame[]): void {
  try {
    const listed = new Set(games.map((g) => g.key));
    localStorage.setItem(KEY, JSON.stringify({ at, shown: Object.fromEntries(Object.entries(shown).filter(([k]) => listed.has(k))) }));
  } catch {
    // Not kept: after a reload it begins again.
  }
}
