// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Feedback (the owner, 2026-10-17: "feedback channel looks great"): a note a player writes in the gear sheet, sent
 * with the details the sheet showed them before they sent it, and nothing else. Anonymous both ways: nothing in it
 * says who sent it, and there is no way to reply. It is not a record (docs/records.md): it is kept apart, never
 * replayed into the dataset, and read back only by `scripts/records-pull.mjs feedback`.
 *
 * What a note may carry, and no more:
 * - `text`: what they wrote, up to MAX_TEXT characters;
 * - `game`: which game the gear was opened from, if any;
 * - `version`: the app's version, and `channel` (pre-release or released);
 * - `device`: the browser's own description of itself, the screen's size, the language and how the page was laid out
 *   (`layout`: the page's size, zoom, text size, card size and where your hand's ends lie), as shown;
 * - `attached`: if they chose to attach it, the game so far as its actions, bounded in size.
 *
 * Kept by month and date, never by time of day, like a record (docs/records.md: no exact times).
 */
import { isGameKey, type GameKey } from './protocol';
import type { Ids } from './rooms';

export const MAX_TEXT = 2000;
const MAX_SHORT = 40;
const MAX_UA = 300;
const MAX_LAYOUT = 300;
/** The attached game, as JSON: a whole Hearts match is a few tens of KB. */
export const MAX_ATTACHED = 60_000;

export interface Feedback {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  text: string;
  game: GameKey | null;
  version: string;
  channel: string;
  /** `layout` is empty from a page older than it (2026-12-22). */
  device: { browser: string; screen: string; language: string; layout: string };
  /** The game so far, as JSON, if attached. */
  attached: string | null;
}

export interface FeedbackStore {
  put(note: Feedback): Promise<void>;
}

export class FeedbackError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function memoryFeedbackStore(): FeedbackStore & { notes: Feedback[] } {
  const notes: Feedback[] = [];
  return {
    notes,
    async put(note) {
      notes.push(note);
    },
  };
}

const short = (v: unknown, max = MAX_SHORT): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Checks a note and keeps it. Answers only that it was kept: there is nothing to come back for. */
export async function submitFeedback(store: FeedbackStore, ids: Ids, now: number, body: unknown): Promise<{ ok: true }> {
  if (typeof body !== 'object' || body === null) throw new FeedbackError(400, 'a note is an object');
  const b = body as Record<string, unknown>;
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (text.length === 0) throw new FeedbackError(400, 'a note needs some text');
  if (text.length > MAX_TEXT) throw new FeedbackError(400, `a note is at most ${MAX_TEXT} characters`);
  const device = (typeof b.device === 'object' && b.device !== null ? b.device : {}) as Record<string, unknown>;
  let attached: string | null = null;
  if (b.attached !== undefined && b.attached !== null) {
    attached = JSON.stringify(b.attached);
    if (attached.length > MAX_ATTACHED) throw new FeedbackError(400, 'the attached game is too long');
  }
  await store.put({
    id: ids.token().slice(0, 16),
    date: new Date(now).toISOString().slice(0, 10),
    text,
    game: isGameKey(b.game) ? b.game : null,
    version: short(b.version),
    channel: short(b.channel),
    device: { browser: short(device.browser, MAX_UA), screen: short(device.screen), language: short(device.language), layout: short(device.layout, MAX_LAYOUT) },
    attached,
  });
  return { ok: true };
}
