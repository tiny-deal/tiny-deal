// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { apply, facets, fromQuery, isBase, NONE, toQuery, type Column, type View } from './view';

interface R { id: string; kind: string; rating: number | null; sees: string | null }
const rows: R[] = [
  { id: 'a', kind: 'engine', rating: 10, sees: null },
  { id: 'b', kind: 'alloy', rating: 50, sees: null },
  { id: 'c', kind: 'engine', rating: null, sees: null },
  { id: 'd', kind: 'engine', rating: 30, sees: 'everything' },
];
const columns: Column<R>[] = [
  { key: 'id', label: 'Engine', value: (r) => r.id },
  { key: 'kind', label: 'Type', value: (r) => r.kind, filterable: true },
  { key: 'rating', label: 'Rating', value: (r) => r.rating, numeric: true },
  { key: 'sees', label: 'Sees', value: (r) => r.sees, filterable: true },
];
const BASE: View = { sort: { key: 'rating', dir: 'desc' }, filters: { sees: [NONE] }, group: null, q: '', columns: null };
const ids = (v: View) => apply(rows, columns, v, (r) => r.id).groups.map((g) => [g.key, g.rows.map((r) => r.id).join('')]);

describe('a Sigma-style view', () => {
  it('shows the base view: filtered, sorted, the unrated last', () => {
    expect(ids(BASE)).toEqual([[null, 'bac']]);
    expect(ids({ ...BASE, sort: { key: 'rating', dir: 'asc' } })).toEqual([[null, 'abc']]);
  });

  it('filters by values, searches, and groups', () => {
    expect(ids({ ...BASE, filters: { ...BASE.filters, kind: ['alloy'] } })).toEqual([[null, 'b']]);
    expect(ids({ ...BASE, filters: {}, group: 'kind' })).toEqual([['alloy', 'b'], ['engine', 'dac']]);
    expect(ids({ ...BASE, q: 'C' })).toEqual([[null, 'c']]);
    expect(facets(rows, columns[3]!)).toEqual([{ value: 'everything', n: 1 }, { value: NONE, n: 3 }]);
  });

  it('keeps the view in the address, and the base is the bare address', () => {
    expect(toQuery(BASE, BASE).toString()).toBe('');
    expect(isBase(BASE, BASE)).toBe(true);
    const v: View = { sort: { key: 'id', dir: 'asc' }, filters: { kind: ['alloy', 'engine'] }, group: 'kind', q: 'x', columns: ['id', 'rating'] };
    const q = toQuery(v, BASE);
    expect(q.get('f.sees')).toBe('*');
    expect(fromQuery(new URLSearchParams(q.toString()), BASE)).toEqual(v);
    expect(isBase(v, BASE)).toBe(false);
  });
});

describe('the pace off the line', () => {
  it('is a game every 3 s at 64 shards running, slower in proportion with fewer, and stops with the line empty', async () => {
    const { lineStep } = await import('./live');
    expect(lineStep(64)).toBe(3_000);
    expect(lineStep(128)).toBe(3_000);
    expect(lineStep(32)).toBe(6_000);
    expect(lineStep(1)).toBe(120_000);
    expect(lineStep(0)).toBeNull();
  });
});
