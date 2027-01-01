// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Reading and writing what the browser remembers: one saved game per game, and
 * the preferences. Every game stores the same shape, so `sessionStore` is the
 * only reader and writer; `src/ui/games.ts` says which key each game uses.
 */
import type { TeachLevel } from './teach/cue';
import { appLevel, type Level } from '../ai/types';
import { DEFAULT_LOOK, readLook, type Look } from './look';
import type { HandSort } from './handSort';
import { DEMO, TOUR } from './demo/mode';
import { APP_CHANNEL } from '../version';

/**
 * A game's saved session. Every game stores the same shape — the seed, who
 * dealt, the actions since, the difficulty and the running tally — so one
 * reader and writer will do, with each game saying how to check its own.
 */
export interface SavedSessionOf<Tally> {
  seed: number;
  dealer: number;
  actions: unknown[];
  difficulty: Level;
  /** Each seat's AI level, null for a person's seat (plan 12b). Older saves have none: Medium throughout. */
  levels?: (Level | null)[];
  tally: Tally;
  /** Drawn, and its cards not yet given out: nothing anybody would miss. */
  undealt?: true;
}

/** Where games are kept: a demo's in the tab, so the ones it plays never replace yours (demo/mode.ts). */
const sessions = (): Storage => (DEMO ? sessionStorage : localStorage);

/** `most`: the most seats the game may have. A table of fewer is as good: the log says how many sat (houseRules.ts). */
export function sessionStore<Tally>(key: string, seats: number, emptyTally: () => Tally, most: number = seats) {
  return {
    /** A blank tally, so a caller restoring a session need not know its shape. */
    emptyTally,
    load(): SavedSessionOf<Tally> | null {
      try {
        const raw = sessions().getItem(key);
        if (!raw) return null;
        const d = JSON.parse(raw) as Partial<SavedSessionOf<Tally>>;
        if (typeof d.seed !== 'number' || !Array.isArray(d.actions)) return null;
        if (typeof d.dealer !== 'number' || d.dealer < 0 || d.dealer >= most) return null;
        // A stored Random or Chart is Medium now (docs/design.md); the saved data is read, never rewritten.
        const difficulty = appLevel(d.difficulty);
        if (difficulty === null) return null;
        const tally = Array.isArray(d.tally) && (d.tally as unknown[]).length === seats ? (d.tally as Tally) : emptyTally();
        const levels =
          Array.isArray(d.levels) && (d.levels.length === seats || (most > seats && d.levels.length > 1 && d.levels.length <= most)) && d.levels.every((l) => l === null || appLevel(l) !== null)
            ? d.levels.map((l) => (l === null ? null : appLevel(l)!))
            : undefined;
        return { seed: d.seed, dealer: d.dealer, actions: d.actions, difficulty, ...(levels ? { levels } : {}), tally, ...(d.undealt === true ? { undealt: true as const } : {}) };
      } catch {
        return null;
      }
    },
    save(s: SavedSessionOf<Tally>): void {
      try {
        sessions().setItem(key, JSON.stringify(s));
      } catch {
        // Storage unavailable (private mode etc.); the game still works, it
        // just won't resume.
      }
    },
    /** A finished or stopped game is not resumed as a game (docs/plans/02-unify.md):
     *  there is nothing left to play, so it is simply not there next reload. */
    clear(): void {
      try {
        sessions().removeItem(key);
      } catch {
        // ignore
      }
    },
  };
}

export function seedFromUrl(): number | null {
  const v = new URLSearchParams(location.search).get('seed');
  if (v === null) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/**
 * `?from=29`, on any build but the released site: the game's reference match (its backdrop, gameRegistry.ts) played on live
 * from its twenty-ninth step, to see something in motion without playing up to it. With `?seed=`, that seed's game
 * instead, as Easy plays it (playedTo.ts).
 */
export function stepFromUrl(): number | null {
  if (APP_CHANNEL === 'prod') return null;
  const v = new URLSearchParams(location.search).get('from');
  return v !== null && /^\d+$/.test(v) ? Number(v) : null;
}

export function dealUrl(seed: number): string {
  const url = new URL(location.href);
  url.search = `?seed=${seed}`;
  return url.toString();
}

// ---------------------------------------------------------------------------
// Preferences (separate from the game record so they survive a new deal).
// ---------------------------------------------------------------------------

export type ConfirmMode = 'auto' | 'always' | 'never';
export type SpeedPref = 'fast' | 'normal' | 'slow';

export interface Prefs {
  /** Whether a play needs a second tap. 'auto' = yes on touch screens, no with a mouse. */
  confirmPlays: ConfirmMode;
  /** Pace of animations and AI pauses. */
  speed: SpeedPref;
  /** The look of the table: yours alone (look.ts). */
  look: Look;
  /** How your hand is sorted: trump first, or spades first whatever trump is (handSort.ts). */
  sort: HandSort;
  /**
   * German Whist's AI as one of the lab's engines, drawn by each game's seed (src/ai/lab.ts; docs/notebook.md,
   * entry 104). Solo only; switched on at `/lab`, which nothing links to.
   */
  labOpponents: boolean;
  /** Teach me this game (plan 22): off, every cue, or only the rules. Yours alone; never recorded or sent. */
  teach: TeachLevel;
}

const PREFS_KEY = 'whimsy-whist:prefs:v1';
const DEFAULT_PREFS: Prefs = { confirmPlays: 'auto', speed: 'normal', look: DEFAULT_LOOK, sort: 'trump', labOpponents: false, teach: 'off' };

/** A walk's hurry (demo/tour.ts), over whatever speed is yours, and never saved as it. */
const HURRY_KEY = 'whimsy-whist:demo-hurry';
export function setHurry(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(HURRY_KEY, '1');
    else sessionStorage.removeItem(HURRY_KEY);
  } catch {
    // No storage: it takes as long as it takes.
  }
}
const hurried = (): boolean => TOUR && sessionStorage.getItem(HURRY_KEY) !== null;

export function loadPrefs(): Prefs {
  try {
    const prefs = readPrefs();
    return hurried() ? { ...prefs, speed: 'fast', confirmPlays: 'never' } : prefs;
  } catch {
    return DEFAULT_PREFS;
  }
}

function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const data = JSON.parse(raw) as Partial<Prefs>;
    const confirmPlays = ['auto', 'always', 'never'].includes(data.confirmPlays ?? '')
      ? (data.confirmPlays as ConfirmMode)
      : DEFAULT_PREFS.confirmPlays;
    const speed = ['fast', 'normal', 'slow'].includes(data.speed ?? '') ? (data.speed as SpeedPref) : DEFAULT_PREFS.speed;
    const sort = data.sort === 'spades' ? 'spades' : DEFAULT_PREFS.sort;
    const teach = data.teach === 'teach' || data.teach === 'remind' ? data.teach : 'off';
    return { confirmPlays, speed, look: readLook(data.look), sort, labOpponents: data.labOpponents === true, teach };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(p: Prefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(hurried() ? { ...p, speed: readPrefs().speed, confirmPlays: readPrefs().confirmPlays } : p));
  } catch {
    // ignore
  }
}

/** True on devices whose primary input can't hover (phones, tablets). */
export function isTouchPrimary(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

export function needsConfirm(mode: ConfirmMode): boolean {
  if (mode === 'always') return true;
  if (mode === 'never') return false;
  return isTouchPrimary();
}

