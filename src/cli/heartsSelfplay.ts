// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts self-play for the network (docs/notebook.md, entries 141–; src/ai/hearts/hnet.ts): whole matches, the same
 * player in all four seats, every decision written down with what came of it.
 *
 *   npm run hearts-selfplay -- --matches 2000 --seed 1 [--shard j/n] [--player easy|teacher:N|net:file]
 *                              [--epsilon 0.05] [--keep 0.2] [--rules house|standard] --out dir
 *
 * The player:
 *  - `easy` (the default): the app's Easy, whose 16% slip is exploration enough;
 *  - `teacher:N`: Hard's search with N imagined deals a card, unclocked. At every card with a choice it values every
 *    legal card (its expected points this hand), and those values are written down: the network is distilled from
 *    them (expert iteration; notebook 142). It plays its own pick, or a random legal card with probability --epsilon;
 *  - `search:<model>:N`: the search with that network (src/ai/hearts/models/<model>.f16.bin) playing the playouts,
 *    N informed deals a card (hsearch.ts): the next teacher, written down as `teacher:N` is;
 *  - `net:file`: the network on its points head, ε-greedy.
 * --keep keeps that share of the decisions (all of a hand's are correlated; fewer, from more hands, is the better sample).
 *
 * Writes `samples.bin`, fixed records of 211 bytes:
 *   90  the 716 inputs as bits (encode; bit i is byte i>>3, bit i&7)
 *    7  the legal cards as 52 bits
 *    1  the card chosen (FULL_DECK index)
 *    1  flags: 1 a pass pick; 2 the teacher's values are present
 *    4  float32: minus the chooser's points this hand, over 26 (what came of it)
 *    4  float32: the chooser's share of the match win, less a quarter
 *  104  52 × float16: the teacher's value of each legal card, minus its expected points over 26 (NaN elsewhere)
 * and `meta.json` (counts, points a hand, moons).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { heartsAgentFor, heartsTeacher, type HeartsAgent } from '../ai/hearts/agent';
import { CARD_INDEX, encode, loadHNet, type HNet } from '../ai/hearts/hnet';
import { hnetFromFile } from '../ai/hearts/hnetFile';
import { hsearchAgent } from '../ai/hearts/hsearch';
import { applyAction, heartsView, HOUSE_RULES, legalCardsFromView, newHeartsGame, PASS_CARDS, STANDARD_RULES, type Action, type HeartsState, type HeartsView, type Seat } from '../engine/hearts';
import type { Card } from '../engine/cards';
import { mulberry32, type Rng } from '../engine/rng';

const argv = process.argv.slice(2);
const flag = (k: string, d?: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1]! : d;
};
const matches = Number(flag('matches', '100'));
const [shard] = flag('shard', '0/1')!.split('/').map(Number) as [number, number];
const seed = Number(flag('seed', '1')) * 1000 + shard;
const epsilon = Number(flag('epsilon', '0.05'));
const keep = Number(flag('keep', '1'));
const rules = flag('rules', 'house') === 'standard' ? STANDARD_RULES : HOUSE_RULES;
const out = flag('out', '.')!;
const player = flag('player', 'easy')!;
const net: HNet | null = player.startsWith('net:') ? loadHNet(readFileSync(player.slice(4))) : null;
const teacher: HeartsAgent | null = player.startsWith('teacher:')
  ? heartsTeacher(Number(player.slice(8)))
  : player.startsWith('search:')
    ? hsearchAgent('search', hnetFromFile(player.split(':')[1]!), { worlds: Number(player.split(':')[2] ?? 16) })
    : null;
const easy = heartsAgentFor('easy');
const rng: Rng = mulberry32(seed);

const REC = 211;
interface Pending {
  bits: Uint8Array;
  legal: Uint8Array;
  action: number;
  pass: boolean;
  seat: Seat;
  hand: number;
  values: Map<number, number> | null;
}

function bitsOf(active: readonly number[], width: number): Uint8Array {
  const b = new Uint8Array(Math.ceil(width / 8));
  for (const i of active) b[i >> 3]! |= 1 << (i & 7);
  return b;
}

function floatToHalf(v: number): number {
  const f = new Float32Array([v]);
  const x = new Uint32Array(f.buffer)[0]!;
  const sign = (x >>> 16) & 0x8000;
  const exp = ((x >>> 23) & 0xff) - 127 + 15;
  const mant = x & 0x7fffff;
  if (Number.isNaN(v)) return 0x7e00;
  if (exp <= 0) return sign;
  if (exp >= 31) return sign | 0x7c00;
  return sign | (exp << 10) | (mant >>> 13);
}

/** The network's (ε-greedy) pick among `cards` at `active`. */
function netPick(n: HNet, active: readonly number[], cards: readonly Card[]): Card {
  if (rng() < epsilon) return cards[Math.floor(rng() * cards.length)]!;
  const v = n.values(active).points;
  let pick = cards[0]!;
  for (const c of cards) if (v[CARD_INDEX.get(c)!]! > v[CARD_INDEX.get(pick)!]! + 1e-9) pick = c;
  return pick;
}

const chunks: Buffer[] = [];
let kept = 0;
let decisions = 0;
let taught = 0;
let hands = 0;
let moons = 0;
let points = 0;

function record(pending: Pending[], view: HeartsView, active: readonly number[], legal: readonly Card[], chosen: Card, pass: boolean, hand: number, values: Map<number, number> | null = null) {
  decisions++;
  if (rng() >= keep) return;
  if (values) taught++;
  pending.push({ bits: bitsOf(active, 716), legal: bitsOf(legal.map((c) => CARD_INDEX.get(c)!), 52), action: CARD_INDEX.get(chosen)!, pass, seat: view.seat, hand, values });
}

function passBy(view: HeartsView, pending: Pending[]): Card[] {
  const hand = view.hand;
  let cards: Card[];
  if (net) {
    cards = [];
    while (cards.length < PASS_CARDS) {
      const left = hand.filter((c) => !cards.includes(c));
      const active = encode(view, cards);
      const c = netPick(net, active, left);
      record(pending, view, active, left, c, true, view.tricks.length === 0 ? 0 : 0);
      cards.push(c);
    }
    return cards;
  }
  const a = (teacher ?? easy).act(view, rng);
  cards = a.type === 'pass' ? [...a.cards] : [];
  // Its three as picks in its order, each against the picks before it.
  cards.forEach((c, k) => record(pending, view, encode(view, cards.slice(0, k)), hand.filter((x) => !cards.slice(0, k).includes(x)), c, true, 0));
  return cards;
}

function decide(s: HeartsState, pending: Pending[]): Action {
  const view = heartsView(s, s.turn);
  const handNo = s.handIndex;
  if (view.phase === 'pass') {
    const before = pending.length;
    const cards = passBy(view, pending);
    for (let k = before; k < pending.length; k++) pending[k]!.hand = handNo;
    return { type: 'pass', cards };
  }
  const legal = legalCardsFromView(view);
  const active = encode(view);
  if (legal.length === 1) return { type: 'play', card: legal[0]! };
  if (teacher) {
    const a = teacher.assess!(view, rng);
    const values = new Map<number, number>();
    for (const sc of a.scores ?? []) if (sc.action.type === 'play' && sc.value !== null) values.set(CARD_INDEX.get(sc.action.card)!, -sc.value / 26);
    const own = (a.pick as { card: Card }).card;
    const card = rng() < epsilon ? legal[Math.floor(rng() * legal.length)]! : own;
    record(pending, view, active, legal, card, false, handNo, values.size === legal.length ? values : null);
    return { type: 'play', card };
  }
  const card = net ? netPick(net, active, legal) : (easy.act(view, rng) as { card: Card }).card;
  record(pending, view, active, legal, card, false, handNo);
  return { type: 'play', card };
}

for (let m = 0; m < matches; m++) {
  let s = newHeartsGame((seed * 7919 + m * 104729) >>> 0, (m % 4) as Seat, rules);
  const pending: Pending[] = [];
  const own: number[][] = [];
  while (s.phase !== 'over') {
    if (s.phase === 'handOver') {
      s = applyAction(s, { type: 'next' });
      continue;
    }
    s = applyAction(s, decide(s, pending));
    if (s.phase === 'handOver' || s.phase === 'over') {
      const r = s.results.at(-1)!;
      const pts = r.seats.map((x) => x.points);
      own[r.handIndex] = pts.map((p) => -p / 26);
      hands++;
      points += pts.reduce((a, b) => a + b, 0) / 4;
      if (r.shooter !== null) moons++;
    }
  }
  const best = Math.min(...s.score);
  const winners = s.score.filter((x) => x === best).length;
  const share = s.score.map((x) => (x === best ? 1 / winners : 0) - 0.25);
  const buf = Buffer.alloc(pending.length * REC);
  pending.forEach((p, k) => {
    const o = k * REC;
    buf.set(p.bits, o);
    buf.set(p.legal, o + 90);
    buf[o + 97] = p.action;
    buf[o + 98] = (p.pass ? 1 : 0) | (p.values ? 2 : 0);
    buf.writeFloatLE(own[p.hand]![p.seat]!, o + 99);
    buf.writeFloatLE(share[p.seat]!, o + 103);
    for (let c = 0; c < 52; c++) buf.writeUInt16LE(floatToHalf(p.values?.get(c) ?? NaN), o + 107 + 2 * c);
  });
  chunks.push(buf);
  kept += pending.length;
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'samples.bin'), Buffer.concat(chunks));
const meta = { matches, hands, decisions, kept, taught, moons, pointsPerSeatHand: points / hands, epsilon, keep, player, rules, seed, shard };
writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2));
console.log(JSON.stringify(meta));
