// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven: seat 0 against seat 1 on duplicate deals. Each seed is played twice, the second time with the two
 * packs swapped between the players, so the luck of the packs cancels and only the choices differ.
 *
 *   npm run oceans-arena -- hard medium 200 [from]      (200 seeds, so 400 games)
 *   npm run oceans-arena -- hard hard@1 50                (@1: the levels as the game was released)
 *   npm run oceans-arena -- hard?misjudges=0.1,nerve=0.02 medium@1 50   (a level with some knobs turned, src/ai/oceans/knobs.ts)
 *   npm run oceans-arena -- hard flipper 100              (never folds until five hands up, then always does)
 */
import { applyAction, bothOwe, HANDS_TO_WIN, mayConcede, newOceansGame, oceansView, other, type OceansState, type Seat } from '../engine/oceans';
import { mulberry32 } from '../engine/rng';
import { oceansAgentFor, type OceansAgent } from '../ai/oceans/agent';
import { standIn } from '../ai/oceans/heuristic';
import { OCEANS } from '../ai/oceans/knobs';
import { oceansPlayer } from '../ai/oceans/player';
import { ordersPlayer, RELEASED } from '../ai/oceans/ordersPlayer';

const AGENTS: Record<string, OceansAgent> = {
  random: oceansAgentFor('random'),
  chart: oceansAgentFor('chart'),
  rule: standIn,
  easy: oceansAgentFor('easy'),
  medium: oceansAgentFor('medium'),
  hard: oceansAgentFor('hard'),
  'easy@1': ordersPlayer('easy@1', RELEASED.easy),
  'medium@1': ordersPlayer('medium@1', RELEASED.medium),
  'hard@1': ordersPlayer('hard@1', RELEASED.hard),
  /** What beat the released levels: keep drawing, and once five hands up give hands back cheaply. */
  flipper: { name: 'flipper', act: (v) => ({ type: mayConcede(v) && v.score[v.seat] === HANDS_TO_WIN - 1 ? 'concede' : 'deal' }) },
};

/** The same game with the packs swapped between the seats (and the dealer with them). */
export function swapped(s: OceansState): OceansState {
  return {
    ...s,
    dealer: other(s.dealer),
    decks: [s.decks[1], s.decks[0]],
    rows: [s.rows[1], s.rows[0]],
    turn: other(s.turn),
  };
}

function play(start: OceansState, agents: readonly [OceansAgent, OceansAgent], rng: () => number): OceansState {
  let s = start;
  for (let guard = 0; s.phase !== 'over' && guard < 5000; guard++) {
    const a = bothOwe(s.phase) ? ({ type: 'flip' } as const) : agents[s.turn].act(oceansView(s, s.turn), rng);
    s = applyAction(s, a);
  }
  return s;
}

function main() {
  const [aName = 'hard', bName = 'medium', seedsArg = '100', fromArg = '1'] = process.argv.slice(2);
  const agent = (name: string): OceansAgent | undefined => {
    const [level, knobs] = name.split('?');
    const preset = OCEANS.presets[level as 'hard'];
    if (!knobs || !preset) return AGENTS[name];
    return oceansPlayer(name, { ...preset, ...Object.fromEntries(knobs.split(',').map((kv) => [kv.split('=')[0]!, JSON.parse(kv.split('=')[1]!)])) });
  };
  const A = agent(aName);
  const B = agent(bName);
  if (!A || !B) throw new Error(`agents: ${Object.keys(AGENTS).join(', ')}`);
  const seeds = Number(seedsArg);
  const from = Number(fromArg);
  let points = 0;
  let games = 0;
  let pairs = 0;
  let pairSum = 0;
  let pairSq = 0;
  const t0 = performance.now();
  for (let seed = from; seed < from + seeds; seed++) {
    const base = newOceansGame(seed, (seed % 2) as Seat);
    let pair = 0;
    for (const side of [0, 1] as Seat[]) {
      const start = side === 0 ? base : swapped(base);
      const agents: [OceansAgent, OceansAgent] = side === 0 ? [A, B] : [B, A];
      const end = play(start, agents, mulberry32(seed * 7919 + side));
      const aSeat: Seat = side;
      const p = end.winner === aSeat ? 1 : end.winner === null ? 0.5 : 0;
      points += p;
      pair += p;
      games++;
    }
    pairs++;
    pairSum += pair / 2;
    pairSq += (pair / 2) ** 2;
  }
  const mean = pairSum / pairs;
  const sd = Math.sqrt(Math.max(0, pairSq / pairs - mean * mean));
  const half = (1.96 * sd) / Math.sqrt(pairs);
  const secs = (performance.now() - t0) / 1000;
  console.log(`${A.name} vs ${B.name}: ${games} games on ${pairs} duplicate seeds (from ${from})`);
  console.log(`  ${A.name} scores ${(100 * mean).toFixed(1)}% ± ${(100 * half).toFixed(1)} (95%, by seed pair)  [${points} of ${games}]  ${secs.toFixed(0)} s`);
}

main();
