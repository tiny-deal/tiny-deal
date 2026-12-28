// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * `seedLocalGame`'s splice, tested the same way `rooms.test.ts` tests
 * everything else that mutates a room directly (docs/plans/02-unify.md):
 * no React, just the room store it reads and writes.
 */
import { describe, expect, it } from 'vitest';
import { legalPlays, newGame as newWhistGame, other, playCard, type Action as WhistAction, type PlayerId } from '../engine/germanWhist';
import { memoryStore } from '../rooms/memory';
import { createRoom, pollRoom, type Ids } from '../rooms/rooms';
import { drawCast } from '../rooms/table';
import { whistSpec } from './games';
import { seedLocalGame } from './useLocalRoom';

function testIds(): Ids {
  let n = 0;
  let r = 0.321;
  return {
    roomId: () => 'LOCAL',
    token: () => `tok-${++n}`,
    hash: (v) => v,
    random: () => (r = (r * 9301 + 0.49297) % 1),
  };
}

/** A real-seat German Whist log for seed/dealer, playing the first legal card every time. */
function whistActions(seed: number, dealer: number): { seat: number; action: WhistAction }[] {
  let state = newWhistGame(seed, other(dealer as PlayerId));
  const log: { seat: number; action: WhistAction }[] = [];
  while (state.phase !== 'over') {
    const seat = state.turn;
    const action: WhistAction = { type: 'play', card: legalPlays(state, seat)[0]! };
    state = playCard(state, action.card);
    log.push({ seat, action });
  }
  return log;
}

describe('seedLocalGame', () => {
  it('splices an exact seed, dealer and log into a fresh room, already dealt', async () => {
    const store = memoryStore();
    const ids = testIds();
    const now = 1_700_000_000_000;
    await createRoom(store, ids, now, { game: 'german-whist', name: 'You' });

    const actions = whistActions(42, 1).slice(0, 3);
    await seedLocalGame(store, 'german-whist', { seed: 42, dealer: 1, actions: actions.map((a) => a.action) });

    const view = (await pollRoom(store, ids, now, 'LOCAL', {})).room;
    expect(view.phase).toBe('playing');
    const game = view.games[0]!;
    expect(game).toMatchObject({ number: 0, game: 'german-whist', seed: 42, dealer: 1, dealt: true, over: false });
    // Exactly one seat is a person (you); the rest are AI.
    expect(game.seats.filter((s) => s !== null)).toHaveLength(1);

    const logged = await pollRoom(store, ids, now, 'LOCAL', {});
    expect(logged.actions.map((a) => a.action)).toEqual(actions.map((a) => a.action));

    // The log replays into exactly the state the actions describe.
    const replayed = whistSpec.replay({ seed: 42, dealer: 1, actions: actions.map((a) => a.action) as WhistAction[] });
    expect(replayed.moves).toHaveLength(actions.length);
  });

  it('an empty action log (a deal link, or a brand-new Replay) leaves the game freshly dealt and unplayed', async () => {
    const store = memoryStore();
    const ids = testIds();
    const now = 1_700_000_000_000;
    await createRoom(store, ids, now, { game: 'german-whist', name: 'You' });

    await seedLocalGame(store, 'german-whist', { seed: 7, dealer: 0, actions: [] });

    const view = (await pollRoom(store, ids, now, 'LOCAL', {})).room;
    expect(view.games[0]).toMatchObject({ seed: 7, dealer: 0, dealt: true });
    const logged = await pollRoom(store, ids, now, 'LOCAL', {});
    expect(logged.actions).toHaveLength(0);
  });

  it('names the AIs by the deal’s seed, keeping each one’s level, so a resumed game gets its names back', async () => {
    const now = 1_700_000_000_000;
    const cast = [
      { name: 'Gary', level: 'hard' },
      { name: 'Lori', level: 'easy' },
      { name: 'Joey', level: 'medium' },
    ] as const;
    // A fresh tab each time: a local room is always LOCAL.
    const named = async (seed: number) => {
      const store = memoryStore();
      const ids = testIds();
      await createRoom(store, ids, now, { game: 'hearts', name: 'You', cast });
      await seedLocalGame(store, 'hearts', { seed, dealer: 0, actions: [] });
      const view = (await pollRoom(store, ids, now, 'LOCAL', {})).room;
      const g = view.games[0]!;
      return { names: g.names.filter((n) => n !== null), levels: g.levels.filter((l) => l !== null), cast: view.cast };
    };
    const first = await named(11);
    // Hearts seats three of the four (the cast is as big as Oh Sh*t needs): the first three, in order.
    expect(first.names).toEqual(drawCast(11).slice(0, 3).map((m) => m.name));
    expect(first.levels).toEqual(['hard', 'easy', 'medium']);
    expect(first.cast.slice(0, 3).map((m) => m.name)).toEqual(first.names);
    // The same deal again (a reload resuming it) names the same people; another deal draws its own.
    expect((await named(11)).names).toEqual(first.names);
    const others = await Promise.all([12, 13, 14, 15].map(async (seed) => (await named(seed)).names.join()));
    expect(new Set([first.names.join(), ...others]).size).toBeGreaterThan(1);
  });

  it('splicing again (Replay, or a new deal link) replaces the room’s one game outright, with no leftover log entries', async () => {
    const store = memoryStore();
    const ids = testIds();
    const now = 1_700_000_000_000;
    await createRoom(store, ids, now, { game: 'german-whist', name: 'You' });

    const first = whistActions(42, 1).slice(0, 2);
    await seedLocalGame(store, 'german-whist', { seed: 42, dealer: 1, actions: first.map((a) => a.action) });
    // Replay: the same deal, from the top. Both splices reuse game number 0.
    await seedLocalGame(store, 'german-whist', { seed: 42, dealer: 1, actions: [] });

    const view = (await pollRoom(store, ids, now, 'LOCAL', {})).room;
    expect(view.games).toHaveLength(1);
    expect(view.games[0]!.number).toBe(0);
    const logged = await pollRoom(store, ids, now, 'LOCAL', {});
    expect(logged.actions).toHaveLength(0);
  });
});
