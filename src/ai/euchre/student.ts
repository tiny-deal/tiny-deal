// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A small network distilled from euchre-lab's (docs/notebook.md, entry 137): 859 inputs, two ReLU layers, the 33
 * actions' points. Trained in NumPy on the teacher's points-head values at 1.75 million positions of its own
 * self-play. A tenth of the teacher's download; the question is what that costs in matches.
 *
 * The file (`ELS1`): a JSON header of layer sizes, padding to 4, then each layer as float16 [out][in] weights and
 * float16 biases.
 */
import type { Action, EuchreView } from '../../engine/euchre';
import type { Rng } from '../../engine/rng';
import type { EuchreAgent } from './agent';
import { encode, halfToFloat, legalActions, rankActions } from './elnet';

export interface Student {
  points(active: readonly number[]): Float32Array;
}

export function loadStudent(buf: ArrayBuffer | Uint8Array): Student {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'ELS1') throw new Error('not an ELS1 network');
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hlen))) as { format: string; sizes: number[] };
  if (header.format !== 'f16') throw new Error(`ELS1 ${header.format}: only f16 is read`);
  let off = 8 + hlen;
  while (off % 4) off++;
  const half = (n: number) => {
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = halfToFloat(dv.getUint16(off + 2 * i, true));
    off += 2 * n;
    return a;
  };
  const { sizes } = header;
  const layers = sizes.slice(1).map((out, k) => ({ inp: sizes[k]!, out, w: half(out * sizes[k]!), b: half(out) }));
  // The first layer transposed, so a sparse input is a sum of rows.
  const first = layers[0]!;
  const firstT = new Float32Array(first.inp * first.out);
  for (let o = 0; o < first.out; o++) for (let i = 0; i < first.inp; i++) firstT[i * first.out + o] = first.w[o * first.inp + i]!;
  return {
    points(active) {
      let x = new Float32Array(first.b);
      for (const i of active) for (let o = 0; o < first.out; o++) x[o]! += firstT[i * first.out + o]!;
      for (let k = 1; k < layers.length; k++) {
        const { inp, out, w, b } = layers[k]!;
        for (let i = 0; i < inp; i++) if (x[i]! < 0) x[i] = 0;
        const y = new Float32Array(out);
        for (let o = 0; o < out; o++) {
          let s = b[o]!;
          for (let i = 0; i < inp; i++) s += w[o * inp + i]! * x[i]!;
          y[o] = s;
        }
        x = y;
      }
      return x;
    },
  };
}

/** The student as a player: the legal action with the most points, as elnet@1 plays the teacher's points head. */
export function studentAgent(name: string, student: () => Student): EuchreAgent {
  return {
    name,
    act(view: EuchreView, _rng: Rng): Action {
      if (view.phase === 'handOver' || view.phase === 'over') return { type: 'next' };
      const legal = legalActions(view);
      if (legal.length === 1) return legal[0]!.action;
      return rankActions(view, student().points(encode(view)))[0]!.action;
    },
  };
}
