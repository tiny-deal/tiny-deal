// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The lab's live sources (docs/lab-dashboard.md): the compute stack's status
 * function, for the Factory (each run's shards and heartbeats) and the Vault
 * (its runs, a run's games, one game). And the Factory's model of a run on
 * the floor, pure: where each shard is, how long shards take, what is left.
 */
import type { GameLog } from '../../league/types';
import type { Run as DigestRun } from './digest';

export type ShardStatus = 'SUBMITTED' | 'PENDING' | 'RUNNABLE' | 'STARTING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED';

export interface Heartbeat {
  pairs: number;
  done: number;
  games: number;
  gamesDone: number;
  seconds: number;
  at: string;
  latest: { seed: number; matchup?: number; pair?: number; gameNo?: number; agents: string[]; points: number[]; margin: number[]; actions: [number, string][] } | null;
}

export interface LiveRun {
  id: string;
  meta: { script: string; args: string; shards: number; merge?: string | null; commit: string; at: string } | null;
  jobs: { name: string; status: string; summary: Record<string, number> | null; size: number | null; createdAt?: number; startedAt?: number; stoppedAt?: number }[];
  shards?: { j: number; status: ShardStatus; startedAt: number | null; stoppedAt: number | null }[];
  progress?: Record<string, Heartbeat>;
}

export interface Status {
  at: string;
  runs: LiveRun[];
}

/** A game as the Vault keeps it: a league game log, with its id, run and shard. */
export type VaultGame = GameLog & { run: string; shard: number };
export interface VaultRunSummary {
  run: string;
  script: string | null;
  args: string | null;
  commit: string | null;
  at: string | null;
  shards: number;
  shardsKept: number;
  games: number;
  evals: number;
  agents: string[];
  bytes: number;
  merged: string;
}
export interface VaultIndex {
  run: string;
  columns: string[];
  rows: (string | number | null)[][];
  partial?: boolean;
}

async function get<T>(base: string, path: string): Promise<T | null> {
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}${path}`, { cache: 'no-store' });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}
export const fetchStatus = (base: string) => get<Status>(base, '/');
export const fetchVaultRuns = (base: string) => get<{ runs: VaultRunSummary[] }>(base, '/vault/runs');
export const fetchVaultIndex = (base: string, run: string) => get<VaultIndex>(base, `/vault/index?run=${encodeURIComponent(run)}`);
export const fetchGame = (base: string, id: string) => get<VaultGame>(base, `/vault/game?id=${encodeURIComponent(id)}`);
export const fetchSample = (base: string, run: string, evals = false) => get<VaultGame>(base, `/vault/sample?run=${encodeURIComponent(run)}${evals ? '&evals=1' : ''}`);

// ------------------------------------------------------------------ the floor

const HOPPER: readonly ShardStatus[] = ['SUBMITTED', 'PENDING', 'RUNNABLE'];
const LINE: readonly ShardStatus[] = ['STARTING', 'RUNNING'];
/** How long a run stays on the floor once it is done, before the archive (the owner's "maybe a day"). */
export const FLOOR_MS = 24 * 3600e3;

export interface FloorShard {
  j: number;
  zone: 'hopper' | 'line' | 'done' | 'failed';
  /** Seconds it has run (the line) or took (done). */
  seconds: number | null;
  /** Its share of its games played, from its heartbeat (the line), 1 when done. */
  fraction: number;
  /** Seconds left, estimated (the line). */
  left: number | null;
  stoppedAt: number | null;
  heartbeat?: Heartbeat;
}

export interface Floor {
  id: string;
  state: 'queued' | 'running' | 'merging' | 'done' | 'failed';
  shards: FloorShard[];
  counts: { hopper: number; line: number; done: number; failed: number };
  /** A shard's typical time: the median of those done, else the heartbeats' pace, else a past run's. */
  shardSeconds: number | null;
  /** vCPU-hours so far (done and running), and estimated in all. */
  hoursSoFar: number;
  hoursTotal: number | null;
  gamesTotal: number | null;
  gamesDone: number;
  /** Estimated seconds until the last shard is done, at the line's current width. */
  eta: number | null;
  /** When it ended (the merge's or the last shard's stop), if it has. */
  endedAt: number | null;
  startedAt: number | null;
  /** Shards done per minute, over the last ten minutes. */
  rate: number;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)]!;
};

/** Where a run on the floor stands, shard by shard. `past` is the digest's view of it, for estimates before any shard is done. */
export function floorOf(run: LiveRun, now: number, past?: DigestRun | null): Floor | null {
  if (!run.shards || !run.meta) return null;
  const done = run.shards.filter((s) => s.status === 'SUCCEEDED' && s.startedAt && s.stoppedAt);
  const took = median(done.map((s) => (s.stoppedAt! - s.startedAt!) / 1000));
  const beats = Object.values(run.progress ?? {});
  // Before any shard is done: the heartbeats' pace (seconds a pair, times pairs a shard), else a past run like it.
  const paced = median(beats.filter((b) => b.done > 0).map((b) => (b.seconds / b.done) * b.pairs));
  const pastShard = past?.vcpuHours && past.shards ? (past.vcpuHours * 3600) / past.shards : past?.projectedHours && past.shards ? (past.projectedHours * 3600) / past.shards : null;
  const shardSeconds = took ?? paced ?? pastShard;
  const shards: FloorShard[] = run.shards.map((s) => {
    const heartbeat = run.progress?.[String(s.j)];
    if (HOPPER.includes(s.status)) return { j: s.j, zone: 'hopper', seconds: null, fraction: 0, left: null, stoppedAt: null };
    if (LINE.includes(s.status)) {
      const seconds = s.startedAt ? (now - s.startedAt) / 1000 : 0;
      const fraction = heartbeat && heartbeat.pairs ? Math.min(1, heartbeat.done / heartbeat.pairs) : shardSeconds ? Math.min(0.99, seconds / shardSeconds) : 0;
      const left = heartbeat && heartbeat.done > 0 ? (seconds * (1 - fraction)) / fraction : shardSeconds ? Math.max(0, shardSeconds - seconds) : null;
      return { j: s.j, zone: 'line', seconds, fraction, left, stoppedAt: null, heartbeat };
    }
    const seconds = s.startedAt && s.stoppedAt ? (s.stoppedAt - s.startedAt) / 1000 : null;
    return { j: s.j, zone: s.status === 'FAILED' ? 'failed' : 'done', seconds, fraction: s.status === 'FAILED' ? 0 : 1, left: 0, stoppedAt: s.stoppedAt };
  });
  const counts = { hopper: 0, line: 0, done: 0, failed: 0 };
  for (const s of shards) counts[s.zone]++;
  const line = shards.filter((s) => s.zone === 'line');
  const hoursSoFar = shards.reduce((t, s) => t + (s.seconds ?? 0), 0) / 3600;
  const hoursTotal = shardSeconds === null ? null : hoursSoFar + (line.reduce((t, s) => t + (s.left ?? 0), 0) + counts.hopper * shardSeconds) / 3600;
  const perShard = beats.find((b) => b.games)?.games ?? (past?.games && past.shards ? past.games / past.shards : null);
  const gamesTotal = perShard === null ? null : perShard * run.shards.length;
  const gamesDone = shards.reduce((t, s) => t + (s.zone === 'done' ? (perShard ?? 0) : s.zone === 'line' ? (s.heartbeat?.gamesDone ?? 0) : 0), 0);
  // At the line's current width (or the most that ran at once), what is left takes this long.
  const width = Math.max(1, line.length);
  const eta = shardSeconds === null ? null : Math.max(...line.map((s) => s.left ?? 0), 0) + (counts.hopper * shardSeconds) / width;
  const main = run.jobs.find((j) => !j.name.endsWith('-merge'));
  const merge = run.jobs.find((j) => j.name.endsWith('-merge'));
  const state: Floor['state'] =
    merge?.status === 'SUCCEEDED' || (!run.meta.merge && counts.hopper + counts.line === 0 && counts.done > 0) ? 'done'
    : merge?.status === 'FAILED' || main?.status === 'FAILED' ? 'failed'
    : counts.hopper + counts.line === 0 ? 'merging'
    : counts.line === 0 && counts.done === 0 ? 'queued'
    : 'running';
  const endedAt = merge?.stoppedAt ?? (state === 'done' ? (main?.stoppedAt ?? null) : null);
  const recent = shards.filter((s) => s.stoppedAt && now - s.stoppedAt < 600e3).length;
  return { id: run.id, state, shards, counts, shardSeconds, hoursSoFar, hoursTotal, gamesTotal, gamesDone, eta, endedAt, startedAt: main?.createdAt ?? null, rate: recent / 10 };
}

/** The runs on the floor (running, or done within a day), newest first; every other run is the archive's. */
export function floorRuns(status: Status | null, now: number, past: readonly DigestRun[]): Floor[] {
  return (status?.runs ?? [])
    .map((r) => floorOf(r, now, past.find((p) => p.id === r.id)))
    .filter((f): f is Floor => !!f && (f.endedAt === null || now - f.endedAt < FLOOR_MS));
}

export const minutes = (s: number | null) => (s === null ? '—' : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);

/** Milliseconds between games off the line (the owner, 2026-10-11): 3 s with 64 shards running, slower in proportion with fewer, at most two minutes; none with the line empty. */
export const lineStep = (running: number) => (running <= 0 ? null : Math.min(120_000, Math.max(3_000, (3_000 * 64) / running)));
