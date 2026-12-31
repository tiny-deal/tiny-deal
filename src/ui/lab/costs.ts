// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The costs dashboard's numbers (docs/lab-dashboard.md, Costs), as src/live/costs.ts makes them. Pure, but for the fetch.
 */

/** What the money goes on, in the order it stacks. A line's place is its colour (costs.css). */
export const COST_LINES = [
  ['domains', 'Domain names'],
  ['compute', 'Compute runs'],
  ['dns', 'DNS'],
  ['site', 'Site and storage'],
  ['lookups', 'Cost look-ups'],
] as const;
export type CostLine = (typeof COST_LINES)[number][0];

export interface CostMonth {
  /** `2026-12`. */
  month: string;
  /** Dollars. */
  lines: Record<CostLine, number>;
}

/** One payment for a domain name, and the term it is spread over. */
export interface DomainTerm {
  name: string;
  paid: number;
  from: string;
  to: string;
}

export interface Costs {
  at: string;
  /** Every month there is, the latest (so far) last. */
  months: CostMonth[];
  domains: DomainTerm[];
  /** This month's charges for services nobody has placed yet, the project's or another's on the account: not in any total. */
  unplaced: { service: string; amount: number }[];
}

/** What a month came to, over the lines asked for. */
export const totalOf = (m: CostMonth, lines: readonly CostLine[] = COST_LINES.map(([k]) => k)): number => lines.reduce((sum, k) => sum + m.lines[k], 0);

/** To the cent, and never a nothing that isn't one. */
export const money = (n: number): string => (n > 0 && n < 0.005 ? '<$0.01' : `$${n.toFixed(2)}`);

/** The bill is read once a week (the owner), since each look at it costs money. */
export const WEEK = 7 * 86_400_000;
const KEPT = 'tiny-deal:costs';

/** This browser's own copy: a deploy empties CloudFront's, and would have the bill read again. */
export function keptCosts(): Costs | null {
  try {
    return JSON.parse(localStorage.getItem(KEPT) ?? 'null') as Costs | null;
  } catch {
    return null;
  }
}
export const isDue = (costs: Costs | null, now: number): boolean => !costs || !(now - Date.parse(costs.at) < WEEK);

export async function fetchCosts(): Promise<Costs | null> {
  try {
    const r = await fetch('/lab/live/costs.json', { cache: 'no-store' });
    // A site without the function answers with the app's own page.
    if (!r.ok || !(r.headers.get('content-type') ?? '').includes('json')) return null;
    const costs = (await r.json()) as Costs;
    try {
      localStorage.setItem(KEPT, JSON.stringify(costs));
    } catch {
      /* no room, or none allowed: it is asked for again next time */
    }
    return costs;
  } catch {
    return null;
  }
}
