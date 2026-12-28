// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The league (docs/league.md): agents on identical deals, rated.
 *
 *   npm run league -- roster
 *   npm run league -- match hard@1 medium@1 --pairs 2000
 *   npm run league -- table random@1 chart@1 easy@1 medium@1 hard@1 --pairs 400
 *   npm run league -- twins --pairs 2000        (every oracle against its fair twin)
 *   npm run league -- compare base.json next.json…  (runs on the same deals, deal by deal)
 *   npm run league -- match A B --sprt 0,20     (stop as soon as A is shown 20 Elo better, or not)
 *   npm run league -- match A C --sprt 0,20 --base AvC.json   (the same, deal by deal against a saved run)
 *   npm run league -- merge shard-*.json        (a run played in shards: --shard j/n, docs/league.md)
 *   npm run league -- gauntlet OPP A B C…        (each against OPP on the same deals; B, C… deal by deal against A)
 *   npm run league -- challenge A B…               (each against every member of the panel, rated against its ledger)
 *   npm run league -- fingerprint
 *
 * Options: --game german-whist (the default), euchre, hearts or hearts-standard (src/league/roster.ts),
 * --seed n (the deals; the same seed is the same run), --jobs n (child
 * processes; the default is one per core, and it never changes the numbers),
 * --anchor id=rating (table only; default random@1=0), --log file.jsonl (and --evals-every n:
 * each decision's evaluation in one deal in n), --progress file.json (a heartbeat, for the Factory)
 * (every game, in the records' shape), --json file.json (the whole run),
 * --shard j/n (play only every nth pair from the jth: one machine's share).
 */
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { mulberry32 } from '../engine/rng';
import { fingerprints } from '../league/fingerprint';
import { twinOf } from '../league/oracles';
import { LEAGUES } from '../league/roster';
import { runSpread, units, type Run } from '../league/run';
import { engineId } from '../league/taxonomy';
import { eloOf, matchStats, pairedStats, ratings, scoreOf, Sprt, type Meeting, type SprtState } from '../league/stats';
import type { Matchup, PairResult } from '../league/types';

const argv = process.argv.slice(2);
const flags: Record<string, string> = {};
const words: string[] = [];
for (let k = 0; k < argv.length; k++) {
  const a = argv[k]!;
  if (a.startsWith('--')) flags[a.slice(2)] = argv[++k] ?? '';
  else words.push(a);
}
const [command, ...named] = words;
// A merge's game is its shards' (they carry it); anything else names its own, German Whist by default.
const shardGame = (f: string | undefined) => (f ? (JSON.parse(readFileSync(f, 'utf8')) as { game?: string }).game : undefined);
const gameKey = flags.game ?? (command === 'merge' ? shardGame(named[0]) : undefined) ?? 'german-whist';
// An engine by its roster id or its name in the owner's scheme (Search-Eval-Version, src/league/taxonomy.ts).
const ids = gameKey === 'german-whist' ? named.map(engineId) : named;
if (flags.anchor && gameKey === 'german-whist') flags.anchor = flags.anchor.replace(/^([^=]+)/, (n) => engineId(n));
const league = LEAGUES[gameKey];
if (!league) throw new Error(`no league for ${gameKey}; there are: ${Object.keys(LEAGUES).join(', ')}`);

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;
const signed = (x: number, d = 0) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}`;
const commit = () => {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    // On the compute stack (docs/deploy-aws.md) the code arrives without .git; the dispatcher passes the commit.
    return process.env.COMMIT || null;
  }
};

function checkIds(list: string[]) {
  for (const id of list) if (!league!.agents[id]) throw new Error(`no agent ${id} in the ${gameKey} league; the roster: ${Object.keys(league!.agents).join(', ')}`);
}

/** A saved run (--json): what `compare`, `--base` and `merge` read back. */
interface Saved {
  command: string;
  ids: string[];
  game: string;
  matchups: Matchup[];
  pairs: number;
  seed: number;
  commit: string | null;
  results: PairResult[];
  seconds?: number;
  shard?: [number, number];
  /** A shard of a table: the --anchor it was played with, for the merge to rate by (2026-10-13). */
  anchor?: string;
}

const load = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as Saved;

/**
 * A sequential test fed the run's pairs in their own order, whatever order
 * they finish in: it waits for each pair before the next, so where it stops
 * depends on the results alone. `value` turns a pair into what is tested.
 */
function sequential(test: Sprt, value: (r: PairResult) => number | null) {
  const arrived = new Map<number, PairResult>();
  let next = 0;
  let last: SprtState = test.state();
  return {
    onPair(r: PairResult): boolean {
      arrived.set(r.i, r);
      while (last.verdict === 'continue' && arrived.has(next)) {
        const x = value(arrived.get(next)!);
        next++;
        if (x !== null) last = test.push(x);
      }
      return last.verdict !== 'continue';
    },
    /** The pairs the test read, and where it ended. */
    get through() {
      return next;
    },
    get state() {
      return last;
    },
  };
}

/** Play a run, with a progress line on stderr, and save the log if asked. `onPair` may stop it early. */
async function play(matchups: Matchup[], pairs: number, seed: number, onPair?: (r: PairResult) => boolean): Promise<{ run: Run; results: PairResult[]; seconds: number; shard?: [number, number] }> {
  const run: Run = { game: gameKey, matchups, pairs, seed, log: !!flags.log, evalsEvery: Number(flags['evals-every'] ?? 0) };
  // LEAGUE_JOBS: a container sees its host's CPUs, not its share of them (scripts/compute/run.sh sets it to 1).
  const jobs = Number(flags.jobs ?? process.env.LEAGUE_JOBS ?? availableParallelism());
  let todo = units(run);
  let shard: [number, number] | undefined;
  if (flags.shard) {
    const [j, n] = flags.shard.split('/').map(Number);
    if (!(n! >= 1 && j! >= 0 && j! < n!)) throw new Error(`--shard wants j/n with 0 ≤ j < n, not ${flags.shard}`);
    shard = [j!, n!];
    todo = todo.filter((_, k) => k % n! === j);
  }
  const total = todo.length;
  let done = 0;
  const t0 = performance.now();
  // --progress: a heartbeat for the Factory (scripts/compute/run.sh uploads it each minute): pairs done of the
  // shard's, and the latest finished game, small enough to show as it comes off the line.
  let beat = 0;
  const heartbeat = (r?: PairResult) => {
    if (!flags.progress || (r && performance.now() - beat < 5000 && done < total)) return;
    beat = performance.now();
    const g = r?.logs?.[1] ?? r?.logs?.[0];
    const latest = g ? { seed: g.seed, matchup: g.matchup, pair: g.pair, gameNo: g.gameNo, agents: g.seats.map((x) => x.agent), points: g.result.points, margin: g.result.margin, actions: g.actions.map((a) => [a.seat, (a.action as { card?: unknown }).card ?? a.action]) } : null;
    writeFileSync(flags.progress, JSON.stringify({ pairs: total, done, games: total * 2, gamesDone: done * 2, seconds: Math.round((performance.now() - t0) / 1000), at: new Date().toISOString(), latest }));
  };
  heartbeat();
  const results = await runSpread(
    run,
    jobs,
    (r) => {
      done++;
      heartbeat(r);
      if (done % Math.max(1, Math.floor(total / 20)) === 0 || done === total) process.stderr.write(`\r  ${done}/${total} pairs`);
      return onPair?.(r) ?? false;
    },
    todo,
  );
  process.stderr.write('\n');
  if (flags.log) {
    writeFileSync(flags.log, results.flatMap((r) => r.logs ?? []).map((g) => JSON.stringify(g)).join('\n') + '\n');
    console.log(`  ${results.length * 2} games logged → ${flags.log}`);
  }
  return { run, results, seconds: (performance.now() - t0) / 1000, shard };
}

/** Save a run (always, for a shard: `merge` needs it), without its game logs. */
function save(cmd: string, list: string[], extra: Record<string, unknown>, run: Run, results: PairResult[], seconds: number, shard?: [number, number]) {
  if (!flags.json) {
    if (shard) throw new Error('a shard must be saved: add --json shard.json');
    return;
  }
  const { log: _, ...plain } = run;
  writeFileSync(flags.json, JSON.stringify({ command: cmd, ids: list, ...plain, commit: commit(), seconds, shard, ...extra, results: results.map(({ logs: _l, ...r }) => r) }, null, 1));
}

/** What a game's margin is counted in (src/league/*.ts: each game's `result.margin`). */
const MARGIN_UNIT: Record<string, string> = {
  'german-whist': 'scoring tricks a game',
  euchre: 'points a match',
  hearts: 'points a match (the other side’s mean total less this side’s)',
  'hearts-standard': 'points a match (the other side’s mean total less this side’s)',
};

/** What one duplicate unit is called: a pair of games, or for three seats a set of six. */
const unitName = () => (league!.game.seats === 3 ? 'duplicate sets (six seatings)' : 'duplicate pairs');

function describe(m: Matchup, rs: PairResult[]) {
  const s = matchStats(rs);
  const v = s.verdict === 'a' ? `${m.a} is statistically better` : s.verdict === 'b' ? `${m.b} is statistically better` : 'not separated yet';
  console.log(`${m.a} vs ${m.b}: ${s.pairs} duplicate ${league!.game.seats === 3 ? `sets (${s.pairs * 6} games, six seatings each)` : `pairs (${s.pairs * 2} games)`}`);
  console.log(`  score   ${pct(s.score)}  [${pct(s.ci[0])} – ${pct(s.ci[1])}]  → ${v}`);
  console.log(`  Elo     ${signed(s.elo)}  [${signed(s.eloCi[0])} – ${signed(s.eloCi[1])}]`);
  console.log(`  margin  ${signed(s.margin, 2)} ${MARGIN_UNIT[gameKey] ?? 'points a game'}  [${signed(s.marginCi[0], 2)} – ${signed(s.marginCi[1], 2)}]`);
  console.log(`  ${pct(s.split)} of pairs split one game each; a pair here is worth ${s.pairWorth.toFixed(1)} independent games`);
  console.log(s.pairsFor51 === null ? '  no spread between pairs: these two play every deal as mirror images' : `  to tell 51% from 50% at this spread: ~${s.pairsFor51.toLocaleString('en')} pairs`);
  return s;
}

/** The rating that best explains scores against opponents of known rating (Elo): the maximum-likelihood one. */
function performanceRating(opps: { at: number; pairs: readonly (readonly number[])[] }[]): number {
  const slope = (r: number) =>
    opps.reduce((g, o) => {
      const p = 1 / (1 + 10 ** ((o.at - r) / 400));
      const won = o.pairs.reduce((a, pts) => a + pts[0]! + pts[1]!, 0);
      return g + won - 2 * o.pairs.length * p;
    }, 0);
  let lo = -1500;
  let hi = 1500;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (slope(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** What a command plays. */
function matchupsFor(cmd: string, list: string[]): Matchup[] {
  if (cmd === 'match') return [{ a: list[0]!, b: list[1]! }];
  if (cmd === 'gauntlet') return list.slice(1).map((a) => ({ a, b: list[0]! }));
  if (cmd === 'challenge') return list.flatMap((a) => Object.keys(league!.panel ?? {}).filter((b) => b !== a).map((b) => ({ a, b })));
  if (cmd === 'twins') {
    // Every oracle against its fair twin, over the same deals: what each kind of sight is worth to each way of playing.
    // Name fair agents to take all their oracles, or oracles themselves to take just those.
    const oracles = Object.keys(league!.agents).filter((id) => twinOf(id) !== null && (list.length === 0 || list.includes(twinOf(id)!) || list.includes(id)));
    return oracles.map((id) => ({ a: id, b: twinOf(id)! }));
  }
  const out: Matchup[] = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) out.push({ a: list[i]!, b: list[j]! });
  return out;
}

/** What a command reports, from its pairs; returns what its --json adds. */
function report(cmd: string, list: string[], run: Run, results: PairResult[], seconds: number): Record<string, unknown> {
  const { matchups } = run;
  if (cmd === 'match') {
    const s = describe(matchups[0]!, results);
    console.log(`  ${seconds.toFixed(1)} s, seed ${run.seed}`);
    return { stats: s };
  }
  if (cmd === 'gauntlet') {
    // Several agents, each against one opponent on the same deals; each after the first compared with the first, deal by deal.
    console.log(`${gameKey}: against ${matchups[0]!.b}, ${run.pairs} ${unitName()} each, seed ${run.seed}, ${seconds.toFixed(1)} s\n`);
    const stats = matchups.map((m, k) => ({ ...m, ...matchStats(results.filter((r) => r.m === k)) }));
    for (const s of stats) console.log(`  ${s.a.padEnd(28)} ${pct(s.score).padStart(6)}  [${pct(s.ci[0])} – ${pct(s.ci[1])}]  Elo ${signed(s.elo).padStart(4)}  margin ${signed(s.margin, 2)}`);
    console.log(`\nAgainst ${matchups[0]!.a}, deal by deal (points of score, 95% interval):`);
    for (let k = 1; k < matchups.length; k++) {
      const p = pairedStats(results.filter((r) => r.m === 0), results.filter((r) => r.m === k));
      const mark = p.verdict === 'better' ? 'better' : p.verdict === 'worse' ? 'WORSE' : 'not separated';
      console.log(`  ${matchups[k]!.a.padEnd(28)} ${signed(100 * p.diff, 1).padStart(5)}  [${signed(100 * p.ci[0], 1)}, ${signed(100 * p.ci[1], 1)}]  margin ${signed(p.margin, 2)}  ${p.changed}/${p.deals} deals changed  ${mark}`);
    }
    return { stats };
  }
  if (cmd === 'challenge') {
    // Each challenger against the panel: its rating is the one that best explains its scores against the panel's
    // ledger ratings, held fixed; the range resamples its pairs.
    const panel = league!.panel!;
    console.log(`${gameKey}: against the panel (${Object.entries(panel).map(([id, r]) => `${id} ${signed(r)}`).join(', ')}), ${run.pairs} ${unitName()} each, seed ${run.seed}, ${seconds.toFixed(1)} s\n`);
    const out: Record<string, unknown>[] = [];
    for (const a of list) {
      const mine = matchups.map((m, k) => ({ m, k })).filter(({ m }) => m.a === a);
      const opps = mine.map(({ m, k }) => ({ at: panel[m.b]!, pairs: results.filter((r) => r.m === k).map((r) => r.points) }));
      const rating = performanceRating(opps);
      const rng = mulberry32(run.seed);
      const boot = Array.from({ length: 300 }, () =>
        performanceRating(opps.map((o) => ({ at: o.at, pairs: o.pairs.map(() => o.pairs[Math.floor(rng() * o.pairs.length)]!) }))),
      ).sort((x, y) => x - y);
      const range = [boot[7]!, boot[292]!];
      console.log(`  ${a.padEnd(26)} ${signed(Math.round(rating)).padStart(5)}  [${signed(Math.round(range[0]!))} – ${signed(Math.round(range[1]!))}]`);
      for (const { m, k } of mine) {
        const st = matchStats(results.filter((r) => r.m === k));
        console.log(`  ${''.padEnd(26)}   against ${m.b.padEnd(22)} ${pct(st.score).padStart(6)}  [${pct(st.ci[0])} – ${pct(st.ci[1])}]`);
      }
      out.push({ id: a, rating, range });
    }
    return { panel, challengers: out };
  }
  if (cmd === 'twins') {
    console.log(`${gameKey}: every oracle against its fair twin, ${run.pairs} ${unitName()} each, seed ${run.seed}, ${seconds.toFixed(1)} s\n`);
    const stats = matchups.map((m, k) => ({ ...m, ...matchStats(results.filter((r) => r.m === k)) }));
    for (const s of stats) {
      const mark = s.verdict === 'a' ? 'worth something' : s.verdict === 'b' ? 'HURTS (?)' : 'not separated';
      console.log(`  ${s.a.padEnd(26)} ${pct(s.score).padStart(6)}  [${pct(s.ci[0])} – ${pct(s.ci[1])}]  Elo ${signed(s.elo).padStart(4)}  margin ${signed(s.margin, 2)}  ${mark}`);
    }
    // An oracle with tweaks (`…/sees-all+end2`) against the same oracle without them, on the same deals.
    const of = (id: string) => results.filter((r) => r.m === matchups.findIndex((m) => m.a === id));
    const plain = (id: string) => id.replace(/(\/sees-[a-z]+)\+.*$/, '$1');
    const tweaked = matchups.filter((m) => plain(m.a) !== m.a && matchups.some((n) => n.a === plain(m.a)));
    if (tweaked.length) console.log('\nAgainst the same oracle without its tweaks, deal by deal (points of score, 95% interval):');
    for (const m of tweaked) {
      const p = pairedStats(of(plain(m.a)), of(m.a));
      const mark = p.verdict === 'better' ? 'better' : p.verdict === 'worse' ? 'WORSE' : 'not separated';
      console.log(`  ${m.a.padEnd(34)} ${signed(100 * p.diff, 1).padStart(5)}  [${signed(100 * p.ci[0], 1)}, ${signed(100 * p.ci[1], 1)}]  margin ${signed(p.margin, 2)}  ${p.changed}/${p.deals} deals changed  ${mark}`);
    }
    return { stats };
  }
  const per = matchups.map((m, k) => ({ m, rs: results.filter((r) => r.m === k) }));
  const stats = per.map(({ m, rs }) => ({ ...m, ...matchStats(rs) }));
  const [anchorId, anchorAt] = (flags.anchor ?? (list.includes('random@1') ? 'random@1=0' : `${list[0]}=0`)).split('=');
  if (!list.includes(anchorId!)) throw new Error(`the anchor ${anchorId} is not in this table`);
  const meetings: Meeting[] = per.map(({ m, rs }) => ({ a: list.indexOf(m.a), b: list.indexOf(m.b), pairs: rs.map((r) => r.points) }));
  const rated = ratings(list.length, meetings, list.indexOf(anchorId!), Number(anchorAt ?? 0), 300, run.seed);
  console.log(`${gameKey}: ${list.length} agents, ${matchups.length} matchups × ${run.pairs} ${unitName()}, seed ${run.seed}, ${seconds.toFixed(1)} s`);
  console.log(`\nRatings (Elo scale, ${anchorId} = ${anchorAt}; 95% ranges):`);
  const order = list.map((id, k) => ({ id, ...rated[k]! })).sort((x, y) => y.rating - x.rating);
  for (const r of order) console.log(`  ${r.id.padEnd(12)} ${r.rating.toFixed(0).padStart(6)}   [${r.range[0].toFixed(0)} – ${r.range[1].toFixed(0)}]`);
  console.log("\nMatchups (first named agent's score, 95% interval):");
  for (const s of stats) {
    const mark = s.verdict === 'a' ? '>' : s.verdict === 'b' ? '<' : '≈';
    console.log(`  ${s.a.padEnd(12)} ${mark} ${s.b.padEnd(12)} ${pct(s.score).padStart(6)}  [${pct(s.ci[0])} – ${pct(s.ci[1])}]  margin ${signed(s.margin, 2)}`);
  }
  return { anchor: { id: anchorId, at: Number(anchorAt ?? 0) }, ratings: order, stats };
}

/** A sequential test for `match` (--sprt e0,e1), head to head or (--base) deal by deal against a saved run. */
function sprtFor(m: Matchup, base: Saved | null) {
  const [e0, e1] = flags.sprt!.split(',').map(Number);
  if (!(e1! > e0!)) throw new Error(`--sprt wants elo0,elo1 with elo0 < elo1, not ${flags.sprt}`);
  if (!base) {
    const sum = (r: PairResult) => (r.points[0]! + r.points[1]!) / 2;
    return { e0: e0!, e1: e1!, seq: sequential(new Sprt(scoreOf(e0!), scoreOf(e1!)), sum) };
  }
  // Against the saved run: the hypotheses are Elo gains over its score against the same opponent, on the same deals.
  const s0 = matchStats(base.results).score;
  const byDeal = new Map(base.results.map((r) => [r.seed, r]));
  const gain = (e: number) => scoreOf(eloOf(s0) + e) - s0;
  const diff = (r: PairResult) => {
    const b = byDeal.get(r.seed);
    return b ? (r.points[0]! + r.points[1]! - b.points[0]! - b.points[1]!) / 2 : null;
  };
  return { e0: e0!, e1: e1!, seq: sequential(new Sprt(gain(e0!), gain(e1!)), diff) };
}

async function main() {
  if (command === 'roster') {
    for (const a of Object.values(league!.agents)) console.log(`${a.id.padEnd(26)} ${a.frozen ? 'frozen' : 'live  '} ${a.privileged ? 'oracle' : 'fair  '}  ${a.about}`);
  } else if (command === 'fingerprint') {
    console.log(JSON.stringify({ [gameKey]: fingerprints(league!) }, null, 2));
  } else if (command === 'compare' && ids.length >= 2) {
    // Runs saved with --json, against the same opponent on the same deals: each against the first, deal by deal.
    const [base, ...rest] = ids.map(load);
    const name = (r: Saved) => `${r.matchups[0]!.a} vs ${r.matchups[0]!.b}`;
    console.log(`against ${name(base!)}, deal by deal (points of score, 95% interval):`);
    for (const r of rest) {
      const p = pairedStats(base!.results, r.results);
      const mark = p.verdict === 'better' ? 'better' : p.verdict === 'worse' ? 'WORSE' : 'not separated';
      console.log(`  ${name(r).padEnd(30)} ${signed(100 * p.diff, 1).padStart(5)}  [${signed(100 * p.ci[0], 1)}, ${signed(100 * p.ci[1], 1)}]  margin ${signed(p.margin, 2)}  ${p.changed}/${p.deals} deals changed  ${mark}`);
    }
  } else if (command === 'merge' && ids.length >= 1) {
    // The shards of one run (--shard j/n --json …), played anywhere, put back together and reported as if played here.
    const shards = ids.map(load);
    const first = shards[0]!;
    const same = (s: Saved) => s.command === first.command && s.game === first.game && s.seed === first.seed && s.pairs === first.pairs && JSON.stringify(s.matchups) === JSON.stringify(first.matchups);
    for (const [k, s] of shards.entries()) if (!s.shard || !same(s)) throw new Error(`${ids[k]} is not a shard of the same run as ${ids[0]}`);
    const n = first.shard![1];
    const got = new Set(shards.map((s) => s.shard![0]));
    const missing = Array.from({ length: n }, (_, j) => j).filter((j) => !got.has(j));
    if (missing.length || shards.length !== n) throw new Error(`a run in ${n} shards needs each once; missing ${missing.join(', ') || 'none'}, ${shards.length} given`);
    const results = shards.flatMap((s) => s.results).sort((x, y) => x.m - y.m || x.i - y.i);
    const run: Run = { game: first.game, matchups: first.matchups, pairs: first.pairs, seed: first.seed, log: false };
    const seconds = Math.max(...shards.map((s) => s.seconds ?? 0));
    console.log(`${n} shards, the slowest ${seconds.toFixed(0)} s, commit ${first.commit ?? '?'}`);
    // The table's anchor travels with its shards: the merge is not given it.
    if (!flags.anchor && first.anchor) flags.anchor = first.anchor;
    const extra = report(first.command, first.ids, run, results, seconds);
    save(first.command, first.ids, extra, run, results, seconds);
  } else if ((command === 'match' && ids.length === 2) || (command === 'table' && ids.length >= 2) || (command === 'gauntlet' && ids.length >= 3) || (command === 'challenge' && ids.length >= 1) || command === 'twins') {
    if (command !== 'twins') checkIds(ids);
    const matchups = matchupsFor(command, ids);
    const base = flags.base ? load(flags.base) : null;
    if (base && (command !== 'match' || base.matchups[0]!.b !== ids[1])) throw new Error(`--base is a saved match against the same opponent (${base.matchups[0]!.b}), for match only`);
    const seed = Number(flags.seed ?? base?.seed ?? 1);
    const pairs = Number(flags.pairs ?? base?.pairs ?? (command === 'table' ? 300 : 1000));
    const test = flags.sprt ? (command === 'match' && !flags.shard ? sprtFor(matchups[0]!, base) : null) : null;
    if (flags.sprt && !test) throw new Error('--sprt is for match, played in one place (not --shard)');
    const played = await play(matchups, pairs, seed, test?.seq.onPair);
    // A sequential test stops at a pair; keep exactly the pairs it read, so the run is the same however many processes played it.
    const results = test ? played.results.filter((r) => r.i < test.seq.through) : played.results;
    if (played.shard) {
      console.log(`shard ${played.shard[0]}/${played.shard[1]}: ${results.length} pairs, ${played.seconds.toFixed(0)} s → ${flags.json}`);
      save(command, ids, flags.anchor ? { anchor: flags.anchor } : {}, played.run, results, played.seconds, played.shard);
      return;
    }
    const extra = report(command, ids, played.run, results, played.seconds);
    if (test) {
      const st = test.seq.state;
      const who = base ? `${ids[0]} gains` : `${ids[0]} is`;
      const what = st.verdict === 'h1' ? `${who} at least ${test.e1} Elo (H1)` : st.verdict === 'h0' ? `${who} no more than ${test.e0} Elo (H0)` : 'no verdict by the last pair';
      console.log(`  SPRT [${test.e0}, ${test.e1}] Elo${base ? `, deal by deal against ${base.matchups[0]!.a}` : ''}: ${what}, after ${st.n} pairs  (LLR ${st.llr.toFixed(2)}, bounds ${st.bounds[0].toFixed(2)} / ${st.bounds[1].toFixed(2)})`);
      extra.sprt = { elo: [test.e0, test.e1], base: base ? base.matchups[0]!.a : null, ...st };
    }
    if (base) {
      const p = pairedStats(base.results, results);
      console.log(`  against ${base.matchups[0]!.a} on the same deals: ${signed(100 * p.diff, 1)} points [${signed(100 * p.ci[0], 1)}, ${signed(100 * p.ci[1], 1)}], ${p.changed}/${p.deals} deals changed`);
      extra.paired = p;
    }
    save(command, ids, extra, played.run, results, played.seconds);
  } else {
    console.error('usage: npm run league -- roster | fingerprint | compare base.json next.json… | merge shard.json… | twins [fair or oracle ids…] | gauntlet OPP A B… | challenge A B… | match A B [--sprt e0,e1 [--base saved.json]] | table A B C… [--anchor id=rating]   (any: --pairs n --game g --seed n --jobs n --shard j/n --log f.jsonl [--evals-every n] --progress f.json --json f.json)');
    process.exit(2);
  }
}

main().catch((e) => {
  console.error(String(e instanceof Error ? e.message : e));
  process.exit(1);
});
