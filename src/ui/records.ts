// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The browser's side of the records archive (docs/records.md): sending a
 * finished solo game once, and the two things a Keep-stats player can do
 * with their own id. Every call is a no-op with no rooms server configured
 * (`roomsUrl()` null); `submitSolo` is also a no-op under Private, and it
 * never sends the same finished game twice.
 *
 * A room game is never uploaded from here: the room itself records it at
 * game over (`src/rooms/rooms.ts`), per rule 6 — this file only ever talks
 * to `POST /records`, `/records/unlink` and `/records/delete`, and reads a
 * Keep-stats player's own games back from `/records/mine` (the lab).
 */
import type { Difficulty } from '../ai/types';
import type { Algorithm, GameKey } from '../rooms/protocol';
import { APP_CHANNEL, APP_VERSION } from '../version';
import { getPrivacy, markSent, recordSalt, statsId, wasSent } from './privacy';
import { roomsUrl } from './rooms';
import { DEMO } from './demo/mode';

interface RecordSeat {
  kind: 'human' | 'ai';
  playerId?: string | null;
  /** The level it started at, or a lab engine (docs/notebook.md, entry 104). */
  difficulty?: Algorithm;
}

export interface SoloRecord {
  game: GameKey;
  seed: number;
  dealer: number;
  /** `by`: the AI algorithm that chose it, when an AI did (plan 17). */
  actions: readonly { seat: number; action: unknown; by?: Algorithm }[];
  /** How many seats the table has in all; the rest, besides you, are AI. */
  seats: number;
  difficulty: Difficulty;
  /** Each seat's AI level, by seat (null for yours); `difficulty` for any it leaves out. */
  levels?: readonly (Difficulty | null)[];
  assisted: boolean;
}

export async function post(path: string, body: unknown): Promise<boolean> {
  const base = roomsUrl();
  if (!base) return false;
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * One id for a solo game, from its first hand to its last: the game sent
 * after each hand is the same game carried further, which the server accepts
 * under the id it already has (records.md rule 6). The browser's own salt,
 * never sent, keeps the id from saying anything about the browser, and keeps
 * two people playing the same deal link from sharing one.
 */
async function soloRecordId(r: Pick<SoloRecord, 'game' | 'seed' | 'dealer'>): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([recordSalt(), r.game, r.seed, r.dealer]));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return `solo-${hex(digest).slice(0, 32)}`;
}

/** Send a solo game to the archive, as far as it has gone. Does nothing
 *  under Private, with no records server configured, or for a game already
 *  sent this far. Recording
 *  is a side feature: it never throws and never rejects, so a bug in it (or
 *  in a browser missing `crypto.subtle`) can only mean this game goes
 *  unsent, never a crash — see `recordSoFar` in `games.ts`, which this
 *  mirrors for the same reason. */
export async function submitSolo(r: SoloRecord): Promise<void> {
  try {
    if (getPrivacy() === 'private') return;
    if (!roomsUrl()) return;
    // Nobody played a demo's games.
    if (DEMO) return;
    // A branch preview (branch-preview.yml) is for looking at a change: its games are not kept.
    if (import.meta.env.VITE_RECORDS === 'off') return;
    const id = await soloRecordId(r);
    if (wasSent(id, r.actions.length)) return;
    const seats: RecordSeat[] = [
      { kind: 'human', playerId: statsId() },
      // The level each AI started at; every move says which algorithm chose it (`by`).
      ...Array.from({ length: Math.max(0, r.seats - 1) }, (_, i): RecordSeat => ({
        kind: 'ai',
        difficulty: r.actions.find((a) => a.seat === i + 1 && a.by)?.by ?? r.levels?.[i + 1] ?? r.difficulty,
      })),
    ];
    const ok = await post('records', {
      id,
      game: r.game,
      seed: r.seed,
      dealer: r.dealer,
      actions: r.actions,
      seats,
      assisted: r.assisted,
      appVersion: APP_VERSION,
      channel: APP_CHANNEL,
    });
    if (ok) markSent(id, r.actions.length);
  } catch (err) {
    console.error('could not send the finished game to the archive', err);
  }
}

/** Leaving Keep stats without deleting: past games stay in the dataset,
 *  anonymous from now on. Resolves true on success; never throws. */
export async function unlinkAll(): Promise<boolean> {
  const id = statsId();
  if (!id) return true;
  return post('records/unlink', { playerId: id });
}

/** Leaving Keep stats and removing every game it is linked to. */
export async function deleteAll(): Promise<boolean> {
  const id = statsId();
  if (!id) return true;
  return post('records/delete', { playerId: id });
}

// ---------------------------------------------------------------------------
// Reading your own games back: the lab (docs/backlog.md, phase 2)
// ---------------------------------------------------------------------------

/** A seat as you read it back: yours, someone else's, or an AI's. */
export type MineSeat = { kind: 'human'; you: boolean } | { kind: 'ai'; difficulty: Algorithm };

export interface MineSummary {
  id: string;
  game: GameKey;
  date: string;
  complete: boolean;
  result: { score: readonly number[]; winner: number | null };
  seats: readonly MineSeat[];
  moves: number;
}

export interface MineRecord extends Omit<MineSummary, 'moves'> {
  seed: number;
  dealer: number;
  actions: readonly { seat: number; action: unknown; by?: Difficulty }[];
  assisted: boolean;
  appVersion: string;
}

/** Why there is nothing to show: no Keep-stats id on this device, no records server, or it could not be reached. */
export type MineError = 'no-id' | 'offline' | 'failed';

async function read<T>(path: string, body: unknown): Promise<T | MineError> {
  const base = roomsUrl();
  if (!base) return 'offline';
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) return 'failed';
    return (await res.json()) as T;
  } catch {
    return 'failed';
  }
}

/** Your games, newest first, by this device's Keep-stats id. */
export async function fetchMine(): Promise<MineSummary[] | MineError> {
  const playerId = statsId();
  if (!playerId) return 'no-id';
  const r = await read<{ games: MineSummary[] }>('records/mine', { playerId });
  return typeof r === 'string' ? r : r.games;
}

/** One of your games, whole, to replay. */
export async function fetchMineGame(id: string): Promise<MineRecord | MineError> {
  const playerId = statsId();
  if (!playerId) return 'no-id';
  const r = await read<{ game: MineRecord }>('records/mine/game', { playerId, id });
  return typeof r === 'string' ? r : r.game;
}
