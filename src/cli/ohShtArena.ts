// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Pit four to six Oh Sh*t agents against each other over whole games: as many seats as agents are named. Usage:
 *
 *   npm run ohsht-arena -- hard medium medium easy easy 10
 *
 * Wins are noisy at this many seats; the made column (how often each seat landed its bid exactly) and points per hand
 * say more. For rated results on duplicate deals, the league: npm run league -- table … --game oh-sht.
 */
import { ohShtAgentFor } from '../ai/ohSht/agent';
import { applyAction, newOhShtGame, OH_SHT_RULES, ohShtView, seatsAt, type OhShtState } from '../engine/ohSht';
import { mulberry32 } from '../engine/rng';
import { isLevel } from '../ai/types';

const args = process.argv.slice(2);
const games = Number(args.find((a) => /^\d+$/.test(a)) ?? 10);
const names = args.filter((a) => !/^\d+$/.test(a)).slice(0, 6);
while (names.length < 4) names.push('medium');
const SEATS = seatsAt(names.length);
for (const n of names)
  if (!isLevel(n)) {
    console.error(`unknown agent "${n}". known: easy, medium, hard, random, chart`);
    process.exit(1);
  }
const agents = names.map((n) => ohShtAgentFor(n as Parameters<typeof ohShtAgentFor>[0]));

const wins = names.map(() => 0);
const points = names.map(() => 0);
const made = names.map(() => 0);
let hands = 0;
let decisions = 0;
let slowest = 0;
const started = Date.now();
for (let g = 0; g < games; g++) {
  let s: OhShtState = newOhShtGame((g * 2654435761) >>> 0, (g % names.length) as 0, { ...OH_SHT_RULES, seats: names.length });
  const rng = mulberry32(g + 1);
  while (s.phase !== 'over') {
    if (s.phase === 'handOver') {
      s = applyAction(s, { type: 'next' });
      continue;
    }
    const t = performance.now();
    const a = agents[s.turn]!.act(ohShtView(s, s.turn), rng);
    slowest = Math.max(slowest, performance.now() - t);
    decisions++;
    s = applyAction(s, a);
  }
  for (const w of s.winners) wins[w]! += 1 / s.winners.length;
  for (const r of s.results) {
    hands++;
    for (const seat of SEATS) {
      points[seat]! += r.seats[seat]!.points;
      if (r.seats[seat]!.made) made[seat]!++;
    }
  }
}
const perSeatHands = hands;
console.log(`${games} games, ${hands} hands, ${decisions} decisions, slowest ${slowest.toFixed(1)} ms, ${((Date.now() - started) / 1000).toFixed(1)} s`);
console.log('seat  agent    wins   made   points/hand');
for (const seat of SEATS)
  console.log(`${seat}     ${names[seat]!.padEnd(8)} ${wins[seat]!.toFixed(1).padStart(4)}   ${((100 * made[seat]!) / perSeatHands).toFixed(0).padStart(3)}%   ${(points[seat]! / perSeatHands).toFixed(2)}`);
