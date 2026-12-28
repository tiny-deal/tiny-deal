// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven self-play for its value network (src/ai/oceans/vnet.ts; docs/notebook.md, entries 190–): whole games,
 * the same player in both seats, every state with a choice or between hands written down from both seats' side, with
 * how the game ended for that seat.
 *
 *   npx tsx src/cli/oceansSelfplay.ts --games 2000 --seed 1 --player rule|hard|net:<file.json> [--deals 32]
 *                                     [--epsilon 0.1] [--keep 0.2] --out file.bin
 *
 * With --epsilon, that share of choices is made at random (where there is one), so the network also sees the states
 * a worse choice leads to. Records: VNET_INPUTS float32 inputs, then a float32 label (1 won, 0 lost, ½ drawn).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { applyAction, bothOwe, legalActions, newOceansGame, oceansView, type Action, type OceansState, type Seat } from '../engine/oceans';
import { mulberry32 } from '../engine/rng';
import { oceansAgentFor, type OceansAgent } from '../ai/oceans/agent';
import { policyFromView } from '../ai/oceans/heuristic';
import { oceansNetPlayer } from '../ai/oceans/netPlayer';
import { encode, VNET_INPUTS, type VNet } from '../ai/oceans/vnet';

const arg = (name: string, fallback: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : fallback;
};
const games = Number(arg('games', '200'));
const seed0 = Number(arg('seed', '1'));
const epsilon = Number(arg('epsilon', '0.1'));
const deals = Number(arg('deals', '32'));
const out = arg('out', '/tmp/oceans-selfplay.bin');
/** The share of states kept (a game's states are much alike: fewer from more games beats all from fewer). */
const keep = Number(arg('keep', '0.2'));
const who = arg('player', 'rule');

function playerOf(spec: string): OceansAgent {
  if (spec === 'rule') return { name: 'rule', act: (v) => policyFromView(v) };
  if (spec.startsWith('net:')) {
    // net:<file.json>[@hand][@hard]: one step or to the hand's end; Hard's habits or none.
    const [file, ...opts] = spec.slice(4).split('@');
    const net = JSON.parse(readFileSync(file!, 'utf8')) as VNet;
    const hard = opts.includes('hard');
    return oceansNetPlayer('net', () => net, { deals, slips: 0, reach: opts.includes('hand') ? 'hand' : 'step', holdsOn: hard ? 2 : 1, leans: hard });
  }
  return oceansAgentFor(spec as 'hard');
}
const player = playerOf(who);

const rows: Float32Array[] = [];
let states = 0;
const t0 = performance.now();
for (let g = 0; g < games; g++) {
  const seed = seed0 + g;
  const rng = mulberry32(seed * 104_729 + 7);
  let s: OceansState = newOceansGame(seed, (seed % 2) as Seat);
  const seen: OceansState[] = [];
  for (let guard = 0; s.phase !== 'over' && guard < 5000; guard++) {
    if (bothOwe(s.phase)) {
      if (s.phase === 'handOver' && s.ready[0] === false && s.ready[1] === false) seen.push(s);
      s = applyAction(s, { type: 'flip' });
      continue;
    }
    seen.push(s);
    const legal = legalActions(s, s.turn);
    const a: Action = legal.length > 1 && rng() < epsilon ? ({ type: legal[Math.floor(rng() * legal.length)]! } as Action) : player.act(oceansView(s, s.turn), rng);
    s = applyAction(s, a);
  }
  for (const st of seen)
    for (const me of [0, 1] as Seat[]) {
      if (rng() >= keep) continue;
      const x = new Float32Array(VNET_INPUTS + 1);
      encode({ phase: st.phase, turn: st.turn, score: st.score, rows: st.rows, left: st.decks }, me, x.subarray(0, VNET_INPUTS));
      x[VNET_INPUTS] = s.winner === null ? 0.5 : s.winner === me ? 1 : 0;
      rows.push(x);
      states++;
    }
  if ((g + 1) % 200 === 0) process.stderr.write(`\r  ${g + 1}/${games} games, ${states} records, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}
const buf = new Float32Array(rows.length * (VNET_INPUTS + 1));
rows.forEach((r, i) => buf.set(r, i * (VNET_INPUTS + 1)));
writeFileSync(out, Buffer.from(buf.buffer));
process.stderr.write(`\n${who}: ${games} games, ${states} records → ${out}\n`);
