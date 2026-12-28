// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A table's view, in the manner of Sigma's (the owner's taste, 2026-10-10):
 * sort, filter by any column's values, search, group, show or hide columns,
 * and always one step back to the base view. The view lives in the address,
 * so a view can be kept or shared as a link, and Reset is the bare address.
 * Pure: the page only renders what `apply` returns.
 */

export type Cell = string | number | null;

export interface Column<R> {
  key: string;
  label: string;
  value(row: R): Cell;
  /** What the filter menu lists and matches; the cell's value, as text, by default. */
  facet?(row: R): string;
  numeric?: boolean;
  /** Hidden in the base view; shown from the Columns menu. */
  hidden?: boolean;
  /** Offered in the filter and group menus. */
  filterable?: boolean;
}

export interface View {
  sort: { key: string; dir: 'asc' | 'desc' };
  /** Per column, the values kept; a column not here is unfiltered. */
  filters: Record<string, readonly string[]>;
  group: string | null;
  q: string;
  /** Columns shown, when they differ from the base. */
  columns: readonly string[] | null;
}

export const NONE = '—';

export const facetOf = <R,>(c: Column<R>, r: R): string => {
  if (c.facet) return c.facet(r);
  const v = c.value(r);
  return v === null || v === '' ? NONE : String(v);
};

/** Each value a column takes, with how many rows take it, in the order the column sorts. */
export function facets<R>(rows: readonly R[], c: Column<R>): { value: string; n: number }[] {
  const n = new Map<string, number>();
  for (const r of rows) n.set(facetOf(c, r), (n.get(facetOf(c, r)) ?? 0) + 1);
  return [...n].map(([value, k]) => ({ value, n: k })).sort((a, b) => (a.value === NONE ? 1 : b.value === NONE ? -1 : a.value.localeCompare(b.value, 'en', { numeric: true })));
}

function compare(a: Cell, b: Cell, dir: 'asc' | 'desc'): number {
  // Empty cells sit at the bottom whichever way a column sorts.
  if (a === null || a === '') return b === null || b === '' ? 0 : 1;
  if (b === null || b === '') return -1;
  const d = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'en', { numeric: true });
  return dir === 'asc' ? d : -d;
}

export interface Group<R> {
  key: string | null;
  rows: R[];
}

/** The rows a view shows: searched, filtered, sorted, then grouped (groups in the column's order). */
export function apply<R>(rows: readonly R[], columns: readonly Column<R>[], view: View, text: (r: R) => string): { groups: Group<R>[]; shown: number } {
  const byKey = new Map(columns.map((c) => [c.key, c]));
  const q = view.q.trim().toLowerCase();
  const kept = rows.filter((r) => {
    if (q && !text(r).toLowerCase().includes(q)) return false;
    for (const [key, values] of Object.entries(view.filters)) {
      const c = byKey.get(key);
      if (c && !values.includes(facetOf(c, r))) return false;
    }
    return true;
  });
  const sortBy = byKey.get(view.sort.key);
  if (sortBy) kept.sort((a, b) => compare(sortBy.value(a), sortBy.value(b), view.sort.dir));
  const groupBy = view.group ? byKey.get(view.group) : undefined;
  if (!groupBy) return { groups: [{ key: null, rows: kept }], shown: kept.length };
  const groups = new Map<string, R[]>();
  for (const value of facets(kept, groupBy).map((f) => f.value)) groups.set(value, []);
  for (const r of kept) groups.get(facetOf(groupBy, r))!.push(r);
  return { groups: [...groups].map(([key, rs]) => ({ key, rows: rs })), shown: kept.length };
}

// ------------------------------------------------------------------ the view in the address

/** The view as query parameters, only where it differs from the base; the base is no parameters at all. */
export function toQuery(view: View, base: View): URLSearchParams {
  const p = new URLSearchParams();
  if (view.sort.key !== base.sort.key || view.sort.dir !== base.sort.dir) p.set('sort', `${view.sort.dir === 'desc' ? '-' : ''}${view.sort.key}`);
  if (view.group !== base.group) p.set('group', view.group ?? '');
  if (view.q) p.set('q', view.q);
  const keys = new Set([...Object.keys(view.filters), ...Object.keys(base.filters)]);
  for (const k of [...keys].sort()) {
    const v = view.filters[k], b = base.filters[k];
    if (v === undefined) p.set(`f.${k}`, '*');
    else if (b === undefined || v.join('\u0001') !== b.join('\u0001')) p.set(`f.${k}`, v.join('|'));
  }
  if (view.columns) p.set('cols', view.columns.join(','));
  return p;
}

export function fromQuery(p: URLSearchParams, base: View): View {
  const sort = p.get('sort');
  const filters: Record<string, readonly string[]> = { ...base.filters };
  for (const [k, v] of p) {
    if (!k.startsWith('f.')) continue;
    if (v === '*') delete filters[k.slice(2)];
    else filters[k.slice(2)] = v === '' ? [] : v.split('|');
  }
  return {
    sort: sort ? { key: sort.replace(/^-/, ''), dir: sort.startsWith('-') ? 'desc' : 'asc' } : base.sort,
    filters,
    group: p.has('group') ? p.get('group') || null : base.group,
    q: p.get('q') ?? '',
    columns: p.get('cols')?.split(',').filter(Boolean) ?? null,
  };
}

export const isBase = (view: View, base: View) => toQuery(view, base).toString() === '';
