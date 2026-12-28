// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Pit three Ninety-Nine agents against each other and report how often each
 * lands its contract. Usage:
 *
 *   npm run nn-arena -- hard medium medium 40
 *
 * The number that matters is "made": a bidder who never hits its number is
 * not playing this game, however many tricks it wins.
 */
import { NN_ARENA_AGENTS, type NinetyNineAgent } from '../ai/ninetyNine/agent';
import { applyAction, newNinetyNineGame, ninetyNineView, SEATS, type NinetyNineState, type Seat } from '../engine/ninetyNine';
import { mulberry32 } from '../engine/rng';

const args = process.argv.slice(2);
const names = [args[0] ?? 'medium', args[1] ?? 'medium', args[2] ?? 'medium'];
const games = Number(args[3] ?? 20);

const agents = names.map((n) => {
  const a = NN_ARENA_AGENTS[n];
  if (!a) {
    console.error(`unknown agent "${n}". known: ${Object.keys(NN_ARENA_AGENTS).join(', ')}`);
    process.exit(1);
  }
  return a as NinetyNineAgent;
});

const deals = [0, 0, 0];
const made = [0, 0, 0];
const bidTotal = [0, 0, 0];
const wins = [0, 0, 0];
let declarations = 0;
let declarationsMade = 0;
let decisions = 0;
let slowest = 0;
const started = Date.now();

for (let g = 0; g < games; g++) {
  let state: NinetyNineState = newNinetyNineGame((g * 2654435761) >>> 0, 2);
  let guard = 0;
  while (state.phase !== 'over' && guard++ < 4000) {
    if (state.phase === 'handOver') {
      const r = state.results[state.results.length - 1]!;
      for (const s of SEATS) {
        deals[s] = (deals[s] ?? 0) + 1;
        bidTotal[s] = (bidTotal[s] ?? 0) + r.seats[s].bid;
        if (r.seats[s].made) made[s] = (made[s] ?? 0) + 1;
      }
      if (r.declaration !== null) {
        declarations++;
        if (r.seats[r.declarer!].made) declarationsMade++;
      }
      state = applyAction(state, { type: 'next' });
      continue;
    }
    const seat = state.turn as Seat;
    const view = ninetyNineView(state, seat);
    const rng = mulberry32((state.seed ^ (state.actions.length * 40503) ^ (seat * 7919)) >>> 0);
    const t0 = Date.now();
    const action = agents[seat]!.act(view, rng);
    slowest = Math.max(slowest, Date.now() - t0);
    decisions++;
    state = applyAction(state, action);
  }
  // The last deal is scored inside the state that ended the game.
  const last = state.results[state.results.length - 1];
  if (last) {
    for (const s of SEATS) {
      deals[s] = (deals[s] ?? 0) + 1;
      bidTotal[s] = (bidTotal[s] ?? 0) + last.seats[s].bid;
      if (last.seats[s].made) made[s] = (made[s] ?? 0) + 1;
    }
  }
  if (state.winner !== null) wins[state.winner] = (wins[state.winner] ?? 0) + 1;
}

const pct = (n: number, d: number) => (d === 0 ? '  -' : `${Math.round((n / d) * 100)}%`);
console.log(`${names.join(' vs ')}: ${games} games, ${deals[0]} deals`);
for (const s of SEATS) {
  console.log(`  seat ${s} ${names[s]!.padEnd(8)} wins ${String(wins[s]).padStart(3)}  made ${pct(made[s]!, deals[s]!)}  avg bid ${(bidTotal[s]! / Math.max(1, deals[s]!)).toFixed(1)}`);
}
console.log(`  declarations ${declarations}, of which made ${pct(declarationsMade, declarations)}`);
console.log(`  avg decision ${((Date.now() - started) / Math.max(1, decisions)).toFixed(1)} ms, slowest ${slowest} ms`);
