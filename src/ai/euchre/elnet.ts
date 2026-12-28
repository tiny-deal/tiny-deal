// SPDX-License-Identifier: AGPL-3.0-or-later AND MIT
/**
 * euchre-lab's network in TypeScript (docs/notebook.md, entries 134–135): Michael Skupien's self-play Euchre
 * player (github.com/Meskupie/euchre-lab, MIT licence, `models/EUCHRE-LAB-LICENSE`), its weights read from
 * `models/euchre-lab-v1.f16.bin` and its observation encoding ported from `euchre/encode.py` field for field.
 *
 * The network is a residual MLP (859 binary inputs, 4 blocks of 512, LayerNorm) with a points head, Q(s, a) =
 * the acting team's expected point differential for the hand, over 33 canonical actions, and an outcome head,
 * P(hand result | s, a). Everything is seen from the acting seat (0 me, 1 left, 2 partner, 3 right) in a suit
 * frame relative to trump (the upcard's suit while bidding): trump, the next suit (same colour), the other two
 * in their order S, H, C, D. A test holds this file to the Python's features and values on recorded positions.
 */
import type { Card, Suit } from '../../engine/cards';
import { effectiveSuit, legalCardsFromView, type Action, type EuchreView, type Seat } from '../../engine/euchre';

// ------------------------------------------------------------------ cards in euchre-lab's numbering
const NS: readonly Suit[] = ['S', 'H', 'C', 'D'];
const SN: Record<Suit, number> = { S: 0, H: 1, C: 2, D: 3 };
const RANK_CHARS = '9TJQKA';
/** A card as euchre-lab numbers it: suit × 6 + rank (9, T, J, Q, K, A). */
const cid = (c: Card): number => SN[c[1] as Suit] * 6 + RANK_CHARS.indexOf(c[0]!);
const cardOf = (i: number): Card => `${RANK_CHARS[i % 6]}${NS[Math.floor(i / 6)]}` as Card;

/** [trump, next, other, other] for a reference suit (euchre-lab's `frame`). */
function frame(t: number): number[] {
  const others = [0, 1, 2, 3].filter((s) => s !== t && s !== (t ^ 2));
  return [t, t ^ 2, ...others];
}
function canonOrder(t: number): number[] {
  const [tt, n, a, b] = frame(t) as [number, number, number, number];
  const desc = [5, 4, 3, 2, 1, 0];
  const J = 2;
  return [tt * 6 + J, n * 6 + J, ...desc.filter((r) => r !== J).map((r) => tt * 6 + r), ...desc.filter((r) => r !== J).map((r) => n * 6 + r), ...desc.map((r) => a * 6 + r), ...desc.map((r) => b * 6 + r)];
}
const INV_CANON = [0, 1, 2, 3].map(canonOrder);
const CANON = INV_CANON.map((order) => {
  const m = new Array<number>(24);
  order.forEach((c, i) => (m[c] = i));
  return m;
});

// ------------------------------------------------------------------ the observation layout (encode.py)
let size = 0;
const at = (n: number) => ((size += n), size - n);
const PHASE = at(4), STICK = at(1), DEALER = at(4), HAND = at(24), ALT_HANDS = at(72), UPCARD = at(24), TAKEN = at(1);
const BIDS1 = at(12), BIDS2 = at(12), TRUMP_REL = at(3), MAKER = at(4), ALONE = at(1), OUT = at(4), DISCARD = at(24);
const CUR_TRICK = at(96), CUR_LEADER = at(4), LED = at(4), HIST = at(4 * 104), PLAYED = at(96), UNSEEN = at(24), VOIDS = at(12);
const WON_US = at(6), WON_THEM = at(6), TRICK_NO = at(5);
/** The model's input size: everything before euchre-lab's later score features. */
export const OBS_DIM = size;

export const NUM_ACTIONS = 33;
const C_PASS = 24, C_ORDER = 25, C_ORDER_ALONE = 26, C_CALL = 27, C_CALL_ALONE = 30;
const PHASE_INDEX = { bid1: 0, bid2: 1, discard: 2, play: 3 } as const;

/** The upcard went to the Dealer's hand: ordered up in round one, and the Dealer not sitting out. */
const taken = (v: EuchreView) => v.maker !== null && v.trump === v.upcard[1] && v.sittingOut !== v.dealer;
const refSuit = (v: EuchreView): number => SN[v.trump ?? (v.upcard[1] as Suit)];

/** The active inputs (all binary) of `view` for the network, from the acting seat. */
export function encode(v: EuchreView): number[] {
  const seat = v.seat;
  const rel = (s: Seat) => (s - seat + 4) % 4;
  const ref = refSuit(v);
  const cn = CANON[ref]!;
  const phase = PHASE_INDEX[v.phase as keyof typeof PHASE_INDEX];
  if (phase === undefined) throw new Error(`no decision in phase ${v.phase}`);
  const idx: number[] = [PHASE + phase, STICK, DEALER + rel(v.dealer)];
  const hand = v.hand.map(cid);
  for (const c of hand) idx.push(HAND + cn[c]!);
  if (phase <= 1)
    frame(ref)
      .slice(1)
      .forEach((alt, k) => {
        for (const c of hand) idx.push(ALT_HANDS + 24 * k + CANON[alt]![c]!);
      });
  const up = cid(v.upcard);
  idx.push(UPCARD + cn[up]!);
  const tk = taken(v);
  if (tk) idx.push(TAKEN);
  for (const b of v.bids) {
    const r = rel(b.seat);
    if (b.round === 1) idx.push(BIDS1 + 3 * r + (b.action === 'pass' ? 0 : b.alone ? 2 : 1));
    else idx.push(BIDS2 + 3 * r + (b.action === 'pass' ? 0 : b.alone ? 2 : 1));
  }
  if (v.trump !== null) {
    idx.push(TRUMP_REL + Math.min(frame(SN[v.upcard[1] as Suit]).indexOf(SN[v.trump]), 2));
    idx.push(MAKER + rel(v.maker!));
    if (v.alone) idx.push(ALONE, OUT + rel(v.sittingOut!));
  }
  if (seat === v.dealer && v.discard) idx.push(DISCARD + cn[cid(v.discard)]!);

  const unseen = new Set<number>(Array.from({ length: 24 }, (_, i) => i));
  for (const c of hand) unseen.delete(c);
  if (!tk || seat === v.dealer || phase < 3) unseen.delete(up);
  if (seat === v.dealer && v.discard) unseen.delete(cid(v.discard));

  if (phase === 3) {
    const trump = v.trump!;
    for (const p of v.trick) {
      const c = cid(p.card);
      idx.push(CUR_TRICK + 24 * rel(p.seat) + cn[c]!, PLAYED + 24 * rel(p.seat) + cn[c]!);
      unseen.delete(c);
    }
    idx.push(CUR_LEADER + rel(v.leader));
    const fr = frame(ref);
    if (v.trick.length) idx.push(LED + fr.indexOf(SN[effectiveSuit(v.trick[0]!.card, trump)]));
    v.tricks.forEach((t, k) => {
      const base = HIST + 104 * k;
      idx.push(base + rel(t.leader), base + 100 + rel(t.winner));
      for (const p of t.plays) {
        const c = cid(p.card);
        idx.push(base + 4 + 24 * rel(p.seat) + cn[c]!, PLAYED + 24 * rel(p.seat) + cn[c]!);
        unseen.delete(c);
      }
    });
    for (const s of [0, 1, 2, 3] as Seat[]) {
      if (s === seat) continue;
      fr.forEach((eff, k) => {
        if (v.voids[s]!.includes(NS[eff]!)) idx.push(VOIDS + 4 * (rel(s) - 1) + k);
      });
    }
    const team = seat % 2;
    idx.push(WON_US + v.handTricks[team]!, WON_THEM + v.handTricks[1 - team]!, TRICK_NO + Math.min(v.tricks.length, 4));
  }
  for (const c of unseen) idx.push(UNSEEN + cn[c]!);
  return [...new Set(idx)].sort((a, b) => a - b);
}

/** Each legal action at `view`, with its canonical index. */
export function legalActions(v: EuchreView): { action: Action; canon: number }[] {
  const ref = refSuit(v);
  const cn = CANON[ref]!;
  switch (v.phase) {
    case 'bid1':
      return [
        { action: { type: 'pass' }, canon: C_PASS },
        { action: { type: 'orderUp', alone: false }, canon: C_ORDER },
        { action: { type: 'orderUp', alone: true }, canon: C_ORDER_ALONE },
      ];
    case 'bid2': {
      const out: { action: Action; canon: number }[] = v.seat === v.dealer ? [] : [{ action: { type: 'pass' }, canon: C_PASS }];
      const fr = frame(SN[v.upcard[1] as Suit]);
      for (let r = 0; r < 3; r++) {
        const suit = NS[fr[r + 1]!]!;
        out.push({ action: { type: 'call', suit, alone: false }, canon: C_CALL + r }, { action: { type: 'call', suit, alone: true }, canon: C_CALL_ALONE + r });
      }
      return out;
    }
    case 'discard':
      return v.hand.map((card) => ({ action: { type: 'discard', card }, canon: cn[cid(card)]! }));
    case 'play':
      return legalCardsFromView(v).map((card) => ({ action: { type: 'play', card }, canon: cn[cid(card)]! }));
    default:
      return [];
  }
}

/** The card a canonical index stands for at `view` (for tests and the lab). */
export const canonCard = (v: EuchreView, c: number): Card => cardOf(INV_CANON[refSuit(v)]![c]!);

// ------------------------------------------------------------------ the network (model.py)
export interface ElNet {
  readonly description: string;
  /** The trunk's features for active inputs `idx`. */
  features(idx: readonly number[]): Float32Array;
  /** Q(s, ·): the acting team's expected point differential for the hand, per canonical action. */
  points(f: Float32Array): Float32Array;
  /** P(result | s, a) over OUTCOMES, per canonical action (33 × 7, row-major). */
  outcomes(f: Float32Array): Float32Array;
}

/** The hand results the outcome head predicts, for the acting team. */
export const OUTCOMES = [-4, -2, -1, 0, 1, 2, 4] as const;

export function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

/** Read a network written by the export (`ELN1`, a JSON header, then each tensor as little-endian float16, or for
 *  format `i8` each matrix as int8 rows with a float16 scale a row). */
export function loadElNet(buf: ArrayBuffer | Uint8Array): ElNet {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'ELN1') throw new Error('not an ELN1 network');
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hlen))) as { format?: 'f16' | 'i8'; description: string; tensors: [string, number[]][]; config: { width: number; blocks: number; obs_dim: number } };
  let off = 8 + hlen;
  if (off % 2) off++;
  const t: Record<string, Float32Array> = {};
  const half = (n: number) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = halfToFloat(dv.getUint16(off + 2 * i, true));
    off += 2 * n;
    return a;
  };
  for (const [name, shape] of header.tensors) {
    const n = shape.reduce((a, b) => a * b, 1);
    if (header.format !== 'i8' || shape.length < 2) {
      t[name] = half(n);
      continue;
    }
    // Int8, a float16 scale a row (half the download; notebook 135, 137).
    const rows = shape[0]!, cols = n / rows;
    const scale = half(rows);
    const a = new Float32Array(n);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) a[r * cols + c] = dv.getInt8(off + r * cols + c) * scale[r]!;
    off += n + (n % 2);
    t[name] = a;
  }
  const { width: W, blocks: B, obs_dim: D } = header.config;
  if (D !== OBS_DIM) throw new Error(`the network reads ${D} inputs, the encoder writes ${OBS_DIM}`);
  // The input layer transposed, so a sparse input is a sum of rows.
  const inW = t['inp.weight']!;
  const inT = new Float32Array(D * W);
  for (let o = 0; o < W; o++) for (let i = 0; i < D; i++) inT[i * W + o] = inW[o * D + i]!;
  const g = (k: string) => t[k]!;
  const layerNorm = (x: Float32Array, gamma: Float32Array, beta: Float32Array, out: Float32Array) => {
    let m = 0;
    for (let i = 0; i < W; i++) m += x[i]!;
    m /= W;
    let v = 0;
    for (let i = 0; i < W; i++) v += (x[i]! - m) ** 2;
    const inv = 1 / Math.sqrt(v / W + 1e-5);
    for (let i = 0; i < W; i++) out[i] = (x[i]! - m) * inv * gamma[i]! + beta[i]!;
  };
  const linear = (w: Float32Array, b: Float32Array, x: Float32Array, rows: number, out: Float32Array) => {
    for (let o = 0; o < rows; o++) {
      let s = b[o]!;
      const base = o * W;
      for (let i = 0; i < W; i++) s += w[base + i]! * x[i]!;
      out[o] = s;
    }
  };
  const tmp = new Float32Array(W), h = new Float32Array(W), y = new Float32Array(W);
  return {
    description: header.description,
    features(idx) {
      const x = new Float32Array(g('inp.bias'));
      for (const i of idx) {
        if (i >= D) continue;
        const base = i * W;
        for (let o = 0; o < W; o++) x[o]! += inT[base + o]!;
      }
      for (let k = 0; k < B; k++) {
        const p = `blocks.${k}.`;
        layerNorm(x, g(p + 'norm.weight'), g(p + 'norm.bias'), tmp);
        linear(g(p + 'fc1.weight'), g(p + 'fc1.bias'), tmp, W, h);
        for (let i = 0; i < W; i++) if (h[i]! < 0) h[i] = 0;
        linear(g(p + 'fc2.weight'), g(p + 'fc2.bias'), h, W, y);
        for (let i = 0; i < W; i++) x[i]! += y[i]!;
      }
      const f = new Float32Array(W);
      layerNorm(x, g('norm.weight'), g('norm.bias'), f);
      for (let i = 0; i < W; i++) if (f[i]! < 0) f[i] = 0;
      return f;
    },
    points(f) {
      const q = new Float32Array(NUM_ACTIONS);
      linear(g('out.weight'), g('out.bias'), f, NUM_ACTIONS, q);
      return q;
    },
    outcomes(f) {
      const n = NUM_ACTIONS * OUTCOMES.length;
      const lo = new Float32Array(n);
      linear(g('outcome.weight'), g('outcome.bias'), f, n, lo);
      for (let a = 0; a < NUM_ACTIONS; a++) {
        const r = a * OUTCOMES.length;
        let m = -Infinity;
        for (let k = 0; k < OUTCOMES.length; k++) m = Math.max(m, lo[r + k]!);
        let z = 0;
        for (let k = 0; k < OUTCOMES.length; k++) z += lo[r + k] = Math.exp(lo[r + k]! - m);
        for (let k = 0; k < OUTCOMES.length; k++) lo[r + k]! /= z;
      }
      return lo;
    },
  };
}

// ------------------------------------------------------------------ playing to win the match (agents.py, ScoreAwareAgent)
/** euchre-lab's win table for stick-the-dealer: W[a][b][d], the expected match result (+1 win, −1 loss) at a–b, d = 1 if a's side deals next. */
export interface WinTable {
  shape: [number, number, number];
  stick: number[];
}
const TARGET = 10;
const FIT = [0.04, 0.155, 0.3, 0.01, 0.3, 0.155, 0.04];

/** The match's expected result (+1 a win, −1 a loss) for `v.seat`'s side if this hand ends `o` points to them (negative: to the other side). */
export function matchUtility(t: WinTable, v: EuchreView, o: number): number {
  const team = v.seat % 2;
  const dealNext = ((v.dealer + 1) % 4) % 2 === team;
  return lookup(t, v.score[team]! + Math.max(o, 0), v.score[1 - team]! + Math.max(-o, 0), dealNext);
}

function lookup(t: WinTable, us: number, them: number, dealNext: boolean): number {
  if (us >= TARGET) return 1;
  if (them >= TARGET) return -1;
  const [, B, D] = t.shape;
  return t.stick[(us * B + them) * D + (dealNext ? 1 : 0)]!;
}

/**
 * Each canonical action's value for winning the match: the win table's utility of each hand result, split into its
 * best linear fit (weighted by how often each result happens) and a remainder; the points head carries the line and
 * the outcome head only the remainder, so early in a match this is the points head's choice.
 */
export function matchValues(net: ElNet, f: Float32Array, v: EuchreView, table: WinTable): Float32Array {
  const team = v.seat % 2;
  const us = v.score[team]!, them = v.score[1 - team]!;
  const dealNext = ((v.dealer + 1) % 4) % 2 === team;
  const u = OUTCOMES.map((o) => lookup(table, us + Math.max(o, 0), them + Math.max(-o, 0), dealNext));
  const ws = FIT.reduce((a, b) => a + b, 0);
  const om = FIT.reduce((a, w, k) => a + w * OUTCOMES[k]!, 0) / ws;
  const um = FIT.reduce((a, w, k) => a + w * u[k]!, 0) / ws;
  const beta = FIT.reduce((a, w, k) => a + (u[k]! - um) * w * (OUTCOMES[k]! - om), 0) / FIT.reduce((a, w, k) => a + w * (OUTCOMES[k]! - om) ** 2, 0);
  const alpha = um - beta * om;
  const resid = u.map((x, k) => x - alpha - beta * OUTCOMES[k]!);
  const q = net.points(f);
  const p = net.outcomes(f);
  const out = new Float32Array(NUM_ACTIONS);
  for (let a = 0; a < NUM_ACTIONS; a++) {
    let s = alpha + beta * q[a]!;
    for (let k = 0; k < OUTCOMES.length; k++) s += p[a * OUTCOMES.length + k]! * resid[k]!;
    out[a] = s;
  }
  return out;
}

/** The legal actions, best first; ties to the lowest canonical index, as numpy's argmax. */
export function rankActions(v: EuchreView, values: Float32Array): { action: Action; canon: number; value: number }[] {
  return legalActions(v)
    .map(({ action, canon }) => ({ action, canon, value: values[canon]! }))
    .sort((a, b) => b.value - a.value || a.canon - b.canon);
}
