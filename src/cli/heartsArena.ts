// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Pit four Hearts agents against each other. Usage:
 *
 *   npm run hearts-arena -- hard medium medium easy 40
 *
 * The number that matters is points per deal: wins are noisy over four hands,
 * but an agent that averages four points a deal is beating one that averages
 * six, every time, whatever the win column says. The jack column says how
 * often each agent came away with the −10, which is the clearest single sign
 * that an agent is playing this variant rather than plain Hearts.
 */
import { HEARTS_ARENA_AGENTS, type HeartsAgent } from '../ai/hearts/agent';
import { applyAction, heartsView, newHeartsGame, SEATS, type HeartsState, type Seat } from '../engine/hearts';
import { mulberry32 } from '../engine/rng';

const args = process.argv.slice(2);
const names = [args[0] ?? 'medium', args[1] ?? 'medium', args[2] ?? 'medium', args[3] ?? 'medium'];
const games = Number(args[4] ?? 20);

const agents = names.map((n) => {
  const a = HEARTS_ARENA_AGENTS[n];
  if (!a) {
    console.error(`unknown agent "${n}". known: ${Object.keys(HEARTS_ARENA_AGENTS).join(', ')}`);
    process.exit(1);
  }
  return a as HeartsAgent;
});

const points = [0, 0, 0, 0];
const queens = [0, 0, 0, 0];
const jacks = [0, 0, 0, 0];
const moons = [0, 0, 0, 0];
const wins = [0, 0, 0, 0];
let deals = 0;
let decisions = 0;
let slowest = 0;
const started = Date.now();

/** Everything a finished deal tells us. */
function tally(state: HeartsState, from: number) {
  for (const r of state.results.slice(from)) {
    deals++;
    for (const s of SEATS) {
      points[s] = (points[s] ?? 0) + r.seats[s].points;
      if (r.seats[s].queen) queens[s] = (queens[s] ?? 0) + 1;
      if (r.seats[s].jack) jacks[s] = (jacks[s] ?? 0) + 1;
      if (r.seats[s].shot) moons[s] = (moons[s] ?? 0) + 1;
    }
  }
}

for (let g = 0; g < games; g++) {
  let state: HeartsState = newHeartsGame((g * 2654435761) >>> 0, 3);
  let counted = 0;
  let guard = 0;
  while (state.phase !== 'over' && guard++ < 5000) {
    if (state.phase === 'handOver') {
      tally(state, counted);
      counted = state.results.length;
      state = applyAction(state, { type: 'next' });
      continue;
    }
    const seat = state.turn as Seat;
    const view = heartsView(state, seat);
    const rng = mulberry32((state.seed ^ (state.actions.length * 40503) ^ (seat * 7919)) >>> 0);
    const t0 = Date.now();
    const action = agents[seat]!.act(view, rng);
    slowest = Math.max(slowest, Date.now() - t0);
    decisions++;
    state = applyAction(state, action);
  }
  tally(state, counted);
  if (state.winner !== null) wins[state.winner] = (wins[state.winner] ?? 0) + 1;
}

const perDeal = Math.max(1, deals);
const pct = (n: number) => `${Math.round((n / perDeal) * 100)}%`;
console.log(`${names.join(' vs ')}: ${games} games, ${deals} deals`);
for (const s of SEATS) {
  console.log(
    `  seat ${s} ${names[s]!.padEnd(8)} wins ${String(wins[s]).padStart(3)}` +
      `  pts/deal ${(points[s]! / perDeal).toFixed(2).padStart(6)}` +
      `  queen ${pct(queens[s]!).padStart(4)}  jack ${pct(jacks[s]!).padStart(4)}  moons ${moons[s]}`,
  );
}
console.log(`  avg decision ${((Date.now() - started) / Math.max(1, decisions)).toFixed(1)} ms, slowest ${slowest} ms`);
