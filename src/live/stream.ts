// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Following a DynamoDB stream by hand: what changed in a table over the last day, then what has changed since. Read
 * only when somebody has `/live` open, so nothing runs when nobody is looking. The streams hold keys and nothing else
 * (infra/rooms.yaml).
 */
import { DescribeStreamCommand, GetRecordsCommand, GetShardIteratorCommand, type DynamoDBStreamsClient } from '@aws-sdk/client-dynamodb-streams';
import type { Change } from './feed';

/** A shard still being written to never says it has ended: this many empty pages in a row, and it has nothing more for now. */
const EMPTY = 3;

export function follow(client: Pick<DynamoDBStreamsClient, 'send'>, arn: string): () => Promise<Change[]> {
  /** Where each shard has been read to: null once a finished shard is read through. */
  const at = new Map<string, string | null>();

  async function shards(): Promise<string[]> {
    const ids: string[] = [];
    let from: string | undefined;
    do {
      const out = await client.send(new DescribeStreamCommand({ StreamArn: arn, ...(from ? { ExclusiveStartShardId: from } : {}) }));
      ids.push(...(out.StreamDescription?.Shards ?? []).flatMap((s) => (s.ShardId ? [s.ShardId] : [])));
      from = out.StreamDescription?.LastEvaluatedShardId;
    } while (from);
    return ids;
  }

  async function read(shard: string): Promise<Change[]> {
    const out: Change[] = [];
    let next = at.get(shard);
    if (next === undefined) next = (await client.send(new GetShardIteratorCommand({ StreamArn: arn, ShardId: shard, ShardIteratorType: 'TRIM_HORIZON' }))).ShardIterator ?? null;
    for (let empty = 0; next && empty < EMPTY; ) {
      const page: { Records?: { eventName?: string; dynamodb?: { Keys?: Record<string, { S?: string }>; ApproximateCreationDateTime?: Date } }[]; NextShardIterator?: string } = await client.send(new GetRecordsCommand({ ShardIterator: next }));
      for (const r of page.Records ?? []) out.push({ pk: r.dynamodb?.Keys?.pk?.S ?? '', sk: r.dynamodb?.Keys?.sk?.S ?? '', at: r.dynamodb?.ApproximateCreationDateTime?.getTime() ?? 0, gone: r.eventName === 'REMOVE' });
      empty = page.Records?.length ? 0 : empty + 1;
      next = page.NextShardIterator ?? null;
    }
    // Only now: a page that failed is read again, with everything before it.
    at.set(shard, next);
    return out;
  }

  return async () => {
    const now = await shards();
    for (const s of at.keys()) if (!now.includes(s)) at.delete(s);
    const pages = await Promise.all(
      now
        .filter((s) => at.get(s) !== null)
        .map(async (s) => {
          try {
            return await read(s);
          } catch (err) {
            // A place kept too long (15 minutes) or read past the day: that shard again from its start.
            if (!['ExpiredIteratorException', 'TrimmedDataAccessException'].includes((err as { name?: string }).name ?? '')) throw err;
            at.delete(s);
            return read(s);
          }
        }),
    );
    return pages.flat();
  };
}
