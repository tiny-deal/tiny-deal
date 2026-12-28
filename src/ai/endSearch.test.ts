// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { legalPlays, newGame, playCard, TRICKS_TO_WIN, viewFor, type GameState, type PlayerId } from '../engine/germanWhist';
import { EndSearch } from './endSearch';
import { FastSolver } from './fastSolver';
import { heuristicChoice } from './heuristic';
import { Solver } from './solver';

/** A building position with `tricks` building tricks left, Medium's rules playing up to it. */
function late(seed: number, tricks: number): GameState {
  let s = newGame(seed, (seed & 1) as PlayerId);
  while (s.phase === 'build' && s.stock.length > 2 * tricks) s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
  return s;
}

/**
 * The same question, by brute force: every legal card (no shortcuts), each
 * end solved by the old solver (one trick left) or the fast one (two; held to
 * the old one's answers in fastSolver.test.ts), remembered by position.
 */
function bruteWins(s: GameState, me: PlayerId, old: boolean, seen = new Map<string, boolean>()): boolean {
  if (s.phase !== 'build') {
    const key = `${s.hands[0].join('')}|${s.hands[1].join('')}|${s.leader}`;
    if (!seen.has(key)) {
      const leaderMakes = old ? new Solver(s.trump).canForce(s.hands, s.leader, TRICKS_TO_WIN)! : new FastSolver(s.trump).canForce(s.hands, s.leader, TRICKS_TO_WIN)!;
      seen.set(key, s.leader === me ? leaderMakes : !leaderMakes);
    }
    return seen.get(key)!;
  }
  const next = legalPlays(s, s.turn).map((c) => bruteWins(playCard(s, c), me, old, seen));
  return s.turn === me ? next.some(Boolean) : next.every(Boolean);
}

describe('the end-of-building search', () => {
  it('finds a forcing card exactly when brute force says one exists, and its card forces', () => {
    let found = 0;
    for (let seed = 1; seed <= 16; seed++) {
      const tricks = 1 + (seed % 2);
      const s = late(seed, tricks);
      const me = s.turn;
      const old = tricks === 1;
      const seen = new Map<string, boolean>();
      const card = new EndSearch(me).winningCard(s);
      const canForce = legalPlays(s, me).some((c) => bruteWins(playCard(s, c), me, old, seen));
      expect([seed, card !== null]).toEqual([seed, canForce]);
      if (card !== null) {
        expect(bruteWins(playCard(s, card), me, old, seen)).toBe(true);
        found++;
      }
    }
    // Some positions are forced wins and some are not, or the test proves little.
    expect(found).toBeGreaterThan(2);
    expect(found).toBeLessThan(16);
  }, 60_000);

  it('prefers the caller\'s card when it forces too', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = late(seed, 1);
      const me = s.turn;
      const seen = new Map<string, boolean>();
      const forcing = legalPlays(s, me).filter((c) => bruteWins(playCard(s, c), me, true, seen));
      if (forcing.length < 2) continue;
      const pick = forcing[forcing.length - 1]!;
      expect(new EndSearch(me).winningCard(s, [pick])).toBe(pick);
      return;
    }
    throw new Error('no position with two forcing cards in 40 deals');
  }, 60_000);
});
