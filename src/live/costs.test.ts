// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { costProblems } from '../ui/lab/privacy';
import { totalOf } from '../ui/lab/costs';
import { costsNow, costsOf, termsOf, type BillRow, type DomainCharge } from './costs';

// Made-up amounts: the real ones are never in the repository.
const NOW = Date.parse('2026-12-31T15:00:00Z');
const row = (month: string, service: string, amount: number, type = 'x'): BillRow => ({ month, service, type, amount });
const NET: DomainCharge = { day: '2026-10-17', amount: 365 };
const COM: DomainCharge = { day: '2026-10-26', amount: 730 };
const line = (bill: BillRow[], charges: DomainCharge[] = [], now = NOW) => Object.fromEntries(costsOf(bill, charges, now).months.map((m) => [m.month, m.lines]));

describe('the costs', () => {
  it('spreads a domain name over its year, a day at a time, as far as today', () => {
    const by = line([], [NET, COM]);
    // A dollar a day from 17 October, and two more from the 26th.
    expect([by['2026-09']!.domains, by['2026-10']!.domains, by['2026-11']!.domains, by['2026-12']!.domains]).toEqual([0, 15 + 12, 90, 93]);
    expect(line([], [NET], Date.parse('2026-12-10T12:00:00Z'))['2026-12']!.domains).toBe(10);
    const whole = costsOf([], [NET], Date.parse('2027-10-31T12:00:00Z')).months.reduce((a, m) => a + totalOf(m), 0);
    expect(whole).toBeCloseTo(365, 2);
  });

  it('gives early renewals to the names in turn, and another project’s name to nobody', () => {
    const terms = termsOf([NET, COM, { day: '2027-09-02', amount: 1 }, { day: '2027-09-11', amount: 2 }, { day: '2027-01-15', amount: 9 }]);
    expect(terms.map((t) => [t.name, t.from, t.to])).toEqual([
      ['tiny-deal.net', '2026-10-17', '2027-10-17'],
      ['tiny-deal.com', '2026-10-26', '2027-10-26'],
      ['tiny-deal.net', '2027-10-17', '2028-10-17'],
      ['tiny-deal.com', '2027-10-26', '2028-10-26'],
    ]);
  });

  it('counts only the project’s part of a shared account', () => {
    const by = line([
      row('2026-09', 'Amazon Route 53', 0.5, 'HostedZone'),
      row('2026-09', 'Amazon Route 53', 0.1, 'DNS-Queries'),
      row('2026-12', 'Amazon Route 53', 1.5, 'HostedZone'),
      row('2026-12', 'Amazon Route 53', 0.25, 'DNS-Queries'),
      row('2026-12', 'AWS Amplify', 40),
      row('2026-12', 'Amazon Registrar', 50),
      row('2026-12', 'Amazon Simple Storage Service', 3),
      row('2026-12', 'AWS Cost Explorer', 2, 'USE1-APIRequest'),
      row('2026-12', 'Tax', 1, 'USE1-APIRequest'),
      row('2026-12', 'EC2 - Other', 7),
    ]);
    expect(by['2026-09']!.dns).toBe(0);
    expect(by['2026-12']).toEqual({ domains: 0, compute: 7, dns: 1.25, site: 3, lookups: 3 });
  });

  it('names a service nobody has placed, and leaves it out of the total', () => {
    const costs = costsOf([row('2026-12', 'AWS Something New', 5), row('2026-12', 'AWS Tiny', 0.001)], [], NOW);
    expect(costs.unplaced).toEqual([{ service: 'AWS Something New', amount: 5 }]);
    expect(totalOf(costs.months.at(-1)!)).toBe(0);
  });

  it('starts when the project did, and shows a year and this month after that', () => {
    expect(costsOf([], [], NOW).months.map((m) => m.month)).toEqual(['2026-09', '2026-10', '2026-11', '2026-12']);
    const later = costsOf([], [], Date.parse('2028-03-05T00:00:00Z')).months;
    expect([later.length, later[0]!.month]).toEqual([13, '2027-03']);
  });

  it('reads the bill once for everybody who asks within hours, and again after a failure', async () => {
    let asked = 0;
    let broken = true;
    const ask = costsNow({
      bill: async () => {
        asked++;
        if (broken) throw new Error('no');
        return [];
      },
      domainCharges: async () => [NET],
    });
    await expect(ask(NOW)).rejects.toThrow('no');
    broken = false;
    const costs = await ask(NOW);
    await ask(NOW + 3_600_000);
    expect(asked).toBe(2);
    expect(costProblems(costs)).toEqual([]);
    expect(costProblems({ ...costs, account: 'x' })).not.toEqual([]);
  });
});
