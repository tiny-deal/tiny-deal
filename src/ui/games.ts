// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every game behind one shape, and the two things every game does with it:
 * restore a session on load, and write it back after every action.
 *
 * Each game's controller used to carry its own copy of both — four `initial()`
 * functions that differed only in which engine they called, and three
 * `initialDealer()` helpers that were the same modular arithmetic written
 * three ways. The specs themselves are in src/engine/specs.ts; here each game
 * gets a place to keep its session, which is a browser's concern.
 */
import type { Difficulty } from '../ai/types';
import { isCard, type Card } from '../engine/cards';
import { other, toActions, type Action as WhistAction } from '../engine/germanWhist';
import { isRulesEntry, knowsRules } from '../engine/houseRules';
import { randomSeed } from '../engine/rng';
import { firstDealer, type GameRecord, type GameSpec } from '../engine/spec';
import { GAME_KEYS, mostSeats, SEATS_PER_GAME, type GameKey } from '../rooms/protocol';
import { seedFromUrl, sessionStore, type SavedSessionOf } from './storage';

export * from '../engine/specs';
export type { Dealing, TableSpec } from '../engine/spec';

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------

/**
 * A record's actions, each paired with the seat whose turn it was
 * (docs/records.md rule 5: "every action with the seat that made it"). A
 * room's log already carries this; a solo save holds bare actions, so a
 * finished game is replayed once more here, reading whose turn it was before
 * each apply. Every engine's state has `turn`, which is what this leans on.
 */
export function seatedActions<State extends { turn: number }, Action>(
  spec: GameSpec<State, Action>,
  record: GameRecord<Action>,
): { seat: number; action: Action }[] {
  // House rules, when a game opens with them, are the Dealer's to say, and the game is dealt by them from the start.
  const opening = isRulesEntry(record.actions[0]) ? record.actions.slice(0, 1) : [];
  let state = spec.replay({ ...record, actions: opening });
  const played = record.actions.slice(opening.length).map((action) => {
    const seat = state.turn;
    state = spec.apply(state, action);
    return { seat, action };
  });
  return [...opening.map((action) => ({ seat: record.dealer, action })), ...played];
}

/** What a game hands `submitSolo` (docs/records.md): the game so far, built
 *  between hands and once more when it is over. */
export interface RecordSoFar<Action> {
  seed: number;
  dealer: number;
  actions: readonly { seat: number; action: Action }[];
  /** The table's seat count: solo is always you plus the rest AI. */
  seats: number;
  difficulty: Difficulty;
  /** Each seat's AI level, by seat (null for a person's). */
  levels?: readonly (Difficulty | null)[];
}

/**
 * The game's record so far, ready to send — between hands, and once the game
 * is over (docs/records.md rule 6) — or `undefined` mid-hand, or if building
 * one failed. Recording is a side feature bolted onto the game; a bug in it
 * must never take the game down with it,
 * so a failure here is caught and logged rather than thrown into render.
 * (This is exactly the crash that prompted the rule: a bad replay here once
 * blanked the screen on the winning card, and because the throw happened
 * before the session could be persisted, reloading replayed the same card
 * into the same crash forever.)
 */
export function recordSoFar<State extends { phase: string; turn: number }, Action>(
  spec: GameSpec<State, Action>,
  state: State,
  difficulty: Difficulty,
  levels?: readonly (Difficulty | null)[],
): RecordSoFar<Action> | undefined {
  if (state.phase !== 'over' && state.phase !== 'handOver') return undefined;
  try {
    const rec = spec.record(state);
    return { seed: rec.seed, dealer: rec.dealer, actions: seatedActions(spec, rec), seats: spec.seats, difficulty, ...(levels ? { levels } : {}) };
  } catch (err) {
    console.error('could not build a record of the finished game; the game itself is unaffected', err);
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// Where each game's session is kept
// ---------------------------------------------------------------------------

export type Store<Tally> = ReturnType<typeof sessionStore<Tally>>;

/** German Whist's saves had moved on a version before the games agreed on a key. */
const storeKey = (game: GameKey) => (game === 'german-whist' ? 'whimsy-whist:whist:v2' : `whimsy-whist:${game}:v1`);

/** Every game's saved session, by key; its tally is a count per seat. */
export const STORES = Object.fromEntries(
  GAME_KEYS.map((game) => [game, sessionStore<number[]>(storeKey(game), SEATS_PER_GAME[game], () => Array.from({ length: SEATS_PER_GAME[game] }, () => 0), mostSeats(game))]),
) as Record<GameKey, Store<number[]>>;

// ---------------------------------------------------------------------------
// Restore and persist, once
// ---------------------------------------------------------------------------

export interface Session<State, Tally> {
  game: State;
  difficulty: Difficulty;
  tally: Tally;
}

/**
 * As much of a saved game as today's rules still allow: all of it, or, when
 * a rule changed under it (a deploy), the longest start of it that still
 * replays, so a reload keeps the game up to the last move that is still
 * legal instead of throwing it away. Every start of a legal game is legal,
 * so the longest is found by halving. Null only when not even the deal
 * replays.
 */
export function replayable<S, A>(spec: GameSpec<S, A>, saved: GameRecord<A>): { state: S; actions: A[] } | null {
  const at = (n: number): S | null => {
    try {
      return spec.replay({ seed: saved.seed, dealer: saved.dealer, actions: saved.actions.slice(0, n) });
    } catch {
      return null;
    }
  };
  // Rules a newer build wrote (houseRules.ts): no start of that game is this one's to play.
  if (!knowsRules(spec.house, saved.actions[0])) return null;
  const all = at(saved.actions.length);
  if (all !== null) return { state: all, actions: [...saved.actions] };
  if (at(0) === null) return null;
  let lo = 0;
  let hi = saved.actions.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (at(mid) !== null) lo = mid;
    else hi = mid;
  }
  return { state: at(lo)!, actions: saved.actions.slice(0, lo) };
}

/**
 * The session to open with: the deal named in the URL, or the saved game, or a
 * fresh one. A save that no longer replays — a rule changed under it — is
 * dropped rather than guessed at.
 */
export function restoreSession<S, A, T>(spec: GameSpec<S, A>, store: Store<T>, legacy?: () => GameRecord<A> | null): Session<S, T> {
  const fresh = (seed: number): Session<S, T> => ({
    game: spec.newGame(seed, firstDealer(spec.seats)),
    difficulty: 'medium',
    tally: store.emptyTally(),
  });

  const urlSeed = seedFromUrl();
  if (urlSeed !== null) return fresh(urlSeed);

  const saved = store.load();
  if (saved) {
    try {
      return {
        game: spec.replay({ seed: saved.seed, dealer: saved.dealer, actions: saved.actions as A[] }),
        difficulty: saved.difficulty,
        tally: saved.tally,
      };
    } catch {
      // A save from an older rule set: start fresh rather than guess.
    }
  }

  // Nothing under the current key: a game may still be sitting under an older
  // format. Only German Whist has one, and it can go once it has been read.
  const old = legacy?.();
  if (old) {
    try {
      return { game: spec.replay(old), difficulty: 'medium', tally: store.emptyTally() };
    } catch {
      // ignore
    }
  }
  return fresh(randomSeed());
}

/** Write the session back. Called after every action, so it stays cheap. */
export function persistSession<S, A, T>(spec: GameSpec<S, A>, store: Store<T>, game: S, difficulty: Difficulty, tally: T): void {
  const r = spec.record(game);
  store.save({ seed: r.seed, dealer: r.dealer, actions: [...r.actions], difficulty, tally });
}

/**
 * German Whist saved `{seed, firstLeader, moves}` under its own key before the
 * games agreed on a shape. Read it once so a game in progress survives the
 * change, then forget it. Safe to delete this and the key with it later.
 */
const WHIST_LEGACY_KEY = 'whimsy-whist:session:v1';

export function whistLegacySave(): GameRecord<WhistAction> | null {
  try {
    const raw = localStorage.getItem(WHIST_LEGACY_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as { seed?: unknown; firstLeader?: unknown; moves?: unknown };
    if (typeof d.seed !== 'number' || (d.firstLeader !== 0 && d.firstLeader !== 1) || !Array.isArray(d.moves)) return null;
    if (!d.moves.every((m) => typeof m === 'string' && isCard(m))) return null;
    return { seed: d.seed, dealer: other(d.firstLeader), actions: toActions(d.moves as Card[]) };
  } catch {
    return null;
  }
}

export type { SavedSessionOf };
