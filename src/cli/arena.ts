// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Pit two agents against each other over many deals.
 *
 *   npm run arena -- hard medium 200
 *
 * Seats alternate so neither agent always leads first. Prints win rate and
 * timing so we can tell whether a change actually made an agent stronger.
 */
import { ARENA_AGENTS } from '../ai/agents';
import { newGame, playCard, viewFor, type PlayerId } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';

const [aName = 'hard', bName = 'medium', gamesArg = '100'] = process.argv.slice(2);
function agent(name: string) {
  const a = ARENA_AGENTS[name];
  if (!a) throw new Error(`Unknown agent "${name}". Choose from: ${Object.keys(ARENA_AGENTS).join(', ')}`);
  return a;
}
const A = agent(aName);
const B = agent(bName);
const games = Number(gamesArg);

let winsA = 0;
let maxMoveMs = 0;
let totalMs = 0;
let moves = 0;
const start = performance.now();

for (let g = 0; g < games; g++) {
  const seatA: PlayerId = (g % 2) as PlayerId;
  const agents = seatA === 0 ? [A, B] : [B, A];
  const rng = mulberry32(g * 7919 + 1);
  let s = newGame(1000 + g);
  while (s.phase !== 'over') {
    const t0 = performance.now();
    const card = agents[s.turn]!.chooseCard(viewFor(s, s.turn), rng);
    const dt = performance.now() - t0;
    totalMs += dt;
    moves++;
    if (dt > maxMoveMs) maxMoveMs = dt;
    s = playCard(s, card);
  }
  if (s.winner === seatA) winsA++;
}

const elapsed = (performance.now() - start) / 1000;
console.log(`${A.name} vs ${B.name}: ${games} games`);
console.log(`  ${A.name} wins ${winsA} (${((100 * winsA) / games).toFixed(1)}%)`);
console.log(`  avg move ${(totalMs / moves).toFixed(2)} ms, slowest move ${maxMoveMs.toFixed(0)} ms, total ${elapsed.toFixed(1)} s`);
