// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' engine (docs/decisions/0016): the rules, the network and the search, written once in C++ (native/) and run
 * here as WebAssembly, so a phone can imagine several times more deals in the same beat. It decides nothing about
 * levels: a position goes in, each choice's expected points come out, and brain.ts makes a player of it.
 *
 * What a player has forgotten never reaches it: the position is written as that player remembers the hand.
 */
import { FULL_DECK, suitOf, type Card, type Suit } from '../../engine/cards';
import type { HeartsView, Seat } from '../../engine/hearts';
import { halfToFloat } from '../euchre/elnet';

const INDEX: ReadonlyMap<Card, number> = new Map(FULL_DECK.map((c, i) => [c, i]));
const SUIT_BIT: Record<Suit, number> = { S: 1, H: 2, D: 4, C: 8 };
const DIRECTIONS = ['left', 'right', 'across', 'hold'] as const;

interface Exports {
  readonly memory: WebAssembly.Memory;
  readonly position: () => number;
  readonly totals: () => number;
  readonly choices: () => number;
  readonly weights: (inputs: number, h1: number, h2: number) => number;
  readonly begin: () => number;
  readonly pass: (noise: number) => number;
  readonly imagine: (deals: number, exactTricks: number) => number;
}

/** What the player has let slip: cards it no longer knows were played, and suits it no longer knows a seat is out of. */
export interface Forgotten {
  card(card: Card): boolean;
  out(seat: Seat, suit: Suit): boolean;
}
const NOTHING: Forgotten = { card: () => false, out: () => false };

export interface HeartsEngine {
  /** Start on a decision; its choices are the cards it may play (or, passing, its hand). */
  begin(view: HeartsView, seed: number, forgotten?: Forgotten): readonly Card[];
  /** Imagine this many more deals, the last `exactTricks` tricks of a hand played out exactly; how many so far. */
  imagine(deals: number, exactTricks: number): number;
  /** Each choice's points this hand (fewer is better), on average over the deals so far. */
  points(): number[];
  /** The three to pass, the network's picks jittered by `noise` (0: its best). */
  pass(noise: number): Card[];
}

/** Lay a network's file (`HNT1`, see hnet.ts) out as the engine reads it: the first two layers by input, the last by card. */
function loadWeights(x: Exports, file: Uint8Array): void {
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (String.fromCharCode(...file.subarray(0, 4)) !== 'HNT1') throw new Error('not an HNT1 network');
  const header = dv.getUint32(4, true);
  const { sizes } = JSON.parse(new TextDecoder().decode(file.subarray(8, 8 + header))) as { sizes: number[] };
  const [inputs, h1, h2, out] = sizes as [number, number, number, number];
  if (sizes.length !== 4 || out < 52) throw new Error(`the engine wants two hidden layers and 52 cards out, not ${sizes.join('-')}`);
  const at = x.weights(inputs, h1, h2);
  if (at === 0) throw new Error(`the network is too big for the engine: ${sizes.join('-')}`);
  const m = new Float32Array(x.memory.buffer, at);
  let off = 8 + header;
  while (off % 4) off++;
  const next = () => {
    const v = halfToFloat(dv.getUint16(off, true));
    off += 2;
    return v;
  };
  let to = 0;
  const layer = (rows: number, cols: number, byInput: boolean, keep = rows) => {
    for (let r = 0; r < rows; r++)
      for (let c = 0; c < cols; c++) {
        const v = next();
        if (r < keep) m[to + (byInput ? c * rows + r : r * cols + c)] = v;
      }
    to += keep * cols;
    for (let r = 0; r < rows; r++) {
      const v = next();
      if (r < keep) m[to + r] = v;
    }
    to += keep;
  };
  layer(h1, inputs, true);
  layer(h2, h1, true);
  layer(out, h2, false, 52);
}

/** Write the position where the engine reads it: native/app.cc, `in`, field by field. */
function writePosition(x: Exports, view: HeartsView, seed: number, forgotten: Forgotten): void {
  const at = x.position();
  const b = new Uint8Array(x.memory.buffer, at, 248);
  const dv = new DataView(x.memory.buffer, at, 248);
  const WHERE = 13;
  const TAKER = 65;
  const SENT = 117;
  const RECEIVED = 169;
  const OUT_OF = 221;
  b.fill(0);
  b.fill(255, WHERE, SENT);
  b[0] = view.seat;
  b[1] = view.phase === 'pass' ? 1 : 0;
  b[2] = DIRECTIONS.indexOf(view.direction);
  b[3] = view.rules.jack ? 1 : 0;
  b[4] = view.rules.to;
  b[5] = view.leader;
  b[6] = view.trick.length;
  view.trick.forEach((p, i) => (b[7 + i] = INDEX.get(p.card)!));
  b[11] = view.tricks.length;
  b[12] = view.heartsBroken ? 1 : 0;
  for (const c of view.hand) b[WHERE + INDEX.get(c)!] = 4;
  const showOut = (plays: HeartsView['trick'], now: boolean) => {
    const led = plays[0] ? suitOf(plays[0].card) : null;
    for (const p of plays) if (led && suitOf(p.card) !== led && (now || !forgotten.out(p.seat, led))) b[OUT_OF + p.seat]! |= SUIT_BIT[led];
  };
  for (const [i, t] of view.tricks.entries()) {
    const fresh = i === view.tricks.length - 1; // The trick just gathered is still in mind.
    for (const p of t.plays) {
      if (!fresh && p.seat !== view.seat && forgotten.card(p.card)) continue;
      b[WHERE + INDEX.get(p.card)!] = p.seat;
      b[TAKER + INDEX.get(p.card)!] = t.winner;
    }
    showOut(t.plays, fresh);
  }
  for (const p of view.trick) b[WHERE + INDEX.get(p.card)!] = p.seat;
  showOut(view.trick, true);
  for (const c of view.sent) b[SENT + INDEX.get(c)!] = 1;
  for (const c of view.received) b[RECEIVED + INDEX.get(c)!] = 1;
  view.score.forEach((s, i) => dv.setInt32(228 + 4 * i, s, true));
  dv.setUint32(244, seed >>> 0, true);
}

/** The engine, from its program and its network (both files of the site; from the repository in Node). */
export async function loadHeartsEngine(program: BufferSource, network: Uint8Array): Promise<HeartsEngine> {
  const { instance } = await WebAssembly.instantiate(program, {});
  return engineOf(instance, network);
}

/** The same at once, for Node (a browser refuses it on the page's own thread). */
export const heartsEngineNow = (program: BufferSource, network: Uint8Array): HeartsEngine => engineOf(new WebAssembly.Instance(new WebAssembly.Module(program), {}), network);

function engineOf(instance: WebAssembly.Instance, network: Uint8Array): HeartsEngine {
  const x = instance.exports as unknown as Exports;
  loadWeights(x, network);
  let cards: Card[] = [];
  let judged = 0;
  return {
    begin(view, seed, forgotten = NOTHING) {
      writePosition(x, view, seed, forgotten);
      const n = x.begin();
      cards = [...new Int32Array(x.memory.buffer, x.choices(), n)].map((i) => FULL_DECK[i]!);
      judged = 0;
      return cards;
    },
    imagine: (deals, exactTricks) => (judged = x.imagine(deals, exactTricks)),
    points: () => [...new Float32Array(x.memory.buffer, x.totals(), cards.length)].map((t) => t / judged),
    pass(noise) {
      const three = x.pass(noise);
      return [0, 6, 12].map((shift) => FULL_DECK[(three >> shift) & 63]!);
    },
  };
}
