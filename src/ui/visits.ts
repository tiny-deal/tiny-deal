// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The browser's side of the visit totals (docs/decisions/0015-count-visits-not-visitors.md). It keeps a small note: the
 * week it first came, the last day it came, how many days it has come, and whether it played that day. Once a day, and
 * only after the privacy notice has been closed, it says what follows from the note ("new", "here yesterday"), and once
 * more when a hand is finished. The note itself is never sent. Private deletes it and sends nothing.
 *
 * A side feature (CLAUDE.md, rule 9): nothing here throws, and a visit that could not be counted is simply not counted.
 */
import { dayName, dayNumber, mondayOf, type Gap, type VisitMessage } from '../rooms/visits';
import { APP_CHANNEL } from '../version';
import { DEMO } from './demo/mode';
import { FRIEND } from './friend/mode';
import { pathIs } from './home';
import { getPrivacy, noticeSeen, onPrivacyChange, usedBefore } from './privacy';
import { post } from './records';
import { STAGE } from './stage';
import { isTester } from './tester';

const KEY = 'whimsy-whist:visits:v1';
const MONTHS_KEPT = 13;

export interface VisitNote {
  /** The Monday of the week it first came. */
  week: string;
  /** It was already here when counting began (or its last note ran out), so `week` is only when the note began. */
  before: boolean;
  /** The last day it came. */
  last: string;
  days: number;
  played: boolean;
}

type Said = VisitMessage extends infer M ? (M extends unknown ? Omit<M, 'channel'> : never) : never;

function expired(note: VisitNote, today: string): boolean {
  const end = new Date(`${note.week}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() + MONTHS_KEPT);
  return today >= end.toISOString().slice(0, 10);
}

/** What to say today and the note to keep once it is said, or null if today is already counted. Pure. */
export function visit(note: VisitNote | null, today: string, known: { before: boolean; invited: boolean }): { say: Said; keep: VisitNote } | null {
  const day = dayNumber(today)!;
  const monday = dayName(mondayOf(day));
  if (!note || expired(note, today)) {
    const before = note !== null || known.before;
    return {
      say: before ? { kind: 'before', day: today } : { kind: 'new', day: today, invited: known.invited },
      keep: { week: monday, before, last: today, days: 1, played: false },
    };
  }
  if (today <= note.last) return null;
  const away = day - dayNumber(note.last)!;
  const gap: Gap = away === 1 ? 'yesterday' : away < 7 ? 'week' : away <= 30 ? 'month' : 'longer';
  return {
    say: {
      kind: 'back',
      day: today,
      from: note.before ? 'before' : note.week,
      gap,
      second: note.days === 1,
      week: note.last < monday,
      month: note.last.slice(0, 7) !== today.slice(0, 7),
    },
    keep: { ...note, last: today, days: note.days + 1, played: false },
  };
}

/** The player's own date, not Greenwich's: an evening game is today's. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readNote(): VisitNote | null {
  const n = JSON.parse(localStorage.getItem(KEY) ?? 'null') as VisitNote | null;
  return n && dayNumber(n.week) !== null && dayNumber(n.last) !== null && typeof n.days === 'number' ? n : null;
}

/** Arrived by someone else's table link. Asked as the page opens, before the room code leaves the address (roomCode.ts);
 *  a table opened from here comes from this site's own pages, so it isn't one. */
const INVITED = ((): boolean => {
  try {
    return new URLSearchParams(location.search).has('room') && !document.referrer.startsWith(location.origin);
  } catch {
    return false;
  }
})();

/** Nobody's visit: a demo, a pretend friend, a frozen scene, the lab, a tester's browser (tester.ts), or a branch preview (which keeps no records either). */
const notAVisit = (): boolean => DEMO || FRIEND !== null || STAGE !== null || pathIs('lab') || pathIs('strength') || pathIs('usage') || isTester() || import.meta.env.VITE_RECORDS === 'off';

const may = (): boolean => !notAVisit() && noticeSeen() && getPrivacy() !== 'private';
/** Kept only once the server has it, so a visit offline or to a server that doesn't count yet is said again later. */
async function say(said: Said, keep: VisitNote): Promise<void> {
  if (!(await post('visits', { ...said, channel: APP_CHANNEL }))) return;
  // Private may have been chosen meanwhile.
  if (getPrivacy() !== 'private') localStorage.setItem(KEY, JSON.stringify(keep));
}

let busy: Promise<void> = Promise.resolve();
/** One at a time, so a hand finished at once waits for its visit to be counted. */
function queue(step: () => Promise<void>): void {
  busy = busy.then(step).catch((err: unknown) => console.warn('Could not count this visit', err));
}

export function countVisit(): void {
  queue(async () => {
    if (!may() || document.visibilityState !== 'visible') return;
    const next = visit(readNote(), localToday(), { before: usedBefore(), invited: INVITED });
    if (next) await say(next.say, next.keep);
  });
}

/** A hand was finished today. Once a day. */
export function countPlayed(): void {
  countVisit();
  queue(async () => {
    if (!may()) return;
    const note = readNote();
    if (!note || note.played || note.last !== localToday()) return;
    await say({ kind: 'played', day: note.last }, { ...note, played: true });
  });
}

/** Count this visit, and the next day's if the tab is still open then; and forget everything at Private. */
export function startVisits(): void {
  if (notAVisit()) return;
  countVisit();
  document.addEventListener('visibilitychange', countVisit);
  onPrivacyChange(() => {
    try {
      if (getPrivacy() === 'private') localStorage.removeItem(KEY);
    } catch {
      // No storage, no note.
    }
  });
}
