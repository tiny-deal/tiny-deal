// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Reports tab's reports (docs/lab-dashboard.md, Reports): a run's results
 * written up as blocks, published beside the digest as /lab/reports/<id>.json
 * with their list in /lab/reports/index.json (scripts/lab/reports.mts), and a
 * report's game books beside it in /lab/reports/<id>/ (GameBook.tsx). Every
 * field is one the privacy check allows (src/ui/lab/privacy.ts, REPORT_SHAPE).
 */
import type { BookEntry } from './GameBook';

export interface ReportSummary {
  id: string;
  run: string;
  title: string;
  at: string;
  status: string;
  entry: number | null;
  summary: string;
}

export type Cell = string | number | boolean | null;

export interface Block {
  kind: 'text' | 'prediction' | 'kpis' | 'table' | 'heatmap' | 'scatter' | 'forest' | 'lines' | 'books';
  id?: string;
  title?: string;
  text?: string;
  note?: string;
  verdict?: string;
  kpis?: { label: string; value: string; sub?: string }[];
  columns?: { key: string; label: string; num?: boolean; mono?: boolean; title?: string }[];
  rows?: Record<string, Cell>[];
  rowLabels?: string[];
  colLabels?: string[];
  cells?: (number | null)[][];
  cellText?: string[][];
  scale?: { min: number; mid: number; max: number; low?: string; high?: string };
  points?: { label: string; x: number; y: number; lo?: number; hi?: number; group?: string; on?: boolean }[];
  x?: { label: string; log?: boolean; unit?: string };
  y?: { label: string; unit?: string };
  items?: { label: string; value: number; lo: number; hi: number; group?: string; sub?: string }[];
  /** lines: each series' points (xs, values) and band (lo, hi); xLabels name the ticks at 1, 2, …; ref: 'diagonal' or a y value as text */
  series?: { label: string; group?: string; xs: number[]; values: (number | null)[]; lo?: (number | null)[]; hi?: (number | null)[]; dash?: boolean }[];
  xLabels?: string[];
  ref?: string;
  zero?: number;
  unit?: string;
  /** books: the games a report opens up (GameBook.tsx), each a gzipped file in a folder named for the report */
  books?: BookEntry[];
}

export interface Report extends ReportSummary {
  blocks: Block[];
}

const url = (path: string) => `${import.meta.env.BASE_URL}lab/reports/${path}`;

async function get<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(url(path), { cache: 'no-cache' });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const fetchReports = () => get<{ at: string; reports: ReportSummary[] }>('index.json');
export const fetchReport = (id: string) => (/^[\w.-]+$/.test(id) ? get<Report>(`${id}.json`) : Promise.resolve(null));

/** A cell's value to sort by: its leading number if it has one ("+17 [+11, +24]", "2.3 ms", "×37"), else its text. */
export function sortKey(c: Cell): number | string {
  if (typeof c === 'number') return c;
  if (typeof c === 'boolean') return c ? 1 : 0;
  if (c === null) return '';
  const m = /^[×x]?\s*([+−-]?\d[\d,]*(?:\.\d+)?)\s*(ms|s)?\b/.exec(c.trim());
  if (!m) return c.toLowerCase();
  const n = Number(m[1]!.replace(/,/g, '').replace('−', '-'));
  return m[2] === 's' ? n * 1000 : n;
}

/** Where `v` sits on a diverging scale, -1 (low) to 1 (high), 0 at the middle. */
export function diverge(v: number, s: { min: number; mid: number; max: number }): number {
  if (v >= s.mid) return s.max === s.mid ? 0 : Math.min(1, (v - s.mid) / (s.max - s.mid));
  return s.min === s.mid ? 0 : -Math.min(1, (s.mid - v) / (s.mid - s.min));
}
