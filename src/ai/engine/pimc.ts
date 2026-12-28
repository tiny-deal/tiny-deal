// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The shared engine (docs/backlog.md, phase A; docs/plans/19-one-engine.md): imagined deals played out, PIMC. Every
 * game's levels put their decisions to it the same way, as a **problem**: the candidates worth comparing, the
 * imagined deals that fit what the deciding seat can see, and a judge of one candidate in one deal. The game
 * supplies all three; the engine knows nothing of cards.
 *
 * - `evaluate` judges every candidate on the same deals, deal by deal (or candidate by candidate), on a clock if
 *   asked, and racing if asked.
 * - `halving` lets the candidates meet fresh deals round by round, the best of each round going on.
 * - `best` picks the highest mean, with a game's margin for a tie and the candidate it prefers among the tied.
 *
 * Nothing here draws from the random stream itself: the deals and the judges do, in the order the engine reaches
 * them, so a game's player spends the stream exactly as it would on its own.
 */
import type { Rng } from '../../engine/rng';

/**
 * A judge's finding, where a number is not enough: what the deal is worth, and, for a game with a contract, whether
 * it was made; for a game that decides by one measure and shows another (Euchre: tricks, shown as points), the shown.
 */
export interface Verdict {
  value: number;
  made?: boolean;
  shown?: number;
}

/** A judgement: a value, a verdict, or null where the judge could not finish the deal (it is then left out whole). */
export type Judgement = number | Verdict | null;

/** A decision, as a game puts it. */
export interface Problem<D, C> {
  readonly candidates: readonly C[];
  /** The imagined deals: an array, drawn before any is judged, or a generator, each drawn when the engine reaches it. */
  readonly deals: Iterable<D>;
  /** What `candidate` is worth in `deal` to the seat deciding, in the game's own units (or a verdict, or null). */
  judge(deal: D, candidate: C, rng: Rng): Judgement;
}

/** A candidate as the engine found it. */
export interface Rated<C> {
  readonly candidate: C;
  /** Its value summed over the deals it was judged on. */
  readonly total: number;
  /** Its mean: `total` over the deals the decision was judged on (a candidate dropped from a race keeps its total). */
  readonly value: number;
  /** The share of those deals in which the contract was made, where the judge gives verdicts; 0 otherwise. */
  readonly made: number;
  /** The mean of the shown measure, where the judge gives one; 0 otherwise. */
  readonly shown: number;
  /** The deals the decision was judged on. */
  readonly n: number;
}

/**
 * A clock. After each deal, once `minDeals` are judged, judging stops when `deadline` (a `now()` time) has passed or
 * the next deal, taking as long as the average so far, would end after it,
 * every candidate judged on the same deals. With `dropLate`, for a judge that watches the clock itself and may be
 * cut short, the late deal is dropped whole, and with fewer than `minDeals` deals judged there is no answer at all.
 */
export interface Clock {
  deadline: number;
  minDeals: number;
  dropLate?: boolean;
}

export interface EvaluateOptions {
  /** Deal by deal (each deal judges every candidate, then the next; the default), or candidate by candidate. */
  order?: 'deals' | 'candidates';
  /** Deal by deal only. */
  clock?: Clock | null;
  /**
   * Racing, deal by deal: every judgement is at most `max`, so a candidate whose total plus `max` for every deal
   * still to come is below the leader's total can no longer win, nor tie, and stops being judged.
   */
  race?: { max: number } | null;
}

export const now = (): number => (typeof performance === 'undefined' ? Date.now() : performance.now());

const valueOf = (j: number | Verdict): number => (typeof j === 'number' ? j : j.value);
const madeOf = (j: number | Verdict): number => (typeof j === 'number' ? 0 : j.made ? 1 : 0);
const shownOf = (j: number | Verdict): number => (typeof j === 'number' ? 0 : (j.shown ?? 0));

/**
 * Every candidate judged on the problem's deals, in the candidates' order. Deal by deal, a deal in which any judgement
 * is null is left out whole. Null only when a `dropLate` clock stops it before `minDeals` deals were judged.
 */
export function evaluate<D, C>(problem: Problem<D, C>, rng: Rng, opt: EvaluateOptions = {}): Rated<C>[] | null {
  const k = problem.candidates.length;
  const totals = new Float64Array(k);
  const made = new Float64Array(k);
  const shown = new Float64Array(k);
  const rated = (counted: number): Rated<C>[] =>
    problem.candidates.map((candidate, i) => ({ candidate, total: totals[i]!, value: totals[i]! / counted, made: made[i]! / counted, shown: shown[i]! / counted, n: counted }));
  const add = (i: number, j: number | Verdict) => {
    totals[i] = totals[i]! + valueOf(j);
    made[i] = made[i]! + madeOf(j);
    shown[i] = shown[i]! + shownOf(j);
  };

  if (opt.order === 'candidates') {
    const deals = Array.isArray(problem.deals) ? (problem.deals as readonly D[]) : [...problem.deals];
    for (let i = 0; i < k; i++)
      for (const d of deals) {
        const j = problem.judge(d, problem.candidates[i]!, rng);
        if (j === null) throw new Error('evaluate: a judge may leave a deal out only deal by deal');
        add(i, j);
      }
    return rated(deals.length);
  }

  const race = opt.race ?? null;
  const clock = opt.clock ?? null;
  // A race needs to know how many deals are still to come.
  const deals = race && !Array.isArray(problem.deals) ? [...problem.deals] : problem.deals;
  const count = race ? (deals as readonly D[]).length : 0;
  let alive = problem.candidates.map((_, i) => i);
  // A deal's judgements are held until the deal is known to count: every judge finished, and in time.
  const held: (number | Verdict | null)[] = new Array(k).fill(null);
  let counted = 0;
  let seen = 0;
  const started = now();
  for (const d of deals) {
    seen++;
    let whole = true;
    for (const i of alive) {
      const j = problem.judge(d, problem.candidates[i]!, rng);
      held[i] = j;
      if (j === null) whole = false;
    }
    if (clock?.dropLate && now() > clock.deadline) return counted >= clock.minDeals ? rated(counted) : null;
    if (whole) {
      for (const i of alive) add(i, held[i]!);
      counted++;
    }
    if (race) {
      const left = count - seen;
      let lead = -Infinity;
      for (const i of alive) if (totals[i]! > lead) lead = totals[i]!;
      alive = alive.filter((i) => totals[i]! + left * race.max >= lead);
    }
    // Stop once time is up, or once the next deal, taking as long as the average so far, would not end in time.
    if (clock && !clock.dropLate && counted >= clock.minDeals) {
      const t = now();
      if (t + (t - started) / seen > clock.deadline) break;
    }
  }
  return rated(counted);
}

/** One round of a halving: fresh deals to judge on, and how many candidates go on to the next round. */
export interface Round {
  deals: number;
  keep: number;
}

/**
 * Successive halving: in each round, `deals` fresh deals are drawn one at a time, and each judges every candidate
 * still in; then the candidates are ranked by their mean over every deal they have met, and the best `keep` go on.
 * The last round keeps them all. Returns the last round's candidates, best first. `onRound` sees each round's
 * candidates before they are ranked (a teacher's record of the first round, for one).
 *
 * On a clock, after each deal, once the first round's `minDeals` are judged and the deadline has passed, it stops
 * where it is: the candidates still in have all met the same deals, and are ranked on them.
 */
export function halving<D, C>(
  candidates: readonly C[],
  rounds: readonly Round[],
  draw: (rng: Rng) => D,
  judge: (deal: D, candidate: C, rng: Rng) => number,
  rng: Rng,
  onRound?: (round: number, rated: readonly Rated<C>[]) => void,
  clock: Clock | null = null,
): Rated<C>[] {
  let alive = candidates.map((candidate) => ({ candidate, total: 0, n: 0 }));
  const ranked = () => alive.sort((x, y) => y.total / y.n - x.total / x.n);
  const out = () => alive.map(({ candidate, total, n }) => ({ candidate, total, value: total / n, made: 0, shown: 0, n }));
  let judged = 0;
  const started = now();
  for (let r = 0; r < rounds.length; r++) {
    const round = rounds[r]!;
    for (let k = 0; k < round.deals; k++) {
      const d = draw(rng);
      for (const x of alive) {
        x.total += judge(d, x.candidate, rng);
        x.n++;
      }
      judged++;
      const t = clock && judged >= clock.minDeals ? now() : 0;
      if (clock && judged >= clock.minDeals && t + (t - started) / judged > clock.deadline) {
        ranked();
        return out();
      }
    }
    onRound?.(r, out());
    ranked();
    if (r !== rounds.length - 1) alive = alive.slice(0, Math.max(1, round.keep));
  }
  return out();
}

/**
 * A choice that may slip (docs/backlog.md, phase A: *"slips scaled to their cost"*). With `slips` 0 it is `best`, and
 * draws nothing from the random stream. Above 0, every candidate may be played, with a weight that falls off with how
 * much worse it looked than the best: exp(−(best − its value) / slips), `slips` in the game's own units. A card that
 * looked nearly as good is played now and then; one that looked much worse, almost never. A person's slips go that
 * way: between moves that are close, not into a blunder.
 */
export function choose<C>(rated: readonly Rated<C>[], rng: Rng, slips: number, opt: { tie?: number; prefer?: C; rank?: (a: C, b: C) => number } = {}): C {
  const pick = best(rated, opt);
  if (!(slips > 0) || rated.length < 2) return pick;
  let top = -Infinity;
  for (const r of rated) if (r.value > top) top = r.value;
  if (top === -Infinity) return pick;
  // The best keeps the weight of the top value. Every candidate tied with it has that weight too, so among exact ties
  // the draw is even and a game's preference among them does not stand: Oh Sh*t, whose judgements tie often, keeps it
  // by slipping only to worse candidates (ohSht/player.ts, slip; docs/notebook.md, entry 185).
  const weights = rated.map((r) => (r.candidate === pick ? 1 : Math.exp(-(top - r.value) / slips)));
  let x = rng() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < rated.length; i++) {
    x -= weights[i]!;
    if (x < 0) return rated[i]!.candidate;
  }
  return pick;
}

/**
 * The highest mean. Candidates within `tie` of it count as tied (0: only an exact tie); among the tied, `prefer` if
 * it is one of them, else the first by `rank` (a game's own order, such as the cheapest card), else the first in the
 * candidates' order. Judged on no deals at all, every candidate is tied.
 */
export function best<C>(rated: readonly Rated<C>[], opt: { tie?: number; prefer?: C; rank?: (a: C, b: C) => number } = {}): C {
  if (rated.length === 0) throw new Error('best: nothing to choose from');
  let top = -Infinity;
  for (const r of rated) if (r.value > top) top = r.value;
  const tied = top === -Infinity ? [...rated] : rated.filter((r) => r.value >= top - (opt.tie ?? 0));
  if (opt.prefer !== undefined && tied.some((r) => r.candidate === opt.prefer)) return opt.prefer;
  if (opt.rank) return [...tied].sort((a, b) => opt.rank!(a.candidate, b.candidate))[0]!.candidate;
  return tied[0]!.candidate;
}
