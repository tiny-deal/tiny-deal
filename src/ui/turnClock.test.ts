// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { SPECS } from '../engine/specs';
import { countMs, LIMITS_MS, restMs } from '../rooms/pace';
import { GAME_KEYS, type LoggedAction, type Owed } from '../rooms/protocol';
import { brainFor } from './friend/brain';
import { mulberry32 } from '../engine/rng';
import { roundOf, waitingFor, type AnyState } from './owed';
import { clockFrom, phaseOf } from './turnClock';
import { readMoved } from './useRoom';

describe('how a wait goes by', () => {
  it('rests a third of the time, knocks, and counts the last five to ten seconds', () => {
    const parts = (limit: number) => [restMs(limit), limit - restMs(limit) - countMs(limit), countMs(limit)].map((ms) => ms / 1000);
    expect([10, 15, 30, 60, 120].map((s) => parts(s * 1000))).toEqual([[3, 2, 5], [5, 5, 5], [10, 10, 10], [20, 30, 10], [40, 70, 10]]);
    // Every limit knocks at least once before it counts.
    for (const pace of Object.values(LIMITS_MS)) for (const limit of Object.values(pace)) expect(parts(limit)[1]).toBeGreaterThanOrEqual(2);
  });

  it('is at rest, then knocking, then counting', () => {
    const clock = clockFrom(1000, 30_000);
    expect([1000, 10_999, 11_000, 20_999, 21_000, 40_000].map((t) => phaseOf(clock, t))).toEqual(['rest', 'rest', 'knock', 'knock', 'count', 'count']);
  });

  it('keeps the earliest reading of one moment, and takes a new moment', () => {
    const at = (index: number, ms: number) => ({ game: 0, index, at: ms });
    expect(readMoved(at(3, 5000), at(3, 5200))).toEqual(at(3, 5000));
    expect(readMoved(at(3, 5000), at(3, 4900))).toEqual(at(3, 4900));
    expect(readMoved(at(3, 5000), at(3, 9000))).toEqual(at(3, 9000));
    expect(readMoved(at(3, 5000), at(4, 5100))).toEqual(at(4, 5100));
  });
});

/** Every kind of thing a game makes the table wait for, by the phase it is in, played out by its Easy. */
async function kinds(game: (typeof GAME_KEYS)[number]) {
  const brain = await brainFor(game);
  const spec = SPECS[game];
  const log: LoggedAction[] = [];
  const seen: Record<string, Owed> = {};
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    let state: AnyState = spec.newGame(seed, 0);
    log.length = 0;
    expect(waitingFor(game, state, log, false)).toMatchObject({ seat: 0, owed: 'deal', firstDeal: true });
    for (let i = 0; i < 400; i++) {
      const w = waitingFor(game, state, log, true);
      if (!w) break;
      expect(w.seat).toBe(spec.nextDealer(state) ?? state.turn);
      seen[state.phase] = w.owed;
      const action = w.nextDeal ? { type: 'next' } : brain(state, mulberry32(i));
      log.push({ index: log.length, seat: w.seat, action });
      state = spec.apply(state, action);
    }
  }
  return seen;
}

describe('what the table waits for', () => {
  it.each([
    ['hearts', ['pass'], 4],
    ['ninety-nine', ['bid', 'declare'], 3],
    ['oceans-eleven', ['handOver'], 2],
    ['euchre', [], 4],
  ] as const)('%s: a round everyone answers at once is one wait, from its start', async (game, phases, seats) => {
    const brain = await brainFor(game);
    const spec = SPECS[game];
    let state: AnyState = spec.newGame(3, 0);
    const log: LoggedAction[] = [];
    const rounds = new Map<string, { from: number; settle: number }[]>();
    for (let i = 0; i < 30; i++) {
      const w = waitingFor(game, state, log, true)!;
      const round = roundOf(game, state, log.length);
      expect(w.round).toEqual(round);
      if (round) {
        expect(round.taken).toHaveLength(seats);
        expect(round.taken[w.seat]).toBe(false);
        rounds.set(state.phase, [...(rounds.get(state.phase) ?? []), { from: round.from, settle: w.settle }]);
      }
      const action = w.nextDeal ? { type: 'next' } : brain(state, mulberry32(i));
      log.push({ index: log.length, seat: w.seat, action });
      state = spec.apply(state, action);
    }
    expect([...rounds.keys()]).toEqual(expect.arrayContaining([...phases]));
    if (phases.length === 0) expect(rounds.size).toBe(0);
    for (const phase of phases) {
      const first = rounds.get(phase)!.slice(0, seats);
      expect(new Set(first.map((r) => JSON.stringify(r))).size).toBe(1);
    }
  });

  it.each([
    ['german-whist', { build: 'play', score: 'play' }],
    ['hearts', { pass: 'choose', play: 'play', handOver: 'deal' }],
    ['euchre', { bid1: 'choose', bid2: 'choose', discard: 'choose', play: 'play', handOver: 'deal' }],
    ['ninety-nine', { bid: 'choose', declare: 'choose', play: 'play', handOver: 'deal' }],
    ['oh-sht', { bid: 'choose', play: 'play', handOver: 'deal' }],
    ['schnapsen', { play: 'play', handOver: 'deal' }],
    // Turning up a hand's first card is the deal's; drawing or folding is a play's (the owner).
    ['oceans-eleven', { handOver: 'deal', play: 'play' }],
  ] as const)('%s: a deal, a card, or a choice', async (game, want) => {
    expect(await kinds(game)).toMatchObject(want);
  });
});
