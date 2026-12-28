// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Team A (seats 0 and 2) against team B (seats 1 and 3) over many games.
 *
 *   npm run euchre-arena -- hard easy 50
 */
import { EUCHRE_ARENA_AGENTS } from '../ai/euchre/agent';
import { applyAction, euchreView, newEuchreGame, type Seat } from '../engine/euchre';
import { mulberry32 } from '../engine/rng';

const [aName = 'medium', bName = 'easy', gamesArg = '30'] = process.argv.slice(2);
const A = EUCHRE_ARENA_AGENTS[aName];
const B = EUCHRE_ARENA_AGENTS[bName];
if (!A || !B) throw new Error(`agents: ${Object.keys(EUCHRE_ARENA_AGENTS).join(', ')}`);
const games = Number(gamesArg);

let winsA = 0;
let hands = 0;
let euchres = 0;
let alones = 0;
let laidDown = 0;
let decisions = 0;
let ms = 0;
let slowest = 0;
const start = performance.now();
for (let g = 0; g < games; g++) {
  const swap = g % 2 === 1; // alternate which team sits where
  const agents = [swap ? B : A, swap ? A : B, swap ? B : A, swap ? A : B];
  const rng = mulberry32(g * 977 + 13);
  let s = newEuchreGame(5000 + g, (g % 4) as Seat);
  while (s.phase !== 'over') {
    const t0 = performance.now();
    const a = agents[s.turn]!.act(euchreView(s, s.turn), rng);
    const dt = performance.now() - t0;
    ms += dt;
    decisions++;
    if (dt > slowest) slowest = dt;
    s = applyAction(s, a);
  }
  hands += s.results.length;
  euchres += s.results.filter((r) => r.euchred).length;
  alones += s.results.filter((r) => r.alone).length;
  laidDown += s.results.filter((r) => r.laidDown).length;
  const teamA = swap ? 1 : 0;
  if (s.winner === teamA) winsA++;
}
const elapsed = (performance.now() - start) / 1000;
console.log(`${A.name} vs ${B.name}: ${games} games, ${hands} hands`);
console.log(`  ${A.name} wins ${winsA} (${((100 * winsA) / games).toFixed(0)}%)  euchres ${((100 * euchres) / hands).toFixed(0)}% of hands  alone ${((100 * alones) / hands).toFixed(0)}%  laid down ${laidDown} (1 in ${laidDown ? Math.round(hands / laidDown) : '∞'} hands)`);
console.log(`  avg decision ${(ms / decisions).toFixed(1)} ms, slowest ${slowest.toFixed(0)} ms, total ${elapsed.toFixed(1)} s`);
