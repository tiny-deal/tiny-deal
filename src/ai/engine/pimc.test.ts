// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../engine/rng';
import { knobProblems, type Knob } from './knobs';
import { best, choose, evaluate, halving, now, type Problem, type Rated } from './pimc';

/** A problem whose candidates are numbers and whose deals are numbers: a candidate is worth candidate × deal. */
function product(candidates: number[], deals: Iterable<number>, log: string[] = []): Problem<number, number> {
  return {
    candidates,
    deals,
    judge: (d, c) => {
      log.push(`${d}:${c}`);
      return c * d;
    },
  };
}

describe('the engine: evaluate', () => {
  it('judges every candidate on the same deals, deal by deal, and gives each its mean', () => {
    const log: string[] = [];
    const r = evaluate(product([1, 2, 3], [1, 2, 3, 4], log), mulberry32(1))!;
    expect(log.slice(0, 4)).toEqual(['1:1', '1:2', '1:3', '2:1']);
    expect(r.map((x) => x.value)).toEqual([2.5, 5, 7.5]);
    expect(r.every((x) => x.n === 4)).toBe(true);
  });

  it('goes candidate by candidate when asked', () => {
    const log: string[] = [];
    evaluate(product([1, 2], [1, 2, 3], log), mulberry32(1), { order: 'candidates' });
    expect(log).toEqual(['1:1', '2:1', '3:1', '1:2', '2:2', '3:2']);
  });

  it('draws a generator’s deals only as it reaches them', () => {
    const log: string[] = [];
    function* deals() {
      for (let d = 1; d <= 2; d++) {
        log.push(`draw ${d}`);
        yield d;
      }
    }
    evaluate(product([1, 2], deals(), log), mulberry32(1));
    expect(log).toEqual(['draw 1', '1:1', '1:2', 'draw 2', '2:1', '2:2']);
  });

  it('counts the share of deals where a contract was made', () => {
    const problem: Problem<number, string> = { candidates: ['a', 'b'], deals: [0, 1, 2, 3], judge: (d, c) => ({ value: d, made: c === 'a' ? d > 0 : d === 3 }) };
    const r = evaluate(problem, mulberry32(1))!;
    expect(r.map((x) => x.made)).toEqual([0.75, 0.25]);
    expect(r[0]!.value).toBe(1.5);
  });

  it('races: a candidate that can no longer catch the leader stops being judged, and keeps its total', () => {
    const log: string[] = [];
    // Candidate 1 forces in every deal, candidate 0 in none: after three of four deals, 0 cannot catch up.
    const problem: Problem<number, number> = { candidates: [0, 1], deals: [0, 1, 2, 3], judge: (d, c) => (log.push(`${d}:${c}`), c) };
    const r = evaluate(problem, mulberry32(1), { race: { max: 1 } })!;
    expect(log).toEqual(['0:0', '0:1', '1:0', '1:1', '2:0', '2:1', '3:1']);
    expect(r.map((x) => x.total)).toEqual([0, 4]);
  });

  it('stops on the clock once enough deals are judged', () => {
    const r = evaluate(product([1, 2], [1, 2, 3, 4, 5]), mulberry32(1), { clock: { deadline: now() - 1, minDeals: 2 } })!;
    expect(r[0]!.n).toBe(2);
    const free = evaluate(product([1, 2], [1, 2, 3, 4, 5]), mulberry32(1), { clock: { deadline: now() + 60_000, minDeals: 2 } })!;
    expect(free[0]!.n).toBe(5);
  });

  it('with a judge that watches the clock, drops the late deal whole, and gives no answer short of the minimum', () => {
    expect(evaluate(product([1, 2], [1, 2, 3]), mulberry32(1), { clock: { deadline: now() - 1, minDeals: 1, dropLate: true } })).toBeNull();
    const r = evaluate(product([1, 2], [1, 2, 3]), mulberry32(1), { clock: { deadline: now() + 60_000, minDeals: 1, dropLate: true } })!;
    expect(r.map((x) => x.total)).toEqual([6, 12]);
  });

  it('leaves out whole any deal a judge could not finish, and averages over the rest', () => {
    const problem: Problem<number, number> = { candidates: [1, 2], deals: [1, 2, 3], judge: (d, c) => (d === 2 && c === 2 ? null : c * d) };
    const r = evaluate(problem, mulberry32(1))!;
    expect(r.map((x) => x.total)).toEqual([4, 8]);
    expect(r[0]!.n).toBe(2);
  });

  it('averages a shown measure alongside the value it decides by', () => {
    const problem: Problem<number, number> = { candidates: [1], deals: [1, 3], judge: (d) => ({ value: d, shown: 10 * d }) };
    expect(evaluate(problem, mulberry32(1))![0]).toMatchObject({ value: 2, shown: 20 });
  });

  it('spends the random stream only where the deals and judges do', () => {
    const rng = mulberry32(7);
    const twin = mulberry32(7);
    const problem: Problem<number, number> = { candidates: [1, 2], deals: [1, 2], judge: (_, c, r) => c * r() };
    const r = evaluate(problem, rng)!;
    const by = [twin(), twin(), twin(), twin()];
    expect(r[0]!.total).toBeCloseTo(by[0]! + by[2]!, 12);
    expect(r[1]!.total).toBeCloseTo(2 * (by[1]! + by[3]!), 12);
  });
});

describe('the engine: halving', () => {
  it('keeps the best of each round, ranks the last by its mean over every deal met, and shows the first round whole', () => {
    let draws = 0;
    const seen: number[][] = [];
    const out = halving(
      [1, 5, 3, 4, 2],
      [
        { deals: 2, keep: 3 },
        { deals: 3, keep: 1 },
      ],
      () => ++draws,
      (_, c) => c,
      mulberry32(1),
      (round, rated) => seen.push([round, rated.length]),
    );
    expect(draws).toBe(5);
    expect(seen).toEqual([
      [0, 5],
      [1, 3],
    ]);
    // The last round keeps everyone it met, best first.
    expect(out.map((x) => x.candidate)).toEqual([5, 4, 3]);
    expect(out[0]!.n).toBe(5);
  });

  it('keeps a stable order among equals', () => {
    const out = halving(['a', 'b', 'c'], [{ deals: 1, keep: 3 }], () => 0, () => 1, mulberry32(1));
    expect(out.map((x) => x.candidate)).toEqual(['a', 'b', 'c']);
  });
});

describe('the engine: best', () => {
  const rated = (values: number[]) => values.map((value, i) => ({ candidate: i, total: value, value, made: 0, shown: 0, n: 1 }));
  it('takes the highest, the first of an exact tie', () => {
    expect(best(rated([1, 3, 3, 2]))).toBe(1);
  });
  it('breaks a tie by the game’s own order when it gives one, and calls everything tied when nothing was judged', () => {
    expect(best(rated([1, 3, 3, 3]), { rank: (a, b) => b - a })).toBe(3);
    const none = [0, 1, 2].map((candidate) => ({ candidate, total: 0, value: NaN, made: 0, shown: 0, n: 0 }));
    expect(best(none, { rank: (a, b) => b - a })).toBe(2);
    expect(best(none)).toBe(0);
  });
  it('counts near ties within the margin, and prefers the candidate asked for among them', () => {
    expect(best(rated([1, 3, 3 - 1e-13]), { tie: 1e-12, prefer: 2 })).toBe(2);
    expect(best(rated([1, 3, 2.9]), { tie: 1e-12, prefer: 2 })).toBe(1);
  });
});

describe('the engine: choose (slips scaled to their cost)', () => {
  const rated = (values: number[]): Rated<number>[] => values.map((value, candidate) => ({ candidate, total: value, value, made: 0, shown: 0, n: 1 }));

  it('is best, drawing nothing from the stream, when it never slips', () => {
    let draws = 0;
    const rng = () => {
      draws++;
      return 0.5;
    };
    expect(choose(rated([0.2, 0.9, 0.5]), rng, 0)).toBe(1);
    expect(draws).toBe(0);
  });

  it('slips between moves that are close, and almost never into a costly one', () => {
    const rng = mulberry32(7);
    const counts = [0, 0, 0];
    // The best, one nearly as good, and one far worse (ten slips' worth).
    for (let i = 0; i < 20_000; i++) counts[choose(rated([1, 0.99, 0.9]), rng, 0.01)]!++;
    expect(counts[0]! / 20_000).toBeGreaterThan(0.6);
    expect(counts[1]! / 20_000).toBeGreaterThan(0.2);
    expect(counts[2]! / 20_000).toBeLessThan(0.001);
  });

  it('keeps the game’s preference among the tied as its main choice', () => {
    const rng = mulberry32(3);
    const counts = [0, 0];
    for (let i = 0; i < 5000; i++) counts[choose(rated([1, 1]), rng, 0.1, { prefer: 1 })]!++;
    // Tied, the two are equally likely to be played; neither is ever lost.
    expect(counts[0]! + counts[1]!).toBe(5000);
    expect(Math.abs(counts[0]! - counts[1]!) / 5000).toBeLessThan(0.05);
  });
});

describe('knobs', () => {
  const knobs: Knob[] = [
    { key: 'deals', label: 'Deals', about: 'how many', kind: 'integer', min: 1, max: 512 },
    { key: 'odds', label: 'Odds', about: 'when', kind: 'number', min: 0, max: 1.1 },
    { key: 'judge', label: 'Judge', about: 'how', kind: 'choice', choices: ['a', 'b'] },
    { key: 'rounds', label: 'Rounds', about: 'each', kind: 'list', min: 1 },
    { key: 'clock', label: 'Clock', about: 'ms', kind: 'integer', min: 1, optional: true },
    { key: 'on', label: 'On', about: 'or off', kind: 'boolean' },
  ];
  it('finds nothing wrong with good values', () => {
    expect(knobProblems(knobs, { deals: 32, odds: 0.6, judge: 'a', rounds: [32, 128], clock: null, on: true })).toEqual([]);
  });
  it('says what is wrong', () => {
    const p = knobProblems(knobs, { deals: 0.5, odds: 2, judge: 'c', rounds: [], on: 'yes', extra: 1 } as never);
    expect(p).toEqual([
      'extra: no such knob',
      'deals: 0.5 is not a whole number',
      'odds: 2 is above 1.1',
      'judge: not one of a, b',
      'rounds: not a list',
      'clock: missing',
      'on: not on or off',
    ]);
  });
});
