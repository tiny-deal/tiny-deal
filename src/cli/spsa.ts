// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Tuning Medium's card prices for winning (docs/league.md, *Medium's card
 * values*), the way Stockfish tunes its evaluation: SPSA, simultaneous
 * perturbation stochastic approximation. Each step nudges every price at
 * once, up or down at random, plays the nudged-up table against the
 * nudged-down one on duplicate deals, and moves every price a little in
 * whichever direction won. Thousands of noisy steps add up to a gradient.
 *
 *   npx tsx src/cli/spsa.ts [steps=2000] [pairs=100] [seed=1] [start=medium|solved] [tables=single|split]
 *
 * `split` tunes two tables at once: what a card is worth to acquire (the
 * face-up card, the draw) and what it costs to spend (the card played),
 * which Medium v1 prices alike (heuristic.ts).
 *
 * Prints the tuned table as JSON at the end (and every 250 steps), to be
 * tested in the league like any other agent before anything is kept.
 */
import { RANKS, makeCard, rankOf, suitOf, type Card, type Suit } from '../engine/cards';
import { mulberry32 } from '../engine/rng';
import { newGame, playCard, viewFor, type GameState } from '../engine/germanWhist';
import { heuristicChoice } from '../ai/heuristic';
import { cardValue, solvedValue, type Prices } from '../ai/knowledge';

const steps = Number(process.argv[2] ?? 2000);
const pairs = Number(process.argv[3] ?? 100);
const seed = Number(process.argv[4] ?? 1);
const start = process.argv[5] ?? 'medium';
const split = (process.argv[6] ?? 'single') === 'split';

/** 13 trump prices then 13 side prices, 2 … A; split, the acquire table's 26 then the spend table's. */
type Table = number[];
interface Player {
  price: Prices;
  spend: Prices;
}

const from = (price: Prices): Table => [...RANKS.map((r) => price(makeCard(r, 'S'), 'S')), ...RANKS.map((r) => price(makeCard(r, 'S'), 'H'))];
const pricesOf = (t: Table, at = 0): Prices => (card: Card, trump: Suit) => t[at + (suitOf(card) === trump ? 0 : 13) + rankOf(card) - 2]!;
const playerOf = (t: Table): Player => ({ price: pricesOf(t), spend: pricesOf(t, split ? 26 : 0) });

/** One game, `a` in seat 0 and `b` in seat 1: 1 if `a` wins. Medium's rules score the scoring phase too. */
function game(deal: number, a: Player, b: Player, firstLeader: 0 | 1): number {
  let s: GameState = newGame(deal, firstLeader);
  while (s.phase !== 'over') {
    const p = s.turn === 0 ? a : b;
    s = playCard(s, heuristicChoice(viewFor(s, s.turn), p.price, p.spend));
  }
  return s.winner === 0 ? 1 : 0;
}

/** `a`'s share over `n` duplicate pairs (each deal twice, seats swapped). */
function match(a: Player, b: Player, n: number, rng: () => number): number {
  let won = 0;
  for (let k = 0; k < n; k++) {
    const deal = Math.floor(rng() * 2 ** 31);
    const lead = (k & 1) as 0 | 1;
    won += game(deal, a, b, lead) + (1 - game(deal, b, a, lead));
  }
  return won / (2 * n);
}

// Stockfish's schedule: steps shrink as a / (A + k + 1)^0.602, perturbations as c / (k + 1)^0.101.
// c is about half a trump rank's price gap; a is set so that one step moves a price by half the edge it found.
const first = from(start === 'solved' ? solvedValue : cardValue);
let theta: Table = split ? [...first, ...first] : first;
const c0 = 0.08;
const A = steps / 10;
const a0 = c0 * (A + 1) ** 0.602 * 0.5;
const rng = mulberry32(seed);

const round = (xs: number[]) => xs.map((x) => +x.toFixed(3));
const table = (t: Table, at: number) => ({ trump: round(t.slice(at, at + 13)), side: round(t.slice(at + 13, at + 26)) });
const show = (t: Table) => JSON.stringify(split ? { acquire: table(t, 0), spend: table(t, 26) } : table(t, 0));
console.log(`SPSA on Medium's card prices (${split ? 'acquire and spend apart' : 'one table'}): ${steps} steps × ${pairs} duplicate pairs, seed ${seed}, from ${start}`);
const t0 = performance.now();
for (let k = 0; k < steps; k++) {
  const ck = c0 / (k + 1) ** 0.101;
  const ak = a0 / (A + k + 1) ** 0.602;
  const delta = theta.map(() => (rng() < 0.5 ? -1 : 1));
  const plus = theta.map((x, i) => x + ck * delta[i]!);
  const minus = theta.map((x, i) => x - ck * delta[i]!);
  // The plus table's edge over the minus table, around 0 when neither is better.
  const edge = match(playerOf(plus), playerOf(minus), pairs, rng) - 0.5;
  theta = theta.map((x, i) => x + (ak * edge) / (ck * delta[i]!));
  if ((k + 1) % 250 === 0 || k + 1 === steps) console.log(`step ${k + 1} (${((performance.now() - t0) / 1000).toFixed(0)} s): ${show(theta)}`);
}
