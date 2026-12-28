// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's match equity (docs/backlog.md, phase 8, step 6): a seat's chance of winning the match, a game to 100,
 * from the three totals. Built from observed deals: each is three seats' points, and every seat scores at least
 * nothing while the nine tricks score nine between them, so totals only climb and the table fills in one pass, from
 * the highest totals down (a deal small enough to stay in its own grid cell is read back on a second pass).
 *
 * The table is on a grid of `step` points, in the seat's own frame (me, the next seat, the one after), the next
 * deal's points drawn from the sample with the seats in either order (the deal's seat order matters little to a
 * whole match). A tie at the top over 100 is shared, as the league shares it.
 */
export interface MatchTable {
  step: number;
  /** Grid points a side: totals 0, step, 2·step, … below 100. */
  side: number;
  /** equity[(a * side + b) * side + c]: the chance that the seat on `a` wins. */
  equity: Float32Array;
}

/** A seat's share of a finished match at these totals (any at or over 100), or null if nobody has 100 yet. */
function settled(a: number, b: number, c: number): number | null {
  const top = Math.max(a, b, c);
  if (top < 100) return null;
  if (a < top) return 0;
  return 1 / ((b === top ? 1 : 0) + (c === top ? 1 : 0) + 1);
}

/**
 * Build the table from deals: `deals` is a flat list of points, three a deal (any seat order). `step` divides 100.
 * The chance of winning from (a, b, c) is the mean, over the sample, of the chance after that deal's points.
 */
export function buildMatchTable(deals: readonly number[], step = 4): MatchTable {
  const side = Math.ceil(100 / step);
  const equity = new Float32Array(side * side * side);
  const n = deals.length / 3;
  const table: MatchTable = { step, side, equity };
  // Every order of the three seats: in-frame samples (me, next, after).
  const samples: number[] = [];
  for (let k = 0; k < n; k++) {
    const x = deals[3 * k]!, y = deals[3 * k + 1]!, z = deals[3 * k + 2]!;
    samples.push(x, y, z, x, z, y, y, x, z, y, z, x, z, x, y, z, y, x);
  }
  const m = samples.length / 3;
  // From the highest totals down: a deal only adds, so what it reaches is already filled.
  for (let total = 3 * (side - 1); total >= 0; total--)
    for (let i = Math.min(side - 1, total); i >= 0; i--)
      for (let j = Math.min(side - 1, total - i); j >= 0; j--) {
        const k = total - i - j;
        if (k < 0 || k >= side) continue;
        const a = i * step, b = j * step, c = k * step;
        // A small deal can land back in this cell's own corner of the grid; a second pass reads the first's value.
        for (let pass = 0; pass < 2; pass++) {
          let sum = 0;
          for (let t = 0; t < m; t++) sum += equityAt(table, a + samples[3 * t]!, b + samples[3 * t + 1]!, c + samples[3 * t + 2]!);
          equity[(i * side + j) * side + k] = sum / m;
        }
      }
  return table;
}

/**
 * The chance that the seat on `a` wins from totals (a, b, c), the others the next seat and the one after: settled if
 * anyone has 100, else interpolated between grid points (trilinear). Totals off the grid's top are held to it.
 */
export function equityAt(t: MatchTable, a: number, b: number, c: number): number {
  const done = settled(a, b, c);
  if (done !== null) return done;
  const { step, side, equity } = t;
  const fa = Math.min(a / step, side - 1), fb = Math.min(b / step, side - 1), fc = Math.min(c / step, side - 1);
  const ia = Math.min(Math.floor(fa), side - 2), ib = Math.min(Math.floor(fb), side - 2), ic = Math.min(Math.floor(fc), side - 2);
  const da = fa - ia, db = fb - ib, dc = fc - ic;
  let v = 0;
  for (let x = 0; x < 2; x++)
    for (let y = 0; y < 2; y++)
      for (let z = 0; z < 2; z++) {
        const w = (x ? da : 1 - da) * (y ? db : 1 - db) * (z ? dc : 1 - dc);
        if (w > 0) v += w * equity[((ia + x) * side + (ib + y)) * side + (ic + z)]!;
      }
  return v;
}

/** A table written by scripts/lab/nn-match-table.mts (`NNM1`: a JSON header, padding to 4, the equities as float32). */
export function loadMatchTable(buf: ArrayBuffer | Uint8Array): MatchTable {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'NNM1') throw new Error('not an NNM1 table');
  const hlen = dv.getUint32(4, true);
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + hlen))) as { step: number; side: number };
  let off = 8 + hlen;
  while (off % 4) off++;
  const n = header.side ** 3;
  const equity = new Float32Array(n);
  for (let i = 0; i < n; i++) equity[i] = dv.getFloat32(off + 4 * i, true);
  return { step: header.step, side: header.side, equity };
}
