// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The records store on DynamoDB. Every storage decision lives here, the same
 * way `dynamo.ts` holds the rooms table's.
 *
 * Two kinds of item, in their *own* partitions rather than sharing a room's
 * (records outlive rooms; the rooms table's six-hour TTL must never reach
 * them):
 *
 *   pk = rec#<id>          sk = v            the record, whole
 *   pk = player#<hash>     sk = rec#<id>     "this player has this record"
 *
 * No GSI: a GSI would spend part of the always-free tier's 25 RCU / 25 WCU on
 * a second index of the same data, and deletion (records.md rule 3) is the
 * only thing that ever needs "every record for this player" — one `Query` on
 * the player partition already answers it. Deleting is then a `BatchWriteItem`
 * of that record's item and every index item it holds, which is why the
 * function role gets `BatchWriteItem` alongside the singular verbs.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient, GetCommand, QueryCommand, type BatchWriteCommandInput } from '@aws-sdk/lib-dynamodb';
import type { RecordStore, StoredRecord } from './records';

type WriteRequest = NonNullable<BatchWriteCommandInput['RequestItems']>[string][number];

const recordKey = (id: string) => ({ pk: `rec#${id}`, sk: 'v' });
const indexKey = (hash: string, id: string) => ({ pk: `player#${hash}`, sk: `rec#${id}` });

/**
 * `BatchWriteItem` takes at most 25 requests and can leave some unprocessed
 * under throttling; retry just those, a few times, same as the AWS docs'
 * own example does. A batch this file ever sends is a handful of items, so
 * this is not the place a hot loop would need backoff.
 */
async function batchWrite(db: DynamoDBDocumentClient, table: string, requests: WriteRequest[]): Promise<void> {
  for (let i = 0; i < requests.length; i += 25) {
    let chunk = requests.slice(i, i + 25);
    for (let tries = 0; chunk.length > 0 && tries < 5; tries++) {
      const out = await db.send(new BatchWriteCommand({ RequestItems: { [table]: chunk } }));
      chunk = out.UnprocessedItems?.[table] ?? [];
    }
  }
}

export function dynamoRecordsStore(table: string, client = new DynamoDBClient({})): RecordStore {
  const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });

  return {
    async get(id) {
      const out = await db.send(new GetCommand({ TableName: table, Key: recordKey(id), ConsistentRead: true }));
      if (!out.Item) return null;
      const { pk: _pk, sk: _sk, ...record } = out.Item as StoredRecord & { pk: string; sk: string };
      return record;
    },

    async put(record, addLinks, dropLinks) {
      const requests: WriteRequest[] = [
        { PutRequest: { Item: { ...recordKey(record.id), ...record } } },
        ...addLinks.map((hash): WriteRequest => ({ PutRequest: { Item: indexKey(hash, record.id) } })),
        ...dropLinks.map((hash): WriteRequest => ({ DeleteRequest: { Key: indexKey(hash, record.id) } })),
      ];
      await batchWrite(db, table, requests);
    },

    async listLinked(hash) {
      const out = await db.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: 'pk = :pk',
          ExpressionAttributeValues: { ':pk': `player#${hash}` },
          ConsistentRead: true,
        }),
      );
      return (out.Items ?? []).map((i) => (i.sk as string).slice('rec#'.length));
    },

    async remove(id, hashes) {
      const requests: WriteRequest[] = [
        { DeleteRequest: { Key: recordKey(id) } },
        ...hashes.map((hash): WriteRequest => ({ DeleteRequest: { Key: indexKey(hash, id) } })),
      ];
      await batchWrite(db, table, requests);
    },
  };
}
