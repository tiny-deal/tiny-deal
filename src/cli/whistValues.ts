// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a German Whist card is worth when the scoring phase begins, measured
 * (docs/league.md, *Medium's card values*): Medium plays the building phase
 * out for both sides over many deals, the exact solver scores each scoring
 * phase, and a regression prices every card by the scoring tricks it
 * brings. Set beside Medium's hand-set table (`cardValue`), it says whether
 * those prices are right, and whether a hand's worth is a sum of its cards'
 * at all.
 *
 *   npx tsx src/cli/whistValues.ts [deals=4000] [seed=1]
 *
 * Each card is seen from seat 0: +1 if it holds the card, −1 if the
 * opponent does, 0 if it was played while building. The three side suits
 * share one price per rank. By symmetry nothing else is needed: seat 0's
 * scoring tricks less 6.5, the half-way mark, is fitted with no constant.
 * Both hold thirteen cards, so holding one card is always instead of
 * holding another: prices are relative, and a side-suit two is priced 0.
 */
import { makeCard, RANKS, rankOf, suitOf, type Card } from '../engine/cards';
import { newGame, playCard, viewFor, type GameState } from '../engine/germanWhist';
import { FastSolver } from '../ai/fastSolver';
import { heuristicChoice } from '../ai/heuristic';
import { cardValue } from '../ai/knowledge';

const deals = Number(process.argv[2] ?? 4000);
const seed0 = Number(process.argv[3] ?? 1);

const RANK_NAMES = RANKS.map((r) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[r as 11 | 12 | 13 | 14] ?? String(r));

/** The building phase, Medium's rules on both sides. */
function buildOut(seed: number): GameState {
  let s = newGame(seed, (seed & 1) as 0 | 1);
  while (s.phase === 'build') s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
  return s;
}

interface Row {
  /** 13 trump ranks, 13 side ranks (2 … A), then who leads (+1 seat 0). */
  x: number[];
  /** Extra shape terms, for the test of whether worth adds up. */
  shape: number[];
  /** Medium's own sum: seat 0's table value less the opponent's. */
  medium: number;
  tricks: number;
  won: number;
}

function rowOf(s: GameState, tricks0: number): Row {
  const x = new Array<number>(27).fill(0);
  const sides = [new Map<string, number>(), new Map<string, number>()];
  let medium = 0;
  for (const p of [0, 1] as const) {
    const sign = p === 0 ? 1 : -1;
    for (const c of s.hands[p]) {
      const r = RANKS.indexOf(rankOf(c));
      const trump = suitOf(c) === s.trump;
      x[(trump ? 0 : 13) + r]! += sign;
      medium += sign * cardValue(c, s.trump);
      if (!trump) sides[p]!.set(suitOf(c), (sides[p]!.get(suitOf(c)) ?? 0) + 1);
    }
  }
  x[26] = s.leader === 0 ? 1 : -1;
  const trumps = (p: 0 | 1) => s.hands[p].filter((c: Card) => suitOf(c) === s.trump).length;
  const tl = trumps(0) - trumps(1);
  const voids = (p: 0 | 1) => 3 - sides[p]!.size;
  const singletons = (p: 0 | 1) => [...sides[p]!.values()].filter((n) => n === 1).length;
  const shape = [tl * Math.abs(tl), voids(0) - voids(1), singletons(0) - singletons(1), (voids(0) - voids(1)) * tl];
  return { x, shape, medium, tricks: tricks0 - 6.5, won: tricks0 >= 7 ? 1 : 0 };
}

/** Least squares, no constant: coefficients, their standard errors, and R². */
function ols(X: number[][], y: number[]) {
  const k = X[0]!.length;
  const A = Array.from({ length: k }, () => new Array<number>(k).fill(0));
  const b = new Array<number>(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    const xi = X[i]!;
    for (let a = 0; a < k; a++) {
      b[a]! += xi[a]! * y[i]!;
      for (let c = 0; c < k; c++) A[a]![c]! += xi[a]! * xi[c]!;
    }
  }
  const inv = invert(A);
  const beta = inv.map((row) => row.reduce((s, v, c) => s + v * b[c]!, 0));
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < X.length; i++) {
    const fit = X[i]!.reduce((s, v, c) => s + v * beta[c]!, 0);
    sse += (y[i]! - fit) ** 2;
    sst += y[i]! ** 2;
  }
  const sigma2 = sse / (X.length - k);
  return { beta, se: inv.map((row, a) => Math.sqrt(sigma2 * row[a]!)), r2: 1 - sse / sst, rmse: Math.sqrt(sse / X.length) };
}

function invert(M: number[][]): number[][] {
  const n = M.length;
  const A = M.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r]![c]!) > Math.abs(A[p]![c]!)) p = r;
    [A[c], A[p]] = [A[p]!, A[c]!];
    const d = A[c]![c]!;
    if (Math.abs(d) < 1e-12) throw new Error('singular: a feature never varies');
    for (let j = 0; j < 2 * n; j++) A[c]![j]! /= d;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = A[r]![c]!;
      if (f !== 0) for (let j = 0; j < 2 * n; j++) A[r]![j]! -= f * A[c]![j]!;
    }
  }
  return A.map((row) => row.slice(n));
}

const t0 = performance.now();
const rows: Row[] = [];
for (let d = 0; d < deals; d++) {
  const s = buildOut(seed0 * 1_000_003 + d);
  const made = new FastSolver(s.trump, 50_000_000).solve(s.hands, s.leader);
  if (made === null) continue;
  rows.push(rowOf(s, s.leader === 0 ? made : 13 - made));
  if ((d + 1) % 500 === 0) process.stderr.write(`\r  ${d + 1}/${deals} deals`);
}
process.stderr.write('\n');

const y = rows.map((r) => r.tricks);
// Without the side two's column (it is the zero every price is measured from), put back as 0 after.
const priced = (r: Row) => [...r.x.slice(0, 13), ...r.x.slice(14)];
const zeroAt13 = (f: ReturnType<typeof ols>) => ({ ...f, beta: [...f.beta.slice(0, 13), 0, ...f.beta.slice(13)], se: [...f.se.slice(0, 13), 0, ...f.se.slice(13)] });
const linear = zeroAt13(ols(rows.map(priced), y));
const shaped = zeroAt13(ols(rows.map((r) => [...priced(r), ...r.shape]), y));
const med = ols(rows.map((r) => [r.medium, r.x[26]!]), y);

console.log(`${rows.length} scoring phases after Medium's building, solved exactly (${((performance.now() - t0) / 1000).toFixed(0)} s, seed ${seed0})\n`);
console.log('Each card\'s worth, in scoring tricks: holding it rather than the opponent holding it is worth twice this.');
console.log("Every price is against a side-suit two (priced 0). Medium's table is put on the same footing, scaled to the measured side ace.\n");
// Medium's table on the same footing: less its side two, scaled to the measured side ace.
const two = cardValue('2S', 'H');
const scale = linear.beta[25]! / (cardValue('AS', 'H') - two);
console.log('rank   trump (±2se)       Medium      side (±2se)        Medium');
for (let r = RANKS.length - 1; r >= 0; r--) {
  const t = linear.beta[r]!;
  const sd = linear.beta[13 + r]!;
  const mt = (cardValue(makeCard(RANKS[r]!, 'S'), 'S') - two) * scale;
  const ms = (cardValue(makeCard(RANKS[r]!, 'S'), 'H') - two) * scale;
  console.log(`${RANK_NAMES[r]!.padStart(4)}   ${t.toFixed(3).padStart(6)} ±${(2 * linear.se[r]!).toFixed(3)}   ${mt.toFixed(3).padStart(6)}      ${sd.toFixed(3).padStart(6)} ±${(2 * linear.se[13 + r]!).toFixed(3)}   ${ms.toFixed(3).padStart(6)}`);
}
console.log(`\nthe lead: ${linear.beta[26]!.toFixed(3)} ±${(2 * linear.se[26]!).toFixed(3)} tricks`);
console.log(`\nHow much of the scoring phase each model explains (R², and the typical miss in tricks):`);
console.log(`  Medium's table, summed (one scale, and the lead)   R² ${med.r2.toFixed(3)}   miss ${med.rmse.toFixed(2)}`);
console.log(`  measured prices, summed (27 numbers)               R² ${linear.r2.toFixed(3)}   miss ${linear.rmse.toFixed(2)}`);
console.log(`  measured prices and shape (trump length², voids…)   R² ${shaped.r2.toFixed(3)}   miss ${shaped.rmse.toFixed(2)}`);
const names = ['trump lead², signed', 'voids', 'singletons', 'voids × trump lead'];
console.log('  the shape terms:', names.map((n, k) => `${n} ${shaped.beta[27 + k]!.toFixed(3)} ±${(2 * shaped.se[27 + k]!).toFixed(3)}`).join(';  '));
