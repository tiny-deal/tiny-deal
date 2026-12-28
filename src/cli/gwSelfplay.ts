// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist self-play for distilling its network (docs/notebook.md, entry 147; src/ai/gnet.ts): whole games, the
 * teacher in both seats, every building decision with a choice written down with the teacher's chance of winning
 * for each card it weighed.
 *
 *   npm run gw-selfplay -- --games 200 --seed 1 [--shard j/n] [--player hard6|gsearch:<model>:N] [--epsilon 0.1] --out dir
 *
 * The teacher:
 *  - `hard6` (the default): Hard v6 unclocked, the league's solvenow@2/hard4. PIMC(32, SolveNow2): each card's
 *    chance of winning over 32 imagined deals; Hard v4's end search for the last two building tricks.
 *  - `gsearch:<model>:N[:d[:worst]]`: the network-playout search (gsearch.ts) with src/ai/models/<model>.f16.bin,
 *    N deals; with d, playouts of d more building tricks before SolveNow2 judges; with `worst`, Hard v6's reply.
 * It plays its own pick, or a random legal card with probability --epsilon. The scoring phase is played by the
 * exact solver and not written down (it is solved, not learned).
 *
 * Writes `samples.bin`, fixed records of 167 bytes:
 *   50  the 398 inputs as bits (gEncode; bit i is byte i>>3, bit i&7)
 *    7  the legal cards as 52 bits
 *    1  the card chosen (FULL_DECK index)
 *    1  flags: 2 the teacher's values are present
 *    4  float32: whether the chooser went on to win the game (1 or 0)
 *  104  52 × float16: the teacher's chance of winning with each card it weighed (NaN elsewhere)
 * and `meta.json`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { solverChoice } from '../ai/agents';
import { COUNT, rateByCount, type CountOptions } from '../ai/countSearch';
import { ENDGAME_RACE, endOverride, type EndgameOptions } from '../ai/endgame';
import { CARD_INDEX, gEncode, loadGNet } from '../ai/gnet';
import { rateByPlayout } from '../ai/gsearch';
import { heuristicChoice } from '../ai/heuristic';
import { distinctCards } from '../ai/sampling';
import type { Card } from '../engine/cards';
import { legalPlaysFromView, newGame, playCard, viewFor, type PlayerId } from '../engine/germanWhist';
import { mulberry32, type Rng } from '../engine/rng';

const argv = process.argv.slice(2);
const flag = (k: string, d?: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1]! : d;
};
const games = Number(flag('games', '20'));
const [shard] = flag('shard', '0/1')!.split('/').map(Number) as [number, number];
const seed = Number(flag('seed', '1')) * 1000 + shard;
const epsilon = Number(flag('epsilon', '0.1'));
const out = flag('out', '.')!;
const player = flag('player', 'hard6')!;
const rng: Rng = mulberry32(seed);

const SN2: CountOptions = { ...COUNT, solveNow: true, solveNowChance: true };
const END2: EndgameOptions = { ...ENDGAME_RACE, worlds: 16, exhaustive: 16, depth: 2 };
const net = player.startsWith('gsearch:') ? loadGNet(readFileSync(new URL(`../ai/models/${player.split(':')[1]}.f16.bin`, import.meta.url))) : null;
const parts = player.split(':');
const searchOpt = { worlds: Number(parts[2] ?? 16), ...(parts[3] === undefined ? {} : { depth: Number(parts[3]) }), ...(parts[4] === 'worst' ? { reply: 'worst' as const } : {}) };

const REC = 167;
const bitsOf = (active: readonly number[], width: number) => {
  const b = new Uint8Array(Math.ceil(width / 8));
  for (const i of active) b[i >> 3]! |= 1 << (i & 7);
  return b;
};
function floatToHalf(v: number): number {
  if (Number.isNaN(v)) return 0x7e00;
  const x = new Uint32Array(new Float32Array([v]).buffer)[0]!;
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 127 + 15;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | ((x & 0x7fffff) >>> 13);
}

interface Pending {
  bits: Uint8Array;
  legal: Uint8Array;
  action: number;
  player: PlayerId;
  values: Map<number, number> | null;
}

const chunks: Buffer[] = [];
let decisions = 0;
let taught = 0;
let wins0 = 0;
for (let g = 0; g < games; g++) {
  let s = newGame((seed * 7919 + g * 104729) >>> 0, (g % 2) as PlayerId);
  const pending: Pending[] = [];
  while (s.phase !== 'over') {
    const view = viewFor(s, s.turn);
    const legal = legalPlaysFromView(view);
    let card: Card;
    if (view.phase !== 'build') card = solverChoice(view) ?? heuristicChoice(view);
    else if (legal.length === 1) card = legal[0]!;
    else {
      const rules = heuristicChoice(view);
      const candidates = distinctCards(view, legal, rules);
      const rated = candidates.length === 1 ? new Map([[candidates[0]!, NaN]]) : net ? rateByPlayout(view, rng, net, searchOpt, candidates) : rateByCount(view, rng, SN2, candidates);
      let pick = rules;
      if (candidates.length > 1 && rated.size > 0) {
        const best = Math.max(...rated.values());
        const tied = candidates.filter((c) => rated.get(c)! >= best - 1e-12);
        pick = tied.includes(rules) ? rules : tied[0]!;
      } else if (candidates.length === 1) pick = candidates[0]!;
      pick = endOverride(view, rng, pick, END2);
      card = rng() < epsilon ? legal[Math.floor(rng() * legal.length)]! : pick;
      const values = new Map<number, number>();
      for (const [c, v] of rated) if (!Number.isNaN(v)) values.set(CARD_INDEX.get(c)!, v);
      decisions++;
      if (values.size > 1) taught++;
      pending.push({ bits: bitsOf(gEncode(view), 398), legal: bitsOf(legal.map((c) => CARD_INDEX.get(c)!), 52), action: CARD_INDEX.get(card)!, player: view.player, values: values.size > 1 ? values : null });
    }
    s = playCard(s, card);
  }
  if (s.winner === 0) wins0++;
  const buf = Buffer.alloc(pending.length * REC);
  pending.forEach((p, k) => {
    const o = k * REC;
    buf.set(p.bits, o);
    buf.set(p.legal, o + 50);
    buf[o + 57] = p.action;
    buf[o + 58] = p.values ? 2 : 0;
    buf.writeFloatLE(s.winner === p.player ? 1 : 0, o + 59);
    for (let c = 0; c < 52; c++) buf.writeUInt16LE(floatToHalf(p.values?.get(c) ?? NaN), o + 63 + 2 * c);
  });
  chunks.push(buf);
}
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'samples.bin'), Buffer.concat(chunks));
const meta = { games, decisions, taught, wins0, epsilon, player, seed, shard };
writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2));
console.log(JSON.stringify(meta));
