// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Seat 0 against seat 1 over many games.
 *
 *   npm run schnapsen-arena -- hard easy 200
 */
import { SCHNAPSEN_ARENA_AGENTS } from '../ai/schnapsen/agent';
import { applyAction, newSchnapsenGame, schnapsenView, type Seat } from '../engine/schnapsen';
import { mulberry32 } from '../engine/rng';

const [aName = 'medium', bName = 'easy', gamesArg = '30'] = process.argv.slice(2);
const A = SCHNAPSEN_ARENA_AGENTS[aName];
const B = SCHNAPSEN_ARENA_AGENTS[bName];
if (!A || !B) throw new Error(`agents: ${Object.keys(SCHNAPSEN_ARENA_AGENTS).join(', ')}`);
const games = Number(gamesArg);

let winsA = 0;
let hands = 0;
let closes = 0;
let closerFailures = 0;
let decisions = 0;
let ms = 0;
let slowest = 0;
const start = performance.now();
for (let g = 0; g < games; g++) {
  const swap = g % 2 === 1; // alternate who sits where
  const agents = [swap ? B : A, swap ? A : B];
  const rng = mulberry32(g * 977 + 13);
  let s = newSchnapsenGame(5000 + g, (g % 2) as Seat);
  let guard = 0;
  while (s.phase !== 'over' && guard++ < 5000) {
    const t0 = performance.now();
    const a = agents[s.turn]!.act(schnapsenView(s, s.turn), rng);
    const dt = performance.now() - t0;
    ms += dt;
    decisions++;
    if (dt > slowest) slowest = dt;
    s = applyAction(s, a);
  }
  hands += s.results.length;
  closes += s.results.filter((r) => r.closedBy !== null).length;
  closerFailures += s.results.filter((r) => r.closerFailed).length;
  const seatA = swap ? 1 : 0;
  if (s.winner === seatA) winsA++;
}
const elapsed = (performance.now() - start) / 1000;
console.log(`${A.name} vs ${B.name}: ${games} games, ${hands} hands`);
console.log(`  ${A.name} wins ${winsA} (${((100 * winsA) / games).toFixed(0)}%)  closed ${((100 * closes) / hands).toFixed(0)}% of hands  closer failed ${closes ? ((100 * closerFailures) / closes).toFixed(0) : 0}% of closes`);
console.log(`  avg decision ${(ms / decisions).toFixed(2)} ms, slowest ${slowest.toFixed(0)} ms, total ${elapsed.toFixed(1)} s`);
