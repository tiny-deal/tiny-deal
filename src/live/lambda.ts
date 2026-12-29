// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The live page's function (infra/site.yaml, LiveFunction; ADR 0020): answers `/lab/live/now.json`, and
 * `/lab/live/<key>.json` for one of its games, which only the pre-release site's CloudFront may ask for, behind its lock. It can read the two tables and their streams and write
 * nothing. Bundled by `npm run live:build`; shipped by deploy.yml.
 */
import { DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBStreamsClient } from '@aws-sdk/client-dynamodb-streams';
import { DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { dynamoStore } from '../rooms/dynamo';
import { nodeIds } from '../rooms/ids';
import type { StoredRecord } from '../rooms/records';
import { dynamoRecordsStore } from '../rooms/recordsDynamo';
import { liveFeed, type Change, type LiveSource } from './feed';
import { follow } from './stream';

declare const __MY_DEVICES__: string[] | undefined;
/** The owner's own browsers, by the codes they gave (lab-digest/my-devices.json), built in by scripts/live-build.mjs. */
const MINE = (typeof __MY_DEVICES__ === 'undefined' ? [] : __MY_DEVICES__).map((c) => c.replaceAll('-', '')).filter((c) => c.length >= 12);
const mine = (hash: string) => {
  const hex = Buffer.from(hash, 'base64').toString('hex');
  return MINE.some((c) => hex.startsWith(c));
};

const TABLES = { records: process.env.RECORDS_TABLE ?? 'whimsy-whist-records', rooms: process.env.ROOMS_TABLE ?? 'whimsy-whist-rooms' };
const db = new DynamoDBClient({});
const doc = DynamoDBDocumentClient.from(db);
const streams = new DynamoDBStreamsClient({});
const records = dynamoRecordsStore(TABLES.records, db);
const rooms = dynamoStore(TABLES.rooms, db);
const followed = new Map<string, () => Promise<Change[]>>();

const source: LiveSource = {
  async changes(which) {
    let read = followed.get(which);
    if (!read) {
      const arn = (await db.send(new DescribeTableCommand({ TableName: TABLES[which] }))).Table?.LatestStreamArn;
      if (!arn) throw new Error(`${TABLES[which]} has no stream`);
      followed.set(which, (read = follow(streams, arn)));
    }
    try {
      return await read();
    } catch (err) {
      // Whatever part of it was read is lost: the whole day again next time.
      followed.delete(which);
      throw err;
    }
  },
  record: (id) => records.get(id),
  room: (code) => rooms.get(code),
  async everyone() {
    const out: Pick<StoredRecord, 'id' | 'date' | 'channel' | 'seats'>[] = [];
    let from: Record<string, unknown> | undefined;
    do {
      const page = await doc.send(
        new ScanCommand({ TableName: TABLES.records, FilterExpression: 'begins_with(pk, :rec)', ProjectionExpression: 'id, #date, channel, seats', ExpressionAttributeNames: { '#date': 'date' }, ExpressionAttributeValues: { ':rec': 'rec#' }, ExclusiveStartKey: from }),
      );
      out.push(...((page.Items ?? []) as typeof out));
      from = page.LastEvaluatedKey;
    } while (from);
    return out;
  },
};

/**
 * Only the owner's own games, until the privacy notice says that games are watched back and the owner has said yes:
 * then the day that notice went live (ADR 0020).
 */
const OTHERS_SINCE: string | null = null;
const live = liveFeed(source, nodeIds, mine, OTHERS_SINCE);
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };
const answer = (statusCode: number, body: unknown) => ({ statusCode, headers: HEADERS, body: JSON.stringify(body) });

export async function handler(event: { rawPath?: string }) {
  try {
    const what = /^\/lab\/live\/([A-Za-z0-9]+)\.json$/.exec(event.rawPath ?? '')?.[1];
    if (what === 'now') return answer(200, await live.now(Date.now()));
    const game = what ? await live.replay(what, Date.now()) : null;
    return game ? answer(200, game) : answer(410, { error: 'no such game' });
  } catch (err) {
    console.error('the live feed failed', err);
    return answer(500, { error: 'the live feed failed' });
  }
}
