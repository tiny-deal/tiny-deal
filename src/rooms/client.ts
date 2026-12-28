// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The browser's side of the rooms API: the routes, typed, and nothing else.
 *
 * No React, no timers, no storage — those belong to `useRoom`. Keeping this
 * a plain object over an injected `fetch` is what lets the tests drive it
 * against the real `handle()` and the in-memory store, so the client and the
 * server are checked against each other rather than against a mock of either.
 */
import { APP_CHANNEL } from '../version';
import type { Algorithm, CastMember, GameKey, JoinResult, LoggedAction, PollResult, RoomView, TableMove, TableRuleSet } from './protocol';

/** A refusal the server explained. `status` is what callers branch on. */
export class RoomsHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'RoomsHttpError';
  }
}

/** Given both, the room opens already playing that hand — inviting mid-game
 *  (docs/plans/02-unify.md), not just "play this deal with me." */
export interface OpenSeeded {
  dealer: number;
  actions: readonly LoggedAction[];
}

export interface RoomsClient {
  /** `cast`: the AIs to bring (solo's own, plan 17); a fresh cast is drawn without it. `rules`: the table's rules so far. */
  open(game: GameKey, name: string, seed?: number, seeded?: OpenSeeded, cast?: readonly CastMember[], rules?: TableRuleSet): Promise<JoinResult>;
  /** Arrive at a table, or — with your token — say you're back. */
  join(room: string, name: string, token?: string): Promise<JoinResult>;
  /** The table, and `game`'s actions from `since` (the latest game if omitted). Your token marks you present. */
  poll(room: string, opts: { game?: number; since: number; token?: string }): Promise<PollResult>;
  /** Name, vote, ready, shuffle, ghost, rejoin, deal, over, stop. */
  move(room: string, token: string, move: TableMove): Promise<RoomView>;
  /**
   * Append at `index` of `game`. A 409 means someone got there first: poll
   * and look. `by` is the AI algorithm that chose the action, when this
   * browser chose it for an AI (plan 17).
   */
  append(room: string, token: string, game: number, index: number, seat: number, action: unknown, by?: Algorithm): Promise<{ index: number }>;
}

export function roomsClient(base: string, fetchFn: typeof fetch = (...a) => fetch(...a)): RoomsClient {
  const root = base.replace(/\/+$/, '');

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const res = await fetchFn(`${root}/${path}`, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: 'no-store',
    });
    let json: unknown = null;
    try {
      json = await res.json();
    } catch {
      // A proxy or Lambda's own refusal may not be ours; the status still says enough.
    }
    if (!res.ok) {
      const message = (json as { error?: string; Message?: string } | null)?.error ?? (json as { Message?: string } | null)?.Message;
      throw new RoomsHttpError(res.status, message ?? `rooms api answered ${res.status}`);
    }
    return json as T;
  }

  return {
    open: (game, name, seed, seeded, cast, rules) => call('POST', 'rooms', { game, name, seed, dealer: seeded?.dealer, actions: seeded?.actions, cast, rules, channel: APP_CHANNEL }),
    join: (room, name, token) => call('POST', `rooms/${room}/join`, { name, token }),
    poll(room, { game, since, token }) {
      const q = new URLSearchParams({ since: String(since) });
      if (game !== undefined) q.set('game', String(game));
      if (token) q.set('token', token);
      return call('GET', `rooms/${room}?${q}`);
    },
    move: (room, token, move) => call('POST', `rooms/${room}/table`, { token, ...move }),
    append: (room, token, game, index, seat, action, by) => call('POST', `rooms/${room}/actions`, { token, game, index, seat, action, ...(by ? { by } : {}) }),
  };
}
