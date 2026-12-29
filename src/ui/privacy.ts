// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The privacy level a device holds (docs/records.md): Private, Default or
 * Keep stats, plus the secret id only Keep stats generates. Held in
 * localStorage, the same way `storage.ts` holds preferences — this is a
 * separate file because it is a project decision, not a display preference,
 * and because the records client (`records.ts`) and the room hook both read
 * it without needing anything else here.
 */
import { useSyncExternalStore } from 'react';

export type Privacy = 'private' | 'default' | 'keep';

const LEVEL_KEY = 'whimsy-whist:privacy:v1';
/** The Keep-stats secret; never leaves except to /records and, hashed on
 *  arrival, to a room you sit at. */
const STATS_KEY = 'whimsy-whist:stats-id:v1';
/** The one-time disclosure notice has been seen. */
/** v4 since games are watched back (2026-12-29), v3 since visits are counted (2026-12-28), v2 since games are recorded as
 *  they go (2026-10-04): what is kept changed, so everyone is told once more. */
const NOTICE_KEY = 'whimsy-whist:disclosed:v4';
const OLD_NOTICE_KEYS = ['whimsy-whist:disclosed:v1', 'whimsy-whist:disclosed:v2', 'whimsy-whist:disclosed:v3'];
/** The id of the last solo record the server accepted, so a reload does not
 *  resend a finished game. */
const SENT_KEY = 'whimsy-whist:recorded:v1';
const CHANGE_EVENT = 'whimsy-privacy';

const LEVELS: readonly Privacy[] = ['private', 'default', 'keep'];

function isPrivacy(v: string | null): v is Privacy {
  return v !== null && (LEVELS as readonly string[]).includes(v);
}

export function getPrivacy(): Privacy {
  try {
    const v = localStorage.getItem(LEVEL_KEY);
    return isPrivacy(v) ? v : 'default';
  } catch {
    return 'default';
  }
}

export function setPrivacy(p: Privacy): void {
  try {
    localStorage.setItem(LEVEL_KEY, p);
  } catch {
    // Private mode: the choice holds for this tab only.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export function onPrivacyChange(cb: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, cb);
  return () => window.removeEventListener(CHANGE_EVENT, cb);
}

/** The current level, reactive: a component using this re-renders when
 *  Settings (or anything else) changes it. */
export function usePrivacy(): Privacy {
  return useSyncExternalStore(onPrivacyChange, getPrivacy, () => 'default');
}

/** The Keep-stats id, or null at any other level — nothing to send. */
export function statsId(): string | null {
  if (getPrivacy() !== 'keep') return null;
  try {
    return localStorage.getItem(STATS_KEY);
  } catch {
    return null;
  }
}

/** The id to use for Keep stats, generating one the first time it is needed. */
export function ensureStatsId(): string {
  try {
    const existing = localStorage.getItem(STATS_KEY);
    if (existing) return existing;
    const id = crypto.randomUUID();
    localStorage.setItem(STATS_KEY, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

/** Called once unlinking or deleting has gone through, leaving Keep stats. */
export function forgetStatsId(): void {
  try {
    localStorage.removeItem(STATS_KEY);
  } catch {
    // ignore
  }
}

export function noticeSeen(): boolean {
  try {
    return localStorage.getItem(NOTICE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markNoticeSeen(): void {
  try {
    localStorage.setItem(NOTICE_KEY, '1');
  } catch {
    // ignore
  }
}

/** This browser was here before its visits were counted: it closed an older
 *  notice, or has chosen a level (so it may be back from Private, which
 *  deletes the note). Not a new arrival, then (visits.ts). */
export function usedBefore(): boolean {
  return [...OLD_NOTICE_KEYS, LEVEL_KEY].some((k) => localStorage.getItem(k) !== null);
}

/** Whether this game has already been sent at least this far (`moves`
 *  actions in), so a reload does not resend it. */
export function wasSent(id: string, moves: number): boolean {
  try {
    const [sentId, sentMoves] = (localStorage.getItem(SENT_KEY) ?? '').split(' ');
    return sentId === id && Number(sentMoves) >= moves;
  } catch {
    return false;
  }
}

export function markSent(id: string, moves: number): void {
  try {
    localStorage.setItem(SENT_KEY, `${id} ${moves}`);
  } catch {
    // ignore
  }
}

const SALT_KEY = 'whimsy-whist:record-salt:v1';
/**
 * A random value this browser keeps and never sends. A solo game's record id
 * is a hash of it with the game's seed and first dealer, so every write of
 * one game carries the same id (each one carries the record further), while
 * nothing about the id links two games, or a game to this browser.
 */
export function recordSalt(): string {
  try {
    let salt = localStorage.getItem(SALT_KEY);
    if (!salt) {
      salt = crypto.randomUUID();
      localStorage.setItem(SALT_KEY, salt);
    }
    return salt;
  } catch {
    return 'no-storage';
  }
}

/** The one-time notice (Disclosure.tsx): a heading, one plain fact a line, and where to change it. The owner's own
 *  words (2026-10-18), with the vote's rule put exactly; docs/records.md has them verbatim. The rest is the privacy
 *  page's (PrivacyPage.tsx). */
export const NOTICE_TITLE = 'Privacy notice';
export const NOTICE_LINES = [
  'We record the games you play, for AI tuning, usage research, and to make the app better.',
  "Records are anonymous. We don't keep names, only cards and game moves.",
  "We count visits. Once a day, your browser tells us if you are new or coming back, and if you played. It doesn't say who you are, and we keep only the totals.",
  "Turn on Keep stats to link your games to a random ID, so you can see your stats in a future release. This will associate the ID with your device's browser.",
  'Private mode means your visits are never counted and your solo games are never recorded.',
  'If at least half the people at a multiplayer game are in Private mode, the game is not recorded.',
];
export const NOTICE_WHERE = 'Change privacy settings with the gear in the top right.';

/** The notice in one line, under the three levels in Settings. */
export const DISCLOSURE = "We record the games you play, for AI tuning, usage research, and to make the app better. Records are anonymous: we don't keep names, only cards and game moves. We also count visits, and keep only the totals.";

export const LEVEL_LABELS: Record<Privacy, string> = {
  private: 'Private',
  default: 'Default',
  keep: 'Keep stats',
};

export const LEVEL_LINES: Record<Privacy, string> = {
  private: 'Your visits are not counted and your solo games are not recorded. At a table, you vote not to record the game. If it is recorded anyway, your seat is anonymous.',
  default: 'Your games are recorded anonymously.',
  keep: 'Your games are recorded and linked to this device, so you can see your stats in a future release.',
};
