// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A small logistic regression, for the evaluation lab's fitted evaluators:
 * named features in, the chance that `me` wins out. Plain gradient descent
 * on standardised features with a little L2, which is ample for a few dozen
 * features and tens of thousands of positions.
 */
export interface Model {
  names: string[];
  mean: number[];
  scale: number[];
  weights: number[];
  bias: number;
}

export function fit(rows: readonly Record<string, number>[], wins: readonly number[], { epochs = 400, rate = 0.5, l2 = 1e-3 } = {}): Model {
  const names = [...new Set(rows.flatMap((r) => Object.keys(r)))].sort();
  const x = rows.map((r) => names.map((n) => r[n] ?? 0));
  const mean = names.map((_, j) => x.reduce((s, r) => s + r[j]!, 0) / x.length);
  const scale = names.map((_, j) => Math.sqrt(x.reduce((s, r) => s + (r[j]! - mean[j]!) ** 2, 0) / x.length) || 1);
  const z = x.map((r) => r.map((v, j) => (v - mean[j]!) / scale[j]!));
  const w = names.map(() => 0);
  let b = 0;
  for (let e = 0; e < epochs; e++) {
    const gw = names.map(() => 0);
    let gb = 0;
    for (let i = 0; i < z.length; i++) {
      const p = 1 / (1 + Math.exp(-(b + z[i]!.reduce((s, v, j) => s + v * w[j]!, 0))));
      const d = p - wins[i]!;
      gb += d;
      for (let j = 0; j < w.length; j++) gw[j]! += d * z[i]![j]!;
    }
    b -= (rate * gb) / z.length;
    for (let j = 0; j < w.length; j++) w[j]! -= rate * (gw[j]! / z.length + l2 * w[j]!);
  }
  return { names, mean, scale, weights: w, bias: b };
}

/** The model's log-odds that `me` wins, for one position's features. */
export function score(m: Model, row: Record<string, number>): number {
  return m.bias + m.names.reduce((s, n, j) => s + (((row[n] ?? 0) - m.mean[j]!) / m.scale[j]!) * m.weights[j]!, 0);
}

/** The weights on the original scale (per unit of each feature), for reading. */
export function readable(m: Model): Record<string, number> {
  return Object.fromEntries(m.names.map((n, j) => [n, m.weights[j]! / m.scale[j]!]));
}
