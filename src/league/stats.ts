// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The league's statistics. The unit of evidence is a duplicate pair, not a
 * game: its two games share a deal, so they are not independent, and
 * treating them as if they were would overstate certainty. Every interval
 * here is 95% and normal-approximate, which is sound at the hundreds of
 * pairs the league plays.
 */
import { mulberry32 } from '../engine/rng';

const Z95 = 1.959964;
const Z80 = 0.841621;

function meanSd(xs: readonly number[]): { mean: number; sd: number } {
  const n = xs.length;
  if (n === 0) return { mean: NaN, sd: NaN };
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  const v = n > 1 ? xs.reduce((a, x) => a + (x - mean) ** 2, 0) / (n - 1) : 0;
  return { mean, sd: Math.sqrt(v) };
}

/** A score as an Elo difference: 400·log10(p / (1 − p)), clamped short of infinity. */
export function eloOf(p: number): number {
  const q = Math.min(1 - 1e-4, Math.max(1e-4, p));
  return 400 * Math.log10(q / (1 - q));
}

export interface MatchStats {
  pairs: number;
  /** `a`'s share of the points, with its 95% interval. */
  score: number;
  ci: [number, number];
  /** `a`'s mean margin per game, in the game's units, with its interval. */
  margin: number;
  marginCi: [number, number];
  elo: number;
  eloCi: [number, number];
  /** Who is statistically better, if anyone. */
  verdict: 'a' | 'b' | 'unresolved';
  /** Pairs each agent won once: the deal decided them, not the play. */
  split: number;
  /** Pairs needed to tell 51% from 50% (95% confidence, 80% power), at this match's spread; null when there is no spread to go on. */
  pairsFor51: number | null;
  /** How many independent games one pair is worth here, from the spread duplicate dealing removed. */
  pairWorth: number;
}

/** A matchup's statistics from its pairs: `points[k]` and `margins[k]` are `a`'s, game 1 then game 2. */
export function matchStats(pairs: readonly { points: readonly number[]; margins: readonly number[] }[]): MatchStats {
  const per = pairs.map((p) => (p.points[0]! + p.points[1]!) / 2);
  const mar = pairs.map((p) => (p.margins[0]! + p.margins[1]!) / 2);
  const n = per.length;
  const { mean, sd } = meanSd(per);
  const m = meanSd(mar);
  const se = sd / Math.sqrt(n);
  const ci: [number, number] = [mean - Z95 * se, mean + Z95 * se];
  const mse = m.sd / Math.sqrt(n);
  // Two independent games at this score would spread p(1 − p) / 2 per pair; the pair's own spread is what is left.
  const independent = (mean * (1 - mean)) / 2;
  return {
    pairs: n,
    score: mean,
    ci,
    margin: m.mean,
    marginCi: [m.mean - Z95 * mse, m.mean + Z95 * mse],
    elo: eloOf(mean),
    eloCi: [eloOf(ci[0]), eloOf(ci[1])],
    verdict: ci[0] > 0.5 ? 'a' : ci[1] < 0.5 ? 'b' : 'unresolved',
    split: pairs.filter((p) => p.points[0] !== p.points[1]).length / Math.max(1, n),
    pairsFor51: sd > 0 ? Math.ceil((((Z95 + Z80) * sd) / 0.01) ** 2) : null,
    pairWorth: sd > 0 ? (2 * independent) / sd ** 2 : Infinity,
  };
}

/** What one matchup contributes to a rating: `a` against `b`, each pair's points for `a` (0, ½, 1 per game). */
export interface Meeting {
  a: number;
  b: number;
  pairs: readonly (readonly number[])[];
}

/**
 * Bradley–Terry ratings (the model under Elo) from every game played, fitted
 * by Hunter's MM iteration, on the Elo scale. A half-game each way between
 * every two agents that met keeps a clean sweep (Hard over Random) finite.
 * Ratings are relative: the caller anchors one agent.
 */
export function bradleyTerry(agents: number, meetings: readonly Meeting[]): number[] {
  const wins = Array.from({ length: agents }, () => new Array<number>(agents).fill(0));
  const games = Array.from({ length: agents }, () => new Array<number>(agents).fill(0));
  for (const { a, b, pairs } of meetings) {
    for (const p of pairs)
      for (const x of p) {
        wins[a]![b]! += x;
        wins[b]![a]! += 1 - x;
        games[a]![b]! += 1;
        games[b]![a]! += 1;
      }
    wins[a]![b]! += 0.5;
    wins[b]![a]! += 0.5;
    games[a]![b]! += 1;
    games[b]![a]! += 1;
  }
  let pi = new Array<number>(agents).fill(1);
  for (let it = 0; it < 2000; it++) {
    const next = pi.map((p, i) => {
      const w = wins[i]!.reduce((s, x) => s + x, 0);
      let d = 0;
      for (let j = 0; j < agents; j++) if (j !== i && games[i]![j]! > 0) d += games[i]![j]! / (p + pi[j]!);
      return d > 0 ? w / d : p;
    });
    const g = Math.exp(next.reduce((s, x) => s + Math.log(x), 0) / agents);
    const normed = next.map((x) => x / g);
    const moved = normed.reduce((s, x, i) => Math.max(s, Math.abs(Math.log(x) - Math.log(pi[i]!))), 0);
    pi = normed;
    if (moved < 1e-10) break;
  }
  return pi.map((p) => 400 * Math.log10(p));
}

export interface Rating {
  rating: number;
  range: [number, number];
}

/**
 * Ratings with 95% ranges, anchored so `anchor` sits at `at`. The ranges come
 * from resampling each matchup's pairs (a pair stays whole: it is the unit
 * of evidence) and refitting, `samples` times.
 */
export function ratings(agents: number, meetings: readonly Meeting[], anchor: number, at: number, samples = 300, seed = 1): Rating[] {
  const fit = (ms: readonly Meeting[]) => {
    const r = bradleyTerry(agents, ms);
    return r.map((x) => x - r[anchor]! + at);
  };
  const point = fit(meetings);
  const rng = mulberry32(seed);
  const draws: number[][] = Array.from({ length: agents }, () => []);
  for (let s = 0; s < samples; s++) {
    const resampled = meetings.map((m) => ({ ...m, pairs: m.pairs.map(() => m.pairs[Math.floor(rng() * m.pairs.length)]!) }));
    fit(resampled).forEach((x, i) => draws[i]!.push(x));
  }
  return point.map((rating, i) => {
    const d = draws[i]!.sort((x, y) => x - y);
    return { rating, range: [d[Math.floor(0.025 * (d.length - 1))]!, d[Math.ceil(0.975 * (d.length - 1))]!] };
  });
}

export interface PairedStats {
  /** Deals both runs played. */
  deals: number;
  /** The second run's score less the first's, per deal, in points of a share (0.01 is one percentage point), with its 95% interval. */
  diff: number;
  ci: [number, number];
  /** The same for the margin a game, in the game's units. */
  margin: number;
  /** Deals whose result differed between the runs. */
  changed: number;
  verdict: 'better' | 'worse' | 'unresolved';
}

/**
 * Two runs against the same opponent on the same deals, compared deal by
 * deal: each deal's difference is paired, so the deal's own luck drops out
 * of the comparison. Deals are matched by their seed.
 */
export function pairedStats(
  base: readonly { seed: number; points: readonly number[]; margins: readonly number[] }[],
  next: readonly { seed: number; points: readonly number[]; margins: readonly number[] }[],
): PairedStats {
  const byDeal = new Map(base.map((r) => [r.seed, r]));
  const d: number[] = [];
  const dm: number[] = [];
  for (const r of next) {
    const b = byDeal.get(r.seed);
    if (!b) continue;
    d.push((r.points[0]! + r.points[1]! - b.points[0]! - b.points[1]!) / 2);
    dm.push((r.margins[0]! + r.margins[1]! - b.margins[0]! - b.margins[1]!) / 2);
  }
  const { mean, sd } = meanSd(d);
  const se = sd / Math.sqrt(Math.max(1, d.length));
  const ci: [number, number] = [mean - Z95 * se, mean + Z95 * se];
  return {
    deals: d.length,
    diff: mean,
    ci,
    margin: meanSd(dm).mean,
    changed: d.filter((x) => x !== 0).length,
    verdict: ci[0] > 0 ? 'better' : ci[1] < 0 ? 'worse' : 'unresolved',
  };
}

/** An Elo difference as a score: the inverse of eloOf. */
export function scoreOf(elo: number): number {
  return 1 / (1 + 10 ** (-elo / 400));
}

export interface SprtState {
  /** Values seen so far. */
  n: number;
  mean: number;
  /** The log-likelihood ratio of H1 to H0, and the two bounds it is tested against. */
  llr: number;
  bounds: [number, number];
  /** h1: the difference is at least the hoped-for one; h0: it is at most the null one; continue: not yet. */
  verdict: 'h1' | 'h0' | 'continue';
}

/**
 * Wald's sequential probability ratio test, in the normal approximation that
 * chess engine testing uses (fishtest's GSPRT): it reads values one at a time
 * and stops as soon as they favour one hypothesis about their mean (H0: m0,
 * H1: m1) strongly enough, with error rates α and β. A clear difference
 * stops it early; a close one runs long. Fed in a fixed order (a run's pair
 * order), its stopping point depends on the results alone, never on which
 * process finished first.
 */
export class Sprt {
  private n = 0;
  private sum = 0;
  private sq = 0;
  private readonly lo: number;
  private readonly hi: number;

  constructor(
    private readonly m0: number,
    private readonly m1: number,
    alpha = 0.05,
    beta = 0.05,
    /** Values to see before stopping: a handful of identical pairs says little about the spread. */
    private readonly minN = 30,
  ) {
    this.lo = Math.log(beta / (1 - alpha));
    this.hi = Math.log((1 - beta) / alpha);
  }

  push(x: number): SprtState {
    this.n++;
    this.sum += x;
    this.sq += x * x;
    return this.state();
  }

  state(): SprtState {
    const { n, m0, m1 } = this;
    const mean = n > 0 ? this.sum / n : NaN;
    const variance = Math.max(n > 0 ? this.sq / n - mean * mean : 0, 1e-6);
    const llr = n > 0 ? (n * (m1 - m0) * (2 * mean - m0 - m1)) / (2 * variance) : 0;
    const verdict = n < this.minN ? 'continue' : llr >= this.hi ? 'h1' : llr <= this.lo ? 'h0' : 'continue';
    return { n, mean, llr, bounds: [this.lo, this.hi], verdict };
  }
}
