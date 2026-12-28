// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The lab dashboard's data (docs/lab-dashboard.md): the digest, built by
 * scripts/lab/digest.mts and published on its own channel as
 * /lab/digest.json, and the compute stack's live status URL
 * (infra/compute.yaml, StatusFunction), which the digest names once the
 * stack has one. Pure, but for the two fetches.
 */

export interface Rating {
  id: string;
  rating: number;
  range: [number, number];
  /** The games behind it, in that run. */
  games?: number;
}

export interface RunJobs {
  succeeded: number;
  failed: number;
  running: number;
  pending: number;
}

export type RunState = 'done' | 'failed' | 'running' | 'queued' | 'unmerged' | 'unknown';

/** The game a league run played: its `--game` argument, German Whist when it has none (src/league/roster.ts). */
export const DEFAULT_GAME = 'german-whist';
export const gameOfArgs = (args: string): string => /(?:^| )--game[ =](\S+)/.exec(args)?.[1] ?? DEFAULT_GAME;
const GAME_LABELS: Record<string, string> = { 'german-whist': 'German Whist', euchre: 'Euchre', hearts: 'Hearts', 'hearts-standard': 'Hearts (standard rules)' };
/** A game's name for people; a game this list lacks shows as its key. */
export const gameLabel = (game: string): string => GAME_LABELS[game] ?? game;
/** The game a run played, from the digest's word for it, else (an older digest) from its arguments. */
export const runGame = (run: { game?: string; args: string }): string => run.game ?? gameOfArgs(run.args);

export interface Run {
  id: string;
  at: string;
  script: string;
  command: string;
  args: string;
  /** The game it played (`--game`; German Whist by default). */
  game: string;
  shards: number;
  commit: string;
  state: RunState;
  jobs: RunJobs | null;
  purpose: string | null;
  entry: number | null;
  participants: string[];
  games: number | null;
  vcpuHours: number | null;
  minutes: number | null;
  ratings: Rating[] | null;
  /** Its ratings on the scale by the run's own anchor (scripts/lab/digest.mts). */
  anchored?: boolean;
  final: boolean;
  /** Set on the page, not in the digest: the run is shown as the live status has it. */
  live?: boolean;
  /** Set on the page: vCPU-hours projected from the last finished run like it, for a run not yet done. */
  projectedHours?: number | null;
}

export interface Engine {
  id: string;
  /** Its game: an id like `hard@1` exists in more than one, and is a different player in each. */
  game: string;
  /** Its name in the owner's scheme, Search-Eval-Version (src/league/taxonomy.ts): what the lab shows. */
  name: string;
  /** Among the engines the League table shows by default: candidates, the panel, the next run's roster. */
  current: boolean;
  /** What it is (src/league/taxonomy.ts): an engine, one Search(Eval); or an alloy, switching along the way. */
  kind: 'engine' | 'alloy';
  search: string;
  evaluation: string;
  notation: string;
  switchAt: string | null;
  scoring: 'Solve' | 'Rules';
  variant: string | null;
  /** An oracle's sight. */
  sees: string | null;
  /** How many runs the digest has rated it in. */
  runs: number;
  family: string;
  about: string;
  frozen: boolean;
  privileged: boolean;
  ledger: number | null;
  latest: (Rating & { run: string; field: number }) | null;
  status: string;
  note: string | null;
}

/**
 * People as rows of the league table: a population's performance rating, the maximum-likelihood rating
 * against each opponent's own, from German Whist games scored at the end of building. Populations only.
 */
export interface People {
  id: string;
  label: string;
  population: string;
  games: number;
  won: number;
  opponents: string[];
  rating: number | null;
  range: [number, number] | null;
  /** Some games, but fewer than the floor: nothing more is published. */
  held: boolean;
}

export interface Tally {
  key: string;
  lab: boolean;
  opponent: string;
  label: string;
  games: number;
  won: number;
  range: [number, number];
  performance: number | null;
  performanceRange: [number, number] | null;
  opponentRating: number | null;
  finished: number;
  wonAtEnd: number;
}

export interface Pooled {
  label: string;
  games: number;
  won: number;
  range: [number, number];
  performance: number | null;
  /** Some games, but fewer than the floor: no count or result is published. */
  held: boolean;
}

export interface SpendDay {
  day: string;
  /** The day's runs, at the rate. */
  estimated: number;
  /** The project's own tagged bill, once its cost allocation tags are active. */
  billed: number | null;
}

export interface Digest {
  at: string;
  commit: string;
  statusUrl: string | null;
  zero: string;
  runs: Run[];
  /** The project's own costs, never the account's (docs/lab-dashboard.md, what is public). */
  spend: {
    rate: number;
    rateFrom: string;
    tagged: boolean;
    month: { estimated: number; billed: number | null };
    days: SpendDay[];
  };
  engines: Engine[];
  panel: Record<string, number>;
  humans: {
    rule: string;
    /** The fewest games a published cell holds (src/ui/lab/privacy.ts). */
    floor: number;
    records: { total: number; byGame: Record<string, number>; from: string | null; to: string | null };
    whist: { rows: Tally[]; leftOut: number; released: Pooled; lab: Pooled; labKeys: string[] };
    otherGames: { game: string; table: string; games: number; won: number; chance: number }[];
  };
  people?: People[];
  threads: { title: string; status: string; entry?: number; note: string }[];
  notebook: { date: string; entry: number; title: string }[];
}

/** What the status function answers (infra/compute.yaml): the latest runs as Batch has them. */
export interface LiveStatus {
  at: string;
  runs: {
    id: string;
    meta: { script: string; args: string; shards: number; merge?: string; commit: string; at: string } | null;
    jobs: { name: string; status: string; summary: Record<string, number> | null; size: number | null; createdAt?: number; startedAt?: number; stoppedAt?: number }[];
  }[];
}

export async function fetchDigest(): Promise<Digest | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}lab/digest.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const d = (await res.json()) as Digest;
    return Array.isArray(d.runs) ? d : null;
  } catch {
    return null;
  }
}

export async function fetchLive(url: string): Promise<LiveStatus | null> {
  try {
    const res = await fetch(url, { cache: 'no-store' });
    return res.ok ? ((await res.json()) as LiveStatus) : null;
  } catch {
    return null;
  }
}

/** A run's state from its jobs: the shards' array job and, when it has one, the merge after it. */
export function stateOf(jobs: LiveStatus['runs'][number]['jobs'], hasMerge: boolean): { state: RunState; jobs: RunJobs | null; minutes: number | null } {
  const main = jobs.find((j) => !j.name.endsWith('-merge'));
  const merge = jobs.find((j) => j.name.endsWith('-merge'));
  const s = main?.summary ?? null;
  const counts = s ? { succeeded: s.SUCCEEDED ?? 0, failed: s.FAILED ?? 0, running: (s.RUNNING ?? 0) + (s.STARTING ?? 0), pending: (s.SUBMITTED ?? 0) + (s.PENDING ?? 0) + (s.RUNNABLE ?? 0) } : null;
  const live = [main?.status, merge?.status].filter((x): x is string => !!x);
  const state: RunState =
    merge?.status === 'SUCCEEDED' ? 'done'
    : merge?.status === 'FAILED' ? 'failed'
    : live.some((x) => x === 'RUNNING' || x === 'STARTING') ? 'running'
    : live.some((x) => x === 'SUBMITTED' || x === 'PENDING' || x === 'RUNNABLE') ? (counts && counts.succeeded + counts.running > 0 ? 'running' : 'queued')
    : main?.status === 'FAILED' ? 'failed'
    : main?.status === 'SUCCEEDED' ? (hasMerge ? 'running' : 'unmerged')
    : 'unknown';
  const end = merge?.stoppedAt ?? main?.stoppedAt ?? (state === 'running' || state === 'queued' ? Date.now() : undefined);
  const minutes = main?.createdAt != null && end != null ? Math.round((end - main.createdAt) / 60000) : null;
  return { state, jobs: counts, minutes };
}

/**
 * The digest's runs with the live status laid over them: a run Batch still
 * knows is shown as Batch has it now; a run newer than the digest is added
 * from its run.json. Runs Batch has forgotten (after about a week) keep the
 * digest's word. A run the digest has as final is never overridden.
 */
export function withLive(runs: readonly Run[], live: LiveStatus | null): Run[] {
  const out = new Map(runs.map((r) => [r.id, r]));
  for (const l of live?.runs ?? []) {
    const known = out.get(l.id);
    if (known?.final || !l.meta || l.jobs.length === 0) continue;
    const { state, jobs, minutes } = stateOf(l.jobs, !!l.meta.merge);
    const [command = ''] = l.meta.args.split(' ');
    out.set(l.id, {
      ...(known ?? {
        id: l.id, at: l.meta.at, script: l.meta.script, command, args: l.meta.args, game: gameOfArgs(l.meta.args), shards: l.meta.shards, commit: l.meta.commit,
        purpose: null, entry: null, participants: participantsOf(l.meta.script, l.meta.args), games: null, vcpuHours: null, ratings: null, final: false,
      }),
      state, jobs, minutes, live: true,
    });
  }
  return [...out.values()].sort((a, b) => (a.id < b.id ? 1 : -1));
}

/** The agents a league command names (everything that is not a flag or a flag's value). */
export function participantsOf(script: string, args: string): string[] {
  if (script !== 'league') return [];
  const words = args.split(' ').slice(1);
  return words.filter((w, i) => !w.startsWith('--') && !(words[i - 1] ?? '').startsWith('--'));
}

/**
 * vCPU-hours a run not yet done should come to: its shards, times the
 * hours a shard took in the latest finished run of the same command with
 * the same agents, or failing that the same command. A guess, labelled as one.
 */
export function projectHours(run: Run, runs: readonly Run[]): number | null {
  if (run.vcpuHours !== null && run.final) return run.vcpuHours;
  const done = runs.filter((r) => r.id !== run.id && r.final && r.vcpuHours && r.shards && r.command === run.command && runGame(r) === runGame(run) && r.state === 'done');
  const same = done.find((r) => r.participants.join(' ') === run.participants.join(' ')) ?? done[0];
  if (!same) return null;
  const size = (r: Run) => Number(/--(?:pairs|games) (\d+)/.exec(r.args)?.[1] ?? 1) * matchups(r.command, r.participants.length);
  return (same.vcpuHours! / size(same)) * size(run);
}

/** How many pairings a league command plays among n agents. */
function matchups(command: string, n: number): number {
  if (command === 'table') return Math.max(1, (n * (n - 1)) / 2);
  if (command === 'gauntlet' || command === 'challenge') return Math.max(1, n - 1);
  return 1;
}

export const signed = (x: number) => (x > 0 ? `+${x}` : x < 0 ? `−${-x}` : '0');
export const pct = (x: number) => `${Math.round(100 * x)}%`;
export const dollars = (x: number) => (x >= 10 ? `$${x.toFixed(0)}` : `$${x.toFixed(2)}`);

/** An engine's name for a roster id in a game (German Whist unless told), from the digest; the id itself when the digest does not know it. */
export function nameOf(digest: Digest, id: string, game: string = DEFAULT_GAME): string {
  return digest.engines.find((e) => e.id === id && (e.game ?? DEFAULT_GAME) === game)?.name ?? id;
}
