// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The costs dashboard's numbers (docs/lab-dashboard.md, Costs; ADR 0022): what the project costs a month, from AWS's own
 * bill, made when the page asks. The bill is the whole account's, and other projects share the account, so this is where
 * the project's part is told from the rest. No amount is ever in the repository.
 */
import { costProblems } from '../ui/lab/privacy';
import type { CostLine, CostMonth, Costs, DomainTerm } from '../ui/lab/costs';

/** One line of the bill: a month, a service, a kind of use, and dollars. */
export interface BillRow {
  month: string;
  service: string;
  type: string;
  amount: number;
}
/** What was paid for domain names on one day, whichever they were: the bill doesn't name them. */
export interface DomainCharge {
  day: string;
  amount: number;
}
export interface CostSource {
  bill(from: string, to: string): Promise<BillRow[]>;
  domainCharges(from: string, to: string): Promise<DomainCharge[]>;
}

/** The site's stack was made on 2026-09-13. */
const BEGAN = '2026-09-01';
/** The project's names, by the day each was registered, which is public. A term is a year from that day. */
const DOMAINS = [
  { name: 'tiny-deal.net', registered: '2026-10-17' },
  { name: 'tiny-deal.com', registered: '2026-10-26' },
];
/** AWS renews a name up to this long before its term ends. */
const RENEWS_EARLY = 60;
/** AWS's list price for a zone (a domain's DNS records) a month. Each of the names above has one. */
const ZONE = 0.5;

/** Services that are the project's, whole. What the account's other projects spend on these is under a cent a month. */
const OURS: Record<string, CostLine> = {
  'Amazon Elastic Compute Cloud - Compute': 'compute',
  'EC2 - Other': 'compute',
  'Amazon Virtual Private Cloud': 'compute',
  'AWS Batch': 'compute',
  'Amazon Simple Storage Service': 'site',
  'Amazon CloudFront': 'site',
  'AWS Lambda': 'site',
  'Amazon DynamoDB': 'site',
  'AWS AppSync': 'site',
  AmazonCloudWatch: 'site',
  'Amazon Simple Notification Service': 'site',
  'AWS Cost Explorer': 'lookups',
};
/** Placed already: counted another way (names, tax), or another project's. */
const NOT_OURS = new Set(['Amazon Registrar', 'Tax', 'AWS Amplify', 'Amazon API Gateway']);

const DAY = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayOf = (t: number) => new Date(t).toISOString().slice(0, 10);
const nextYear = (day: string) => `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
const monthAfter = (month: string, n = 1): string => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/**
 * The term each payment bought: of the names not yet paid for, the one whose anniversary is next, if it is near. A payment
 * near none is for another project's name.
 */
export function termsOf(charges: readonly DomainCharge[]): DomainTerm[] {
  const terms: DomainTerm[] = [];
  for (const c of [...charges].sort((a, b) => a.day.localeCompare(b.day))) {
    const term = nextTerm(c, terms);
    if (term) terms.push(term);
  }
  return terms;
}
function nextTerm({ day, amount }: DomainCharge, paid: readonly DomainTerm[]): DomainTerm | undefined {
  const near = DOMAINS.flatMap(({ name, registered }) => {
    let from = registered;
    // A day's grace: the bill may put a payment on the day after.
    while (at(from) < at(day) - DAY) from = nextYear(from);
    return at(from) - at(day) <= RENEWS_EARLY * DAY && !paid.some((t) => t.name === name && t.from === from) ? [{ name, paid: amount, from, to: nextYear(from) }] : [];
  });
  return near.sort((a, b) => a.from.localeCompare(b.from))[0];
}

/** The part of a term that falls in a month, by the day, as far as today. */
function share(term: DomainTerm, month: string, today: string): number {
  const from = Math.max(at(term.from), at(`${month}-01`));
  const to = Math.min(at(term.to), at(`${monthAfter(month)}-01`), at(today) + DAY);
  return (term.paid * Math.max(0, to - from)) / (at(term.to) - at(term.from));
}

const cents = (n: number) => Number(n.toFixed(4));

export function costsOf(bill: readonly BillRow[], charges: readonly DomainCharge[], now: number): Costs {
  const today = dayOf(now);
  const domains = termsOf(charges);
  const months: CostMonth[] = [];
  for (let month = firstMonth(now); month <= today.slice(0, 7); month = monthAfter(month)) {
    const lines: CostMonth['lines'] = { domains: 0, compute: 0, dns: 0, site: 0, lookups: 0 };
    let zones = 0;
    for (const r of bill) {
      if (r.month !== month) continue;
      const line = OURS[r.service];
      if (line) lines[line] += r.amount;
      else if (r.service === 'Tax' && r.type.endsWith('APIRequest')) lines.lookups += r.amount;
      else if (r.service === 'Amazon Route 53') {
        if (r.type.endsWith('HostedZone')) zones += r.amount;
        else lines.dns += r.amount;
      }
    }
    // Another project has a zone too: the project's part is never more than its own names', and nothing before it had one.
    const names = DOMAINS.filter((d) => d.registered.slice(0, 7) <= month).length;
    lines.dns = names ? lines.dns + Math.min(zones, ZONE * names) : 0;
    lines.domains = domains.reduce((sum, d) => sum + share(d, month, today), 0);
    for (const k of Object.keys(lines) as CostLine[]) lines[k] = cents(lines[k]);
    months.push({ month, lines });
  }
  const unplaced = new Map<string, number>();
  for (const r of bill) {
    if (r.month === today.slice(0, 7) && !OURS[r.service] && !NOT_OURS.has(r.service) && r.service !== 'Amazon Route 53') unplaced.set(r.service, (unplaced.get(r.service) ?? 0) + r.amount);
  }
  return { at: new Date(now).toISOString(), months, domains, unplaced: [...unplaced].filter(([, a]) => a >= 0.01).map(([service, amount]) => ({ service, amount: cents(amount) })) };
}

/** The Cost Explorer goes back about 14 months: a year of months, and this one. */
function firstMonth(now: number): string {
  const year = monthAfter(dayOf(now).slice(0, 7), -12);
  return year > BEGAN.slice(0, 7) ? year : BEGAN.slice(0, 7);
}

/** A look costs two requests, a cent each. AWS brings the bill up to date about once a day. */
const FRESH_MS = 6 * 60 * 60_000;

export function costsNow(source: CostSource): (now: number) => Promise<Costs> {
  let latest: { at: number; costs: Promise<Costs> } | null = null;
  const make = async (now: number): Promise<Costs> => {
    const to = dayOf(now + DAY);
    // A payment can be two months older than its term, so it is looked for a month further back.
    const since = `${monthAfter(firstMonth(now), -1)}-01`;
    const [bill, charges] = await Promise.all([source.bill(`${firstMonth(now)}-01`, to), source.domainCharges(since > BEGAN ? since : BEGAN, to)]);
    const costs = costsOf(bill, charges, now);
    const problems = costProblems(costs);
    if (problems.length) throw new Error(`costs refused: ${problems.slice(0, 5).join('; ')}`);
    return costs;
  };
  return (now) => {
    if (!latest || now - latest.at >= FRESH_MS) {
      const made = { at: now, costs: make(now) };
      latest = made;
      made.costs.catch(() => {
        if (latest === made) latest = null;
      });
    }
    return latest.costs;
  };
}
