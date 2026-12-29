// SPDX-License-Identifier: AGPL-3.0-or-later
/** Made-up feeds for looking at the live page (`/live?stage=busy`, `quiet`, `empty`): nobody's games, played by each game's reference match. */
import type { GameKey } from '../../rooms/protocol';
import { GAME_UI } from '../gameRegistry';
import type { LiveFeed, LiveGame, LiveReplay } from './liveFeed';

export function stagedLive(scene: string): LiveFeed {
  const at = Date.now();
  const when = (m: number) => new Date(Math.floor((at - m * 60_000) / 60_000) * 60_000).toISOString();
  const game = (ago: number, key: GameKey, over: Partial<LiveGame>): LiveGame => ({
    date: when(ago).slice(0, 10), game: key, site: 'live', seats: [0, 'easy', 'medium', 'hard'], score: [12, 40, 9, 17], winner: null, hands: 3, done: false, assisted: false, rules: [], key, first: when(ago + 20), last: when(ago), now: false, moves: GAME_UI[key].backdrop!.actions.length, ready: true, ...over,
  });
  const recent = [
    game(24, 'hearts', { seats: [3, 'easy', 'medium', 'hard'], done: true, hands: 6 }),
    game(71, 'spades', { seats: ['me', 'medium', 'medium', 'hard'], score: [310, 204], winner: 0, done: true, hands: 8 }),
    game(260, 'german-whist', { seats: [0, 'hard'], score: [6, 7], winner: 1, done: true, hands: 1 }),
    game(395, 'euchre', { seats: [7, 'medium', 'hard', 'medium'], score: [10, 6], winner: 0, done: true, hands: 11 }),
    game(640, 'ninety-nine', { seats: [3, 0, 'hard'], score: [112, 87, 95], hands: 6 }),
    game(1290, 'oceans-eleven', { seats: [5, 0], score: [23, 31], hands: 4, first: null, last: null, date: '2026-12-23' }),
    game(1290, 'knockout-whist', { score: [1, 0, 0, 0], winner: 0, done: true, hands: 7, first: null, last: null, date: '2026-12-22' }),
  ];
  const feed = { at: new Date(at).toISOString(), tables: [] };
  if (scene === 'empty') return { ...feed, games: [] };
  if (scene === 'quiet') return { ...feed, games: recent };
  return {
    ...feed,
    games: [game(1, 'hearts', { key: 'now', seats: [3, 'easy', 'medium', 'hard'], score: [41, 18, 52, 45], hands: 6, now: true, ready: false }), ...recent],
    tables: [{ game: 'spades', phase: 'seating', people: 2, seats: 4 }],
  };
}
export function stagedReplay(key: string): LiveReplay {
  const { seed, dealer, actions } = GAME_UI[key as GameKey].backdrop!;
  return { game: key, seed, dealer, actions: [...actions] };
}

/** Players 3, 5 and 7 have been before, so they have their colours. */
export function stagedRegulars(): { games: LiveGame[] } {
  const [g] = stagedLive('quiet').games;
  return { games: [3, 5, 7].flatMap((p) => ['2026-12-01', '2026-12-02'].map((date) => ({ ...g!, date, seats: [p, 'easy', 'easy', 'easy'] }))) };
}
