// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Running a league: every matchup over the same N deals, in this process or
 * spread over child processes, and the results put back in one order, so a
 * run's numbers depend on its seed and agents and on nothing else (not on
 * how many processes played it).
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { playPair } from './play';
import { LEAGUES } from './roster';
import type { Matchup, PairResult } from './types';

export interface Run {
  game: string;
  matchups: Matchup[];
  pairs: number;
  seed: number;
  log: boolean;
  /** With `log`: keep each decision's evaluation in one deal in this many (play.ts, evaluated); 0 for none. */
  evalsEvery?: number;
}

/** Every unit of work in a run: each matchup's every pair, in order. */
export function units(run: Run): [number, number][] {
  const out: [number, number][] = [];
  for (let m = 0; m < run.matchups.length; m++) for (let i = 0; i < run.pairs; i++) out.push([m, i]);
  return out;
}

const byUnit = (x: PairResult, y: PairResult) => x.m - y.m || x.i - y.i;

/** Told of each pair as it finishes; returning true stops the run (a sequential test has its answer). */
export type OnPair = (r: PairResult) => boolean | void;

/** The run here, one pair after another. */
export function runHere(run: Run, todo = units(run), onPair?: OnPair): PairResult[] {
  const league = LEAGUES[run.game];
  if (!league) throw new Error(`no league for ${run.game}`);
  const out: PairResult[] = [];
  for (const [m, i] of todo) {
    const r = playPair(league, run.matchups, m, i, run.seed, run.log, run.evalsEvery ?? 0);
    out.push(r);
    if (onPair?.(r)) break;
  }
  return out.sort(byUnit);
}

/**
 * The run over `jobs` child processes (each a copy of this one, TypeScript
 * loader and all), dealt the units in turn. Each child prints one JSON line
 * per pair as it finishes, which also lets the caller show progress, and
 * stop the run: every child is ended, and the pairs finished so far kept.
 * `all` is a share of the run's units, when it is one shard of a run played
 * on several machines.
 */
export async function runSpread(run: Run, jobs: number, onPair?: OnPair, all = units(run)): Promise<PairResult[]> {
  if (jobs <= 1) return runHere(run, all, onPair);
  let stopped = false;
  const children: ReturnType<typeof spawn>[] = [];
  const child = fileURLToPath(new URL('./child.ts', import.meta.url));
  const shares = Array.from({ length: jobs }, (_, j) => all.filter((_, k) => k % jobs === j)).filter((s) => s.length > 0);
  const parts = await Promise.all(
    shares.map(
      (todo) =>
        new Promise<PairResult[]>((resolve, reject) => {
          const p = spawn(process.execPath, [...process.execArgv, child], { stdio: ['pipe', 'pipe', 'inherit'] });
          children.push(p);
          const got: PairResult[] = [];
          let buf = '';
          p.stdout.on('data', (d: Buffer) => {
            buf += d.toString();
            let nl: number;
            while ((nl = buf.indexOf('\n')) >= 0) {
              const line = buf.slice(0, nl);
              buf = buf.slice(nl + 1);
              if (!line.trim() || stopped) continue;
              const r = JSON.parse(line) as PairResult;
              got.push(r);
              if (onPair?.(r)) {
                stopped = true;
                for (const c of children) c.kill();
              }
            }
          });
          p.on('error', reject);
          p.on('close', (code) => (stopped || (code === 0 && got.length === todo.length) ? resolve(got) : reject(new Error(`a league child exited ${code} with ${got.length}/${todo.length} pairs`))));
          p.stdin.end(JSON.stringify({ run, todo }));
        }),
    ),
  );
  return parts.flat().sort(byUnit);
}
