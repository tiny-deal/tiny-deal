// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine self-play for the networks (docs/notebook.md, entries 165–; src/ai/ninetyNine/nnet.ts): whole matches,
 * the same search in all three seats, every decision written down with the search's values and what came of it.
 *
 *   npm run nn-selfplay -- --matches 200 --seed 1 [--shard j/n] [--player nsearch@0-inf] [--epsilon 0.1]
 *                          [--keep 0.3] [--keep-bid 1] [--others 24] [--states 1] --out dir
 *
 * The player is a search variant from the league's roster (src/league/ninetyNine.ts). At every card with a choice it
 * values every legal card (its relative score this deal, by its imagined deals), and at every bid it values its last
 * round of set-asides; those values are the teacher's (expert iteration). It plays its own pick, or with probability
 * --epsilon a random legal card (a random finalist, for a bid). Offers are its own. --keep keeps that share of the card
 * decisions, --keep-bid of the bids; --others adds that many more set-asides a bid, at random from the rest, valued
 * on the first round's deals only (so the bid network also learns what a poor set-aside is worth).
 *
 * Writes `play.bin`, fixed records of 142 bytes:
 *   55  the 433 play inputs as bits (encodePlay; bit i is byte i>>3, bit i&7)
 *    5  the legal cards as 36 bits
 *    1  the card chosen (a fast-core index)
 *    1  flags: 2 the teacher's values are present
 *    4  float32: the chooser's relative score this deal, over 30 (what came of it)
 *    4  float32: the chooser's share of the match won, less a third
 *   72  36 × float16: the teacher's value of each legal card, over 30 (NaN elsewhere)
 * `bid.bin`, fixed records of 31 bytes, one for each set-aside the teacher valued in its last round (and --others):
 *   16  the 126 bid inputs as bits (encodeBid)
 *    1  flags: 1 this set-aside was the one played; 2 valued on the first round only
 *    4  float32: the teacher's value, over 30
 *    4  float32: the relative score this deal, over 30 (NaN unless played)
 *    4  float32: the share of the match won, less a third (NaN unless played)
 *    2  uint16: the imagined deals behind the teacher's value
 * `value.bin` (with --states, that share of them), fixed records of 37 bytes, one for each trick's start in a real deal:
 *   25  the 194 value inputs as bits (encodeValue: every hand, seats from the leader)
 *   12  3 × float32: each seat's points for the deal, over 30, seats from the leader
 * and `meta.json`.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyAction, legalCardsFromView, newNinetyNineGame, ninetyNineView, PREMIUM, type Action, type NinetyNineState, type Seat } from '../engine/ninetyNine';
import { mulberry32, type Rng } from '../engine/rng';
import { searchAgent } from '../ai/ninetyNine/search';
import { encodeBid, encodePlay, encodeValue, seenFromView } from '../ai/ninetyNine/nnet';
import { makeDeal, SUIT_INDEX, toIdx } from '../ai/ninetyNine/fast';
import { nsearchOptions, ninetyNineResult } from '../league/ninetyNine';
import { mix } from '../league/play';

const argv = process.argv.slice(2);
const flag = (k: string, d?: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1]! : d;
};
const matches = Number(flag('matches', '20'));
const [shard] = flag('shard', '0/1')!.split('/').map(Number) as [number, number];
const seed = Number(flag('seed', '1'));
const epsilon = Number(flag('epsilon', '0.1'));
const keep = Number(flag('keep', '0.3'));
const keepBid = Number(flag('keep-bid', '1'));
const others = Number(flag('others', '0'));
const states = Number(flag('states', '0'));
const out = flag('out', '.')!;
const player = flag('player', 'nsearch@0-inf')!;
const agent = searchAgent(player, nsearchOptions(player));
const rng: Rng = mulberry32(mix(seed, shard, 0x5e1f));

function bitsOf(active: readonly number[], bytes: number): Uint8Array {
  const b = new Uint8Array(bytes);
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

interface PlayRec {
  bits: Uint8Array;
  legal: Uint8Array;
  chosen: number;
  values: Float32Array | null;
  seat: number;
  hand: number;
  rel: number;
  match: number;
}
interface BidRec {
  bits: Uint8Array;
  chosen: boolean;
  firstOnly: boolean;
  value: number;
  n: number;
  seat: number;
  hand: number;
  rel: number;
  match: number;
}

const valueChunks: Buffer[] = [];
const playChunks: Buffer[] = [];
const bidChunks: Buffer[] = [];
let hands = 0;
let decisions = 0;
let bidDecisions = 0;
let declared = 0;
let declaredMade = 0;
let made = 0;
const t0 = performance.now();

for (let m = 0; m < matches; m++) {
  const mseed = mix(seed, shard, m);
  let s: NinetyNineState = newNinetyNineGame(mseed, (mseed % 3) as Seat);
  const rngs = [0, 1, 2].map((seat) => mulberry32(mix(mseed, seat, 0xa11)));
  const plays: PlayRec[] = [];
  const bids: BidRec[] = [];
  const starts: { bits: Uint8Array; leader: number }[] = [];
  while (s.phase !== 'over') {
    if (s.phase === 'handOver') {
      s = applyAction(s, { type: 'next' });
      continue;
    }
    const seat = s.turn;
    const view = ninetyNineView(s, seat);
    if (states > 0 && s.phase === 'play' && s.trick.length === 0 && rng() < states) {
      // A trick's start, every hand known: what came of it is filled in when the deal ends.
      const d = makeDeal(s.hands, { trump: s.trump, leader: s.leader, turn: s.leader, trick: [], won: s.tricksWon, bids: s.bids.map((b) => b ?? 0), declarer: s.declarer ?? -1, premium: s.declaration ? PREMIUM[s.declaration] : 0 });
      starts.push({ bits: bitsOf(encodeValue(d), 25), leader: s.leader });
    }
    let action: Action;
    if (view.phase === 'bid') {
      const firstRound: { aside: (typeof view.hand)[number][]; value: number; n: number }[] = [];
      const finalists = agent.assessBid(view, rngs[seat]!, others > 0 ? firstRound : undefined);
      const pick = rng() < epsilon ? finalists[Math.floor(rng() * finalists.length)]! : finalists[0]!;
      action = { type: 'bid', cards: pick.aside };
      bidDecisions++;
      if (rng() < keepBid) {
        const twelve = view.hand.map(toIdx);
        const trump = view.trump === null ? -1 : SUIT_INDEX[view.trump];
        const order = (seat - view.leader + 3) % 3;
        const key = (aside: readonly string[]) => [...aside].sort().join();
        const final = new Set(finalists.map((f) => key(f.aside)));
        const rest = firstRound.filter((f) => !final.has(key(f.aside)));
        const extra: typeof rest = [];
        while (extra.length < others && rest.length > 0) extra.push(rest.splice(Math.floor(rng() * rest.length), 1)[0]!);
        for (const f of [...finalists, ...extra])
          bids.push({ bits: bitsOf(encodeBid(twelve, f.aside.map(toIdx), trump, order, view.score, seat), 16), chosen: f === pick, firstOnly: extra.includes(f), value: f.value / 30, n: f.n, seat, hand: s.handIndex, rel: NaN, match: NaN });
      }
    } else if (view.phase === 'play') {
      const legal = legalCardsFromView(view);
      if (legal.length === 1) action = { type: 'play', card: legal[0]! };
      else {
        const assessed = agent.assess!(view, rngs[seat]!);
        const card = rng() < epsilon ? legal[Math.floor(rng() * legal.length)]! : (assessed.pick as { card: (typeof legal)[number] }).card;
        action = { type: 'play', card };
        decisions++;
        if (rng() < keep) {
          const values = new Float32Array(36).fill(NaN);
          for (const sc of assessed.scores ?? []) values[toIdx((sc.action as { card: (typeof legal)[number] }).card)] = (sc.value ?? NaN) / 30;
          plays.push({ bits: bitsOf(encodePlay(seenFromView(view)), 55), legal: bitsOf(legal.map(toIdx), 5), chosen: toIdx(card), values: assessed.scores ? values : null, seat, hand: s.handIndex, rel: NaN, match: NaN });
        }
      }
    } else action = agent.act(view, rngs[seat]!);
    s = applyAction(s, action);
    if (s.phase === 'handOver' || s.phase === 'over') {
      // What came of the deal, for every record made in it.
      const r = s.results[s.results.length - 1]!;
      const pts = r.seats.map((x) => x.points);
      const rel = pts.map((p) => p - (pts[0]! + pts[1]! + pts[2]! - p) / 2);
      hands++;
      r.seats.forEach((x) => (made += x.made ? 1 : 0));
      if (r.declarer !== null) {
        declared++;
        if (r.seats[r.declarer]!.made) declaredMade++;
      }
      for (const x of plays) if (x.hand === r.handIndex) x.rel = rel[x.seat]! / 30;
      for (const st of starts.splice(0)) {
        const b = Buffer.alloc(37);
        b.set(st.bits, 0);
        for (let k = 0; k < 3; k++) b.writeFloatLE(pts[(st.leader + k) % 3]! / 30, 25 + 4 * k);
        valueChunks.push(b);
      }
      for (const x of bids) if (x.hand === r.handIndex && x.chosen) x.rel = rel[x.seat]! / 30;
    }
  }
  const share = ninetyNineResult(s.score).points;
  for (const x of plays) {
    const b = Buffer.alloc(142);
    b.set(x.bits, 0);
    b.set(x.legal, 55);
    b[60] = x.chosen;
    b[61] = x.values ? 2 : 0;
    b.writeFloatLE(x.rel, 62);
    b.writeFloatLE(share[x.seat]! - 1 / 3, 66);
    for (let i = 0; i < 36; i++) b.writeUInt16LE(floatToHalf(x.values ? x.values[i]! : NaN), 70 + 2 * i);
    playChunks.push(b);
  }
  for (const x of bids) {
    const b = Buffer.alloc(31);
    b.set(x.bits, 0);
    b[16] = (x.chosen ? 1 : 0) | (x.firstOnly ? 2 : 0);
    b.writeFloatLE(x.value, 17);
    b.writeFloatLE(x.chosen ? x.rel : NaN, 21);
    b.writeFloatLE(x.chosen ? share[x.seat]! - 1 / 3 : NaN, 25);
    b.writeUInt16LE(Math.min(65535, x.n), 29);
    bidChunks.push(b);
  }
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'play.bin'), Buffer.concat(playChunks));
writeFileSync(join(out, 'bid.bin'), Buffer.concat(bidChunks));
if (states > 0) writeFileSync(join(out, 'value.bin'), Buffer.concat(valueChunks));
const meta = {
  player,
  matches,
  hands,
  decisions,
  bidDecisions,
  playRecords: playChunks.length,
  bidRecords: bidChunks.length,
  valueRecords: valueChunks.length,
  madeShare: made / (3 * hands),
  declaredShare: declared / hands,
  declaredMade: declared ? declaredMade / declared : null,
  epsilon,
  keep,
  keepBid,
  others,
  states,
  seed,
  shard,
  seconds: Math.round((performance.now() - t0) / 1000),
};
writeFileSync(join(out, 'meta.json'), JSON.stringify(meta, null, 2));
console.log(JSON.stringify(meta));
