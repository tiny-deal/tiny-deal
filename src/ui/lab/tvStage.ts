// SPDX-License-Identifier: AGPL-3.0-or-later
/** Made-up feeds for looking at the TV page (`/tv?stage=busy`, `quiet`, `empty`) and its queue (`/tv?extra=2`):
 * nobody's games, played by each game's reference match. */
import type { GameKey } from '../../rooms/protocol';
import { GAME_UI } from '../gameRegistry';
import { STAGE } from '../stage';
import type { LiveFeed, LiveGame, LiveReplay } from './liveFeed';
import { handStarts } from './tvQueue';

export function stagedTv(scene: string): LiveFeed {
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
  const feed = { at: new Date(at).toISOString(), names: { 3: '#1 User' }, tables: [] };
  if (scene === 'empty') return { ...feed, games: [] };
  if (scene === 'quiet') return { ...feed, games: recent };
  // Three going on at once: one on the table, two waiting.
  const now = { now: true, done: false, winner: null };
  return {
    ...feed,
    games: [
      game(1, 'oh-sht', { ...now, seats: [0, 'easy', 'medium', 'hard'] }),
      ...recent.map((g) => (g.game === 'hearts' ? { ...g, ...now, first: when(20), last: when(3) } : g.game === 'euchre' ? { ...g, ...now, first: when(20), last: when(2) } : g)),
    ],
    tables: [{ game: 'spades', phase: 'seating', people: 2, seats: 4 }],
  };
}

/** Whether a game is made up, by its key: a staged page's all are, and those `extras` adds to a real one. */
export const made = (key: string): boolean => STAGE !== null || key.startsWith('extra-');
export function stagedReplay(key: string): LiveReplay {
  const game = key.replace(/^extra-\d+-/, '') as GameKey;
  const { seed, dealer, actions } = GAME_UI[game].backdrop!;
  const whole = { game, seed, dealer, actions: [...actions] };
  // An extra is one hand, so a test isn't long.
  return key === game ? whole : { ...whole, actions: whole.actions.slice(0, handStarts(whole)[1]) };
}
/** One-hand games nobody played, just come in (`/tv?extra=2`). */
export function extras(n: number): LiveGame[] {
  const at = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
  return (['euchre', 'spades', 'hearts'] as const).slice(0, n).map((game) => {
    const key = `extra-${Date.now()}-${game}`;
    return { date: at.slice(0, 10), game, site: 'live', seats: ['medium', 'medium', 'medium', 'medium'], score: [0, 0], winner: null, hands: 1, done: false, assisted: false, rules: [], key, first: at, last: at, now: false, moves: stagedReplay(key).actions.length, ready: true };
  });
}

/** Players 3, 5 and 7 have been before, so they have their colours. */
export function stagedRegulars(): { games: LiveGame[] } {
  const [g] = stagedTv('quiet').games;
  return { games: [3, 5, 7].flatMap((p) => ['2026-12-01', '2026-12-02'].map((date) => ({ ...g!, date, seats: [p, 'easy', 'easy', 'easy'] }))) };
}
