// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Playing an imagined deal out with the play network (nnet.ts): each seat, in turn, plays the legal card the network
 * values most from what that seat would know in this world. The search's playouts with it are the next teacher's
 * (expert iteration; docs/notebook.md, entries 165–).
 */
import type { NinetyNineView } from '../../engine/ninetyNine';
import { cardsLeft, legalSuits, lowBit, play, popcount, rankIdx, suitIdx, toIdx, type Deal } from './fast';
import { encodePlay, type NNet, type Seen } from './nnet';

/** What the seats know beyond the deal itself: each one's set-aside, what has been played, who has shown out. */
export interface Knowledge {
  asides: Int32Array;
  played: Int32Array;
  voids: Int32Array;
  publicBid: number[];
  declarer: number;
  kind: number;
  score: readonly number[];
}

/** The knowledge in a view, with the opponents' set-asides as an imagined world has them. */
export function knowledgeFrom(view: NinetyNineView, asides: readonly (readonly string[] | null)[]): Knowledge {
  const k: Knowledge = {
    asides: new Int32Array(12),
    played: new Int32Array(12),
    voids: new Int32Array(3),
    publicBid: [0, 1, 2].map((s) => (view.declarer === s ? (s === view.seat ? (view.myBid ?? 0) : (view.knownBids[s] ?? -1)) : -1)),
    declarer: view.declarer ?? -1,
    kind: view.declaration === null ? 0 : view.declaration === 'declare' ? 1 : 2,
    score: view.score,
  };
  const add = (m: Int32Array, seat: number, card: number) => (m[seat * 4 + suitIdx(card)]! |= 1 << rankIdx(card));
  for (const c of view.myBidCards) add(k.asides, view.seat, toIdx(c));
  asides.forEach((a, s) => a && s !== view.seat && a.forEach((c) => add(k.asides, s, toIdx(c as never))));
  const note = (seat: number, card: number, led: number | null) => {
    add(k.played, seat, card);
    if (led !== null && suitIdx(led) !== suitIdx(card)) k.voids[seat]! |= 1 << suitIdx(led);
  };
  for (const t of view.tricks) t.plays.forEach((p, i) => note(p.seat, toIdx(p.card), i === 0 ? null : toIdx(t.plays[0]!.card)));
  view.trick.forEach((p, i) => note(p.seat, toIdx(p.card), i === 0 ? null : toIdx(view.trick[0]!.card)));
  return k;
}

export const copyKnowledge = (k: Knowledge): Knowledge => ({ ...k, played: k.played.slice(), voids: k.voids.slice() });

/** Play `card` for the seat to move, keeping the knowledge in step. */
export function playKnown(d: Deal, k: Knowledge, card: number): void {
  const seat = d.turn;
  if (d.inTrick > 0) {
    const led = suitIdx(d.trick[0]!);
    if (suitIdx(card) !== led) k.voids[seat]! |= 1 << led;
  }
  k.played[seat * 4 + suitIdx(card)]! |= 1 << rankIdx(card);
  play(d, card);
}

const active: number[] = [];
const trickSeats: number[] = [];
const trickCards: number[] = [];

/** The card the network plays for the seat to move. */
export function netChoice(d: Deal, k: Knowledge, net: NNet): number {
  const seat = d.turn;
  const suits = legalSuits(d, seat);
  let count = 0;
  let only = -1;
  for (let s = 0; s < 4; s++) {
    if (!(suits & (1 << s))) continue;
    const m = d.hands[seat * 4 + s]!;
    count += popcount(m);
    only = s * 9 + lowBit(m);
  }
  if (count === 1) return only;
  const out = net.forward(encodePlay(seenInDeal(d, k, seat), active));
  let best = -1;
  let top = -Infinity;
  for (let s = 0; s < 4; s++) {
    if (!(suits & (1 << s))) continue;
    let m = d.hands[seat * 4 + s]!;
    while (m) {
      const r = lowBit(m);
      m &= m - 1;
      const c = s * 9 + r;
      if (out[c]! > top) {
        top = out[c]!;
        best = c;
      }
    }
  }
  return best;
}

/** What `seat` knows in this imagined deal, as the encoder reads it (its buffers are reused by the next call). */
export function seenInDeal(d: Deal, k: Knowledge, seat: number): Seen {
  trickSeats.length = 0;
  trickCards.length = 0;
  for (let i = 0; i < d.inTrick; i++) {
    trickSeats.push((d.leader + i) % 3);
    trickCards.push(d.trick[i]!);
  }
  const shown = k.kind === 2 && k.declarer >= 0 && k.declarer !== seat;
  return {
    me: seat,
    hand: d.hands.subarray(seat * 4, seat * 4 + 4),
    aside: k.asides.subarray(seat * 4, seat * 4 + 4),
    revealed: shown ? d.hands.subarray(k.declarer * 4, k.declarer * 4 + 4) : null,
    played: k.played,
    trickSeats,
    trickCards,
    trump: d.trump,
    myBid: d.bids[seat]!,
    won: d.won,
    publicBid: k.publicBid,
    declarer: k.declarer,
    kind: k.kind,
    voids: k.voids,
    score: k.score,
  };
}

/** Play on by the network until the seat to move holds `stopAt` cards or fewer (0: to the end). */
export function netPlayOut(d: Deal, k: Knowledge, net: NNet, stopAt = 0): Deal {
  while (d.left > 0 && cardsLeft(d, d.turn) > stopAt) playKnown(d, k, netChoice(d, k, net));
  return d;
}
