// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Vault's records (docs/lab-dashboard.md, the Vault): how a shard's game logs become the games the Vault
 * keeps, the index rows the lab searches, and the shard's manifest. Pure; scripts/compute/vault.mts writes
 * them, inside a compute job.
 *
 * A game's id is <run>/s<shard>/g<n>, shard and game zero-padded, the games in the order of their matchup,
 * pair and seat order, so an id names the same game however often its shard is played again.
 */
import type { GameLog } from './types';

export const COLUMNS = ['id', 'a', 'b', 'winner', 'margin', 'moves', 'evals', 'ms', 'seed', 'matchup', 'pair', 'gameNo'] as const;

export type VaultGame = GameLog & { run: string; shard: number };

export function shardRecords(lines: readonly string[], run: string, j: number, extra: Record<string, unknown> = {}) {
  const shard = String(j).padStart(3, '0');
  const games: VaultGame[] = lines
    .map((l) => JSON.parse(l) as GameLog)
    .sort((x, y) => (x.matchup ?? 0) - (y.matchup ?? 0) || (x.pair ?? 0) - (y.pair ?? 0) || (x.gameNo ?? 0) - (y.gameNo ?? 0))
    .map((g, k) => ({ ...g, id: `${run}/s${shard}/g${String(k).padStart(4, '0')}`, run, shard: j }));
  const rows = games.map((g) => {
    const [a, b] = g.seats.map((s) => s.agent);
    // The winning seat's agent, from any number of seats; none for a shared top.
    const top = Math.max(...g.result.points);
    const tops = g.result.points.flatMap((p, s) => (p === top ? [s] : []));
    const winner = tops.length === 1 ? (g.seats[tops[0]!]?.agent ?? null) : null;
    return [g.id, a, b, winner, Math.abs(g.result.margin[0] ?? 0), g.actions.length, g.evals ? 1 : 0, g.ms ?? null, g.seed, g.matchup ?? null, g.pair ?? null, g.gameNo ?? null];
  });
  const manifest = {
    run,
    shard: j,
    games: games.length,
    evals: games.filter((g) => g.evals).length,
    agents: [...new Set(games.flatMap((g) => g.seats.map((s) => s.agent)))].sort(),
    ms: games.reduce((t, g) => t + (g.ms ?? 0), 0),
    at: new Date().toISOString(),
    ...extra,
  };
  return { games, index: { run, shard: j, columns: COLUMNS, rows }, manifest };
}
