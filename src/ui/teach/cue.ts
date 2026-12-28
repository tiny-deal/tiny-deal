// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Teach me this game (phase T; docs/plans/22-teach-me.md): the cue layer every game shares.
 *
 * A cue is a trigger, a pure function of what the learner can see, and a line in the owner's words. Only the learner's
 * screen draws it, from their own seat's view, so nobody else sees it or waits for it. One cue shows at a time: the
 * first in a game's list that fires, so each game lists its most specific cues first.
 */

/** The longest a line may be: two lines on a small phone's felt (the probe checks it drawn). */
export const CUE_MAX = 84;

/** The switch in Player Settings: off, every cue (*Teach me*), or only the rules (*Remind me*). Placeholder names. */
export type TeachLevel = 'off' | 'teach' | 'remind';

export interface Cue<Seen> {
  /** Stable, for tests and for thinning out later (plan 22, turn 4). */
  id: string;
  /** `remind`: a rule, at the moment it bites (shown at both levels). `teach`: what is happening and what you may do. */
  level: 'teach' | 'remind';
  when(seen: Seen): boolean;
  /** The line, suits as their symbols (drawn in their own ink). */
  say(seen: Seen): string;
}

/** The cue to show, if any: the first that fires among those the level shows. */
export function cueFor<Seen>(cues: readonly Cue<Seen>[], seen: Seen, level: TeachLevel): Cue<Seen> | null {
  if (level === 'off') return null;
  for (const c of cues) {
    if (level === 'remind' && c.level !== 'remind') continue;
    try {
      if (c.when(seen)) return c;
    } catch (err) {
      // A side feature never takes the game down with it (CLAUDE.md rule 9).
      console.error('teach me: a cue failed', c.id, err);
    }
  }
  return null;
}

/** The line of the cue to show, or null; never throws. */
export function cueLine<Seen>(cues: readonly Cue<Seen>[], seen: Seen | null, level: TeachLevel): string | null {
  if (seen === null) return null;
  const c = cueFor(cues, seen, level);
  if (!c) return null;
  try {
    return c.say(seen);
  } catch (err) {
    console.error('teach me: a cue failed', c.id, err);
    return null;
  }
}

/** A line, and which cue said it. */
export interface CueShown {
  id: string;
  line: string;
}

/** The cue to show and its line, or null; never throws. Leaves out the cues this player has outgrown (thinning). */
export function cueOf<Seen>(cues: readonly Cue<Seen>[], seen: Seen | null, level: TeachLevel): CueShown | null {
  if (seen === null) return null;
  const c = cueFor(
    cues.filter((x) => !isQuiet(x.id)),
    seen,
    level,
  );
  if (!c) return null;
  try {
    return { id: c.id, line: c.say(seen) };
  } catch (err) {
    console.error('teach me: a cue failed', c.id, err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Thinning out (plan 22, turn 4): a cue shown on QUIET_AFTER of your moves has made its point, and goes quiet. This
// browser's own count, never sent; switching Teach me off clears it, so turning it back on starts afresh. A staged
// address (the boards) counts nothing and keeps every cue.
// ---------------------------------------------------------------------------

export const QUIET_AFTER = 5;
const SEEN_KEY = 'whimsy-whist:teach-seen:v1';
let counts: Record<string, number> | null = null;

function load(): Record<string, number> {
  if (counts) return counts;
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(SEEN_KEY);
    counts = raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    counts = {};
  }
  return counts;
}

function save(): void {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(counts ?? {}));
  } catch {
    // Private mode: thinning just doesn't stick.
  }
}

let counting = true;
/** Turned off on a staged address: the boards show every cue, every time. */
export function stopCounting(): void {
  counting = false;
}

export function isQuiet(id: string): boolean {
  return counting && (load()[id] ?? 0) >= QUIET_AFTER;
}

/** A cue was shown at one of your moves. */
export function noteShown(id: string): void {
  if (!counting) return;
  const c = load();
  c[id] = (c[id] ?? 0) + 1;
  save();
}

/** Teach me switched off: every cue speaks again next time. */
export function forgetShown(): void {
  counts = {};
  save();
}
