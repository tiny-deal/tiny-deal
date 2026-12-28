// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's networks (docs/notebook.md, entries 165–): distilled from the search's values (expert iteration,
 * the recipe Hearts and German Whist used, entries 143–158), one for the cards and one for the bid.
 *
 * **The play network** answers, for a seat's view, 72 values: for each of the 36 cards, the seat's relative score this
 * deal if it plays that card (its points less the others' mean, over 30), then the same for its share of the match
 * won, less a third. `encodePlay` writes the active inputs of a 433-wide binary input.
 *
 * **The bid network** answers, for twelve cards and one way to set three aside, two values: the relative score of the
 * deal (over 30) and the share of the match (less a third). `encodeBid` writes the active inputs of a 126-wide input.
 *
 * **The value network** answers, for an imagined deal at the start of a trick with every hand known, each seat's points
 * for the deal (over 30), seats counted from the leader: what players who cannot see the hands go on to score from it.
 * `encodeValue` writes the active inputs of a 194-wide input.
 *
 * The file (`NNT1`): a JSON header (layer sizes, kind, provenance), padding to 4, then each layer as float16
 * [out][in] weights and float16 biases; ReLU between layers, none on the output.
 */
import type { Card } from '../../engine/cards';
import { legalCardsFromView, type Action, type NinetyNineView } from '../../engine/ninetyNine';
import type { Rng } from '../../engine/rng';
import { halfToFloat } from '../euchre/elnet';
import { INDEX_SUIT, rankIdx, SUIT_INDEX, suitIdx, toCard, toIdx } from './fast';
import type { NinetyNineAgent } from './agent';

// The play network's input, block by block (offsets). Seats are relative: 0 me, 1 the next to play after me, 2 the one after.
const HAND = 0; //        36: my hand
const PLAYED = 36; //     3 × 36: what each seat has played this deal (the trick on the table included)
const TRICK = 144; //     2 × 36: the trick on the table, by who played it (seats 1 and 2)
const ASIDE = 216; //     36: my set-aside
const REVEALED = 252; //  36: a revealed hand
const TRUMP = 288; //     5: none, ♦, ♠, ♥, ♣
const MY_BID = 293; //    10
const NEED = 303; //      12: my bid less my tricks, −2 (or fewer) to 9
const LEFT = 315; //      9: cards in my hand, 1 to 9
const OPP_NEED = 324; //  2 × 13: each other seat's need if its bid is public (0: not public; then −2 to 9)
const WON = 350; //       3 × 10: tricks each seat has won
const DECLARER = 380; //  4: none, me, seat 1, seat 2
const KIND = 384; //      2: a declaration, a revelation
const POSITION = 386; //  3: my place in the trick (0 leads)
const VOID = 389; //      2 × 4: suits seats 1 and 2 have shown out of
const SCORE = 397; //     3 × 12: each seat's match total, a thermometer in tenths of the target
export const PLAY_INPUTS = 433;
export const PLAY_OUTPUTS = 72;

// The bid network's input.
const KEEP = 0; //        36: the nine kept
const SET = 36; //        36: the three set aside
const B_TRUMP = 72; //    5
const ORDER = 77; //      3: my place from eldest (0 bids and leads first)
const B_SCORE = 80; //    3 × 12
const BID_VALUE = 116; // 10
export const BID_INPUTS = 126;
export const BID_OUTPUTS = 2;

// The value network's input: an imagined deal at the start of a trick, every hand known, seats relative to the leader.
const V_HANDS = 0; //      3 × 36: each seat's hand (0 leads this trick)
const V_TRUMP = 108; //    5
const V_NEED = 113; //     3 × 12: each seat's bid less its tricks, −2 (or fewer) to 9
const V_LEFT = 149; //     9: cards in each hand, 1 to 9
const V_WON = 158; //      3 × 10
const V_DECLARER = 188; // 4: none, or the declarer's seat
const V_KIND = 192; //     2: a declaration, a revelation
export const VALUE_INPUTS = 194;
export const VALUE_OUTPUTS = 3;

/** The active inputs of the value network for a deal at a trick's start (fast.ts's Deal, nobody yet to have played). */
export function encodeValue(d: { hands: ArrayLike<number>; trump: number; leader: number; won: ArrayLike<number>; bids: ArrayLike<number>; declarer: number; premium: number }, on: number[] = []): number[] {
  on.length = 0;
  let left = 0;
  for (let r = 0; r < 3; r++) {
    const seat = (d.leader + r) % 3;
    for (let s = 0; s < 4; s++) {
      let x = d.hands[seat * 4 + s]!;
      while (x) {
        const k = 31 - Math.clz32(x & -x);
        x &= x - 1;
        on.push(V_HANDS + 36 * r + s * 9 + k);
        if (r === 0) left++;
      }
    }
    on.push(V_NEED + 12 * r + clampNeed(d.bids[seat]! - d.won[seat]!));
    on.push(V_WON + 10 * r + Math.min(9, d.won[seat]!));
  }
  on.push(V_TRUMP + d.trump + 1);
  if (left > 0) on.push(V_LEFT + left - 1);
  on.push(V_DECLARER + (d.declarer < 0 ? 0 : 1 + ((d.declarer - d.leader + 3) % 3)));
  if (d.declarer >= 0) on.push(V_KIND + (d.premium >= 60 ? 1 : 0));
  return on;
}

/** What a seat knows at a decision, in the fast core's terms (card indices, suit masks). */
export interface Seen {
  me: number;
  /** My hand, my set-aside, a revealed hand (or null): four suit masks each. */
  hand: ArrayLike<number>;
  aside: ArrayLike<number>;
  revealed: ArrayLike<number> | null;
  /** played[seat * 4 + suit]: the ranks each seat has played this deal, the trick on the table included. */
  played: ArrayLike<number>;
  /** The trick on the table, in play order. */
  trickSeats: readonly number[];
  trickCards: readonly number[];
  /** −1 for none. */
  trump: number;
  myBid: number;
  won: ArrayLike<number>;
  /** Each seat's bid if public, else −1 (mine included, as public only if I declared). */
  publicBid: ArrayLike<number>;
  declarer: number;
  /** 0 none, 1 a declaration, 2 a revelation. */
  kind: number;
  /** voids[seat]: a 4-bit set of the suits it has shown out of. */
  voids: ArrayLike<number>;
  score: ArrayLike<number>;
}

const clampNeed = (n: number) => Math.max(-2, Math.min(9, n)) + 2;

function thermometer(on: number[], at: number, score: number) {
  const tenths = Math.min(12, Math.max(0, Math.floor(score / 10)));
  for (let k = 0; k < tenths; k++) on.push(at + k);
}

/** The active inputs of the play network for what `seen` knows. */
export function encodePlay(seen: Seen, on: number[] = []): number[] {
  on.length = 0;
  const me = seen.me;
  const rel = (seat: number) => (seat - me + 3) % 3;
  const masks = (at: number, m: ArrayLike<number>, base = 0) => {
    for (let s = 0; s < 4; s++) {
      let x = m[base + s]!;
      while (x) {
        const r = 31 - Math.clz32(x & -x);
        x &= x - 1;
        on.push(at + s * 9 + r);
      }
    }
  };
  masks(HAND, seen.hand);
  for (let seat = 0; seat < 3; seat++) masks(PLAYED + 36 * rel(seat), seen.played, seat * 4);
  seen.trickSeats.forEach((seat, k) => {
    const r = rel(seat);
    if (r > 0) on.push(TRICK + 36 * (r - 1) + seen.trickCards[k]!);
  });
  masks(ASIDE, seen.aside);
  if (seen.revealed) masks(REVEALED, seen.revealed);
  on.push(TRUMP + seen.trump + 1);
  on.push(MY_BID + seen.myBid);
  on.push(NEED + clampNeed(seen.myBid - seen.won[me]!));
  let left = 0;
  for (let s = 0; s < 4; s++) {
    let x = seen.hand[s]!;
    while (x) {
      x &= x - 1;
      left++;
    }
  }
  if (left > 0) on.push(LEFT + left - 1);
  for (let r = 1; r < 3; r++) {
    const seat = (me + r) % 3;
    const bid = seen.publicBid[seat]!;
    on.push(OPP_NEED + 13 * (r - 1) + (bid < 0 ? 0 : 1 + clampNeed(bid - seen.won[seat]!)));
  }
  for (let seat = 0; seat < 3; seat++) on.push(WON + 10 * rel(seat) + Math.min(9, seen.won[seat]!));
  on.push(DECLARER + (seen.declarer < 0 ? 0 : 1 + rel(seen.declarer)));
  if (seen.kind > 0) on.push(KIND + seen.kind - 1);
  on.push(POSITION + Math.min(2, seen.trickCards.length));
  for (let r = 1; r < 3; r++) {
    const v = seen.voids[(me + r) % 3]!;
    for (let s = 0; s < 4; s++) if (v & (1 << s)) on.push(VOID + 4 * (r - 1) + s);
  }
  for (let seat = 0; seat < 3; seat++) thermometer(on, SCORE + 12 * rel(seat), seen.score[seat]!);
  return on;
}

/** Four suit masks from cards. */
function maskOf(cards: readonly Card[]): number[] {
  const m = [0, 0, 0, 0];
  for (const c of cards) {
    const i = toIdx(c);
    m[suitIdx(i)]! |= 1 << rankIdx(i);
  }
  return m;
}

/** What a seat's view knows, as the encoder reads it. */
export function seenFromView(view: NinetyNineView): Seen {
  const played = new Int32Array(12);
  const voids = [0, 0, 0];
  const note = (seat: number, card: Card, led: Card | null) => {
    const i = toIdx(card);
    played[seat * 4 + suitIdx(i)]! |= 1 << rankIdx(i);
    if (led !== null && suitIdx(toIdx(led)) !== suitIdx(i)) voids[seat]! |= 1 << suitIdx(toIdx(led));
  };
  for (const t of view.tricks) t.plays.forEach((p, k) => note(p.seat, p.card, k === 0 ? null : t.plays[0]!.card));
  view.trick.forEach((p, k) => note(p.seat, p.card, k === 0 ? null : view.trick[0]!.card));
  const publicBid = [0, 1, 2].map((s) => (s === view.seat ? (view.declarer === s ? (view.myBid ?? 0) : -1) : (view.knownBids[s] ?? -1)));
  return {
    me: view.seat,
    hand: maskOf(view.hand),
    aside: maskOf(view.myBidCards),
    revealed: view.revealedHand ? maskOf(view.revealedHand) : null,
    played,
    trickSeats: view.trick.map((p) => p.seat),
    trickCards: view.trick.map((p) => toIdx(p.card)),
    trump: view.trump === null ? -1 : SUIT_INDEX[view.trump],
    myBid: view.myBid ?? 0,
    won: view.tricksWon,
    publicBid,
    declarer: view.declarer ?? -1,
    kind: view.declaration === null ? 0 : view.declaration === 'declare' ? 1 : 2,
    voids,
    score: view.score,
  };
}

/** The active inputs of the bid network: twelve cards (indices) and three of them set aside. */
export function encodeBid(twelve: readonly number[], aside: readonly number[], trump: number, order: number, score: readonly number[], me: number, on: number[] = []): number[] {
  on.length = 0;
  let bid = 0;
  for (const c of twelve) on.push((aside.includes(c) ? SET : KEEP) + c);
  for (const c of aside) bid += suitIdx(c);
  on.push(B_TRUMP + trump + 1);
  on.push(ORDER + order);
  for (let r = 0; r < 3; r++) thermometer(on, B_SCORE + 12 * r, score[(me + r) % 3]!);
  on.push(BID_VALUE + bid);
  return on;
}

export interface NNet {
  readonly description: string;
  readonly kind: 'play' | 'bid' | 'value';
  /** The output layer for the active inputs (a view into a buffer reused by the next call). */
  forward(active: readonly number[]): Float32Array;
}

export function loadNNet(buf: ArrayBuffer | Uint8Array): NNet {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'NNT1') throw new Error('not an NNT1 network');
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hlen))) as { sizes: number[]; kind: 'play' | 'bid' | 'value'; description?: string };
  const { sizes, kind } = header;
  const [inputs, outputs] = kind === 'play' ? [PLAY_INPUTS, PLAY_OUTPUTS] : kind === 'bid' ? [BID_INPUTS, BID_OUTPUTS] : [VALUE_INPUTS, VALUE_OUTPUTS];
  if (sizes[0] !== inputs || sizes.at(-1) !== outputs) throw new Error(`the ${kind} network is ${sizes.join('-')}; the encoder writes ${inputs} and wants ${outputs} out`);
  let off = 8 + hlen;
  while (off % 4) off++;
  const half = (n: number) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = halfToFloat(dv.getUint16(off + 2 * i, true));
    off += 2 * n;
    return a;
  };
  const layers = sizes.slice(1).map((out, k) => ({ inp: sizes[k]!, out, w: half(out * sizes[k]!), b: half(out) }));
  const first = layers[0]!;
  // The first layer by input, so a sparse input sums only its active rows.
  const firstT = new Float32Array(first.inp * first.out);
  for (let o = 0; o < first.out; o++) for (let i = 0; i < first.inp; i++) firstT[i * first.out + o] = first.w[o * first.inp + i]!;
  const bufs = layers.map((l) => new Float32Array(l.out));
  return {
    description: header.description ?? '',
    kind,
    forward(active) {
      let x = bufs[0]!;
      x.set(first.b);
      for (const i of active) {
        const base = i * first.out;
        for (let o = 0; o < first.out; o++) x[o]! += firstT[base + o]!;
      }
      for (let k = 1; k < layers.length; k++) {
        const { inp, out, w, b } = layers[k]!;
        for (let i = 0; i < inp; i++) if (x[i]! < 0) x[i] = 0;
        const y = bufs[k]!;
        for (let o = 0; o < out; o++) {
          let s = b[o]!;
          const base = o * inp;
          for (let i = 0; i < inp; i++) s += w[base + i]! * x[i]!;
          y[o] = s;
        }
        x = y;
      }
      return x;
    },
  };
}

/** How a network player weighs its two heads: `matchWeight` on the match head (0: the deal's relative score only). */
export interface NNetPlay {
  matchWeight: number;
}

const value = (out: Float32Array, i: number, play: NNetPlay) => (1 - play.matchWeight) * out[i]! + play.matchWeight * 3 * out[36 + i]!;

/** The legal card the play network values most, ties to the lower card. */
export function nnetCard(net: NNet, view: NinetyNineView, play: NNetPlay = { matchWeight: 0 }): Card {
  const legal = legalCardsFromView(view);
  if (legal.length === 1) return legal[0]!;
  const out = net.forward(encodePlay(seenFromView(view)));
  let pick = legal[0]!;
  let top = -Infinity;
  for (const c of legal) {
    const v = value(out, toIdx(c), play);
    if (v > top + 1e-9) {
      top = v;
      pick = c;
    }
  }
  return pick;
}

/** Every set-aside of the twelve, valued by the bid network: the three to set aside, and each one's value. */
export function nnetSetAsides(net: NNet, view: NinetyNineView, play: NNetPlay = { matchWeight: 0 }): { aside: Card[]; value: number }[] {
  const twelve = view.hand.map(toIdx);
  const trump = view.trump === null ? -1 : SUIT_INDEX[view.trump];
  const order = (view.seat - view.leader + 3) % 3;
  const on: number[] = [];
  const out: { aside: Card[]; value: number }[] = [];
  for (let i = 0; i < 12; i++)
    for (let j = i + 1; j < 12; j++)
      for (let k = j + 1; k < 12; k++) {
        const aside = [twelve[i]!, twelve[j]!, twelve[k]!];
        const y = net.forward(encodeBid(twelve, aside, trump, order, view.score, view.seat, on));
        out.push({ aside: aside.map(toCard), value: (1 - play.matchWeight) * y[0]! + play.matchWeight * 3 * y[1]! });
      }
  return out.sort((a, b) => b.value - a.value);
}

/** The networks as a player: the bid network's best set-aside, the play network's best card, never an offer. */
export function nnetAgent(name: string, nets: () => { play: NNet; bid: NNet }, play: NNetPlay = { matchWeight: 0 }): NinetyNineAgent {
  return {
    name,
    act(view: NinetyNineView, _rng: Rng): Action {
      const n = nets();
      switch (view.phase) {
        case 'bid':
          return { type: 'bid', cards: nnetSetAsides(n.bid, view, play)[0]!.aside };
        case 'declare':
          return { type: 'decline' };
        case 'play':
          return { type: 'play', card: nnetCard(n.play, view, play) };
        default:
          return { type: 'next' };
      }
    },
  };
}

export { INDEX_SUIT };
