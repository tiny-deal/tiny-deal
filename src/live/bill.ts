// SPDX-License-Identifier: AGPL-3.0-or-later
/** AWS's bill, read through its Cost Explorer (a cent a request), for src/live/costs.ts. */
import { CostExplorerClient, GetCostAndUsageCommand, type GetCostAndUsageCommandInput, type ResultByTime } from '@aws-sdk/client-cost-explorer';
import type { CostSource } from './costs';

export function awsBill(client = new CostExplorerClient({ region: 'us-east-1' })): CostSource {
  const read = async (input: Omit<GetCostAndUsageCommandInput, 'Metrics'>): Promise<ResultByTime[]> => {
    const out: ResultByTime[] = [];
    let NextPageToken: string | undefined;
    do {
      const page = await client.send(new GetCostAndUsageCommand({ ...input, Metrics: ['UnblendedCost'], NextPageToken }));
      out.push(...(page.ResultsByTime ?? []));
      NextPageToken = page.NextPageToken;
    } while (NextPageToken);
    return out;
  };
  const start = (t: ResultByTime) => t.TimePeriod?.Start ?? '';
  return {
    async bill(Start, End) {
      const months = await read({ TimePeriod: { Start, End }, Granularity: 'MONTHLY', GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }, { Type: 'DIMENSION', Key: 'USAGE_TYPE' }] });
      return months.flatMap((m) => (m.Groups ?? []).map((g) => ({ month: start(m).slice(0, 7), service: g.Keys?.[0] ?? '', type: g.Keys?.[1] ?? '', amount: Number(g.Metrics?.UnblendedCost?.Amount ?? 0) })));
    },
    async domainCharges(Start, End) {
      const days = await read({ TimePeriod: { Start, End }, Granularity: 'DAILY', Filter: { Dimensions: { Key: 'SERVICE', Values: ['Amazon Registrar'] } } });
      return days.map((d) => ({ day: start(d), amount: Number(d.Total?.UnblendedCost?.Amount ?? 0) })).filter((c) => c.amount > 0);
    },
  };
}
