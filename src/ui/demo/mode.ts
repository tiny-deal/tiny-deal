// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The demo (docs/architecture.md, *The demo*): the app playing itself for as long as it is left open, through the real
 * screens, for watching how it all moves and hangs together. Pre-release only. On the home address `?demo` goes round
 * every game; on a game's own address it plays that game again and again (`hearts?demo`). `?demo=all` on a game's address goes
 * round them all starting there, and `?demo=off` stops. The tab remembers, since every game is a page of its own.
 *
 * `&rules=dog:card` deals its games by those house rules, as it does anyone's (dealRules.ts), and `&rules=each` by each of the
 * game's in turn, the usual ones first.
 *
 * `?demo=tour` walks each game's ways in and out instead of playing games through (tour.ts), a part at a time: Home, Play now,
 * Resume, inviting Sam, a whole match, the table again. `&part=2` starts it at its second part.
 *
 * Sam (friend/) sits at every other table; `&friend` puts Sam at all of them, with a script if one is named, and
 * `&friend=off` at none. Nothing a demo plays is recorded, and the games it leaves unfinished are not yours (storage.ts).
 */
import { GAME_KEYS, type GameKey } from '../../rooms/protocol';
import { APP_CHANNEL } from '../../version';
import { gameHref, homeHref } from '../gameList';
import { isPretendCode } from '../friend/code';
import { pathIs } from '../home';

const KEY = 'whimsy-whist:demo';

export interface Demo {
  /** The one game it plays, or null for all of them in turn. */
  only: GameKey | null;
  /** How many games it has finished: which game is next, and whether Sam is at it, follow from this. */
  done: number;
  sam: 'turns' | 'always' | 'never';
  paused: boolean;
  /** Walking the ways in and out of a game (tour.ts) instead: which part, which step of it, and what that step has to remember across pages. */
  tour?: TourAt;
}
export interface TourAt {
  part: number;
  step: number;
  n: number | null;
}
const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

const isGame = (v: unknown): v is GameKey => (GAME_KEYS as readonly unknown[]).includes(v);

/** The game to play next. */
export const nextGame = (d: Demo): GameKey => d.only ?? GAME_KEYS[d.done % GAME_KEYS.length]!;

/** Whether Sam is at the next game, when Sam takes turns: every other one, and the other way round the next time through. */
export function samsTurn(d: Demo): boolean {
  if (d.only) return d.done % 2 === 0;
  return ((d.done % GAME_KEYS.length) + Math.floor(d.done / GAME_KEYS.length)) % 2 === 0;
}

/**
 * Which of a game's `n` sets of rules is next, going round them: a step on each time the game comes up, and one more after
 * each time round when `n` is even, so that Sam, there every other time, meets them all too.
 */
export function rulesTurn(d: Demo, n: number): number {
  const times = d.only ? d.done : Math.floor(d.done / GAME_KEYS.length);
  return (times + (n % 2 === 0 ? Math.floor(times / n) : 0)) % n;
}

/** What an address asks for (`here`: the game it is the address of), on top of what the tab remembers. Null: no demo. */
export function askedDemo(params: URLSearchParams, here: GameKey | null, was: Demo | null): Demo | null {
  const asked = params.get('demo');
  if (asked === 'off') return null;
  const friend = params.get('friend');
  const sam = friend === null ? null : friend === 'off' ? 'never' : 'always';
  if (asked === null) return was && { ...was, sam: sam ?? was.sam };
  if (asked === 'tour') {
    // `&part=2` starts it at its second.
    const part = Number(params.get('part') ?? 1) - 1;
    return { only: here, done: 0, sam: 'turns', paused: false, tour: { part: whole(part) ? part : 0, step: 0, n: null } };
  }
  const only = isGame(asked) ? asked : asked === 'all' ? null : here;
  return { only, done: only === null && here ? GAME_KEYS.indexOf(here) : 0, sam: sam ?? 'turns', paused: false };
}

/** What the tab remembers, whatever an older build wrote there. */
export function rememberedDemo(saved: string | null): Demo | null {
  if (!saved) return null;
  try {
    const v = JSON.parse(saved) as Partial<Demo> | null;
    if (!v || typeof v.done !== 'number' || !Number.isInteger(v.done) || v.done < 0) return null;
    const t = v.tour;
    const tour = t && whole(t.part) && whole(t.step) ? { tour: { part: t.part, step: t.step, n: typeof t.n === 'number' ? t.n : null } } : {};
    return { ...tour, only: isGame(v.only) ? v.only : null, done: v.done, sam: v.sam === 'always' || v.sam === 'never' ? v.sam : 'turns', paused: v.paused === true };
  } catch {
    return null;
  }
}

function save(d: Demo | null): void {
  try {
    if (d) sessionStorage.setItem(KEY, JSON.stringify(d));
    else sessionStorage.removeItem(KEY);
  } catch {
    // No storage: it lasts as long as the page.
  }
}

function read(): Demo | null {
  if (APP_CHANNEL === 'prod') return null;
  try {
    const params = new URLSearchParams(location.search);
    // A staged scene is a picture, an invite is a real table, and the lab has no table.
    if (params.has('stage') || (params.has('room') && !isPretendCode(params.get('room'))) || pathIs('lab')) return null;
    const now = askedDemo(params, GAME_KEYS.find(pathIs) ?? null, rememberedDemo(sessionStorage.getItem(KEY)));
    save(now);
    if (params.has('demo')) {
      // Asked once: a reload goes on from where it is.
      params.delete('demo');
      params.delete('part');
      const rest = params.toString();
      history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
    }
    return now;
  } catch {
    // No address or no storage (a test, a worker): no demo.
    return null;
  }
}

let state = read();

/** This page is played by the demo. Read once. */
export const DEMO: boolean = state !== null;
/** This page is part of a walk (tour.ts), where Sam comes when invited. Read once. */
export const TOUR: boolean = state?.tour !== undefined;
/** Whether Sam is at this page's table because it is Sam's turn; null when the demo leaves that to `?friend`. */
export const DEMO_SAM: boolean | null = TOUR ? null : state?.sam === 'turns' ? samsTurn(state) : null;

const heard = new Set<() => void>();
export const onDemo = (fn: () => void): (() => void) => {
  heard.add(fn);
  return () => void heard.delete(fn);
};
/** The demo as it stands. Only on a page where `DEMO` is true. */
export const demo = (): Demo => state!;
export function setDemo(patch: Partial<Demo>): void {
  state = { ...state!, ...patch };
  save(state);
  for (const fn of heard) fn();
}

/** Start it or stop it, from the settings or its own panel. */
export function switchDemo(on: boolean, game?: GameKey): void {
  location.assign(`${game && !on ? gameHref(game) : homeHref()}?demo${on ? '' : '=off'}`);
}
