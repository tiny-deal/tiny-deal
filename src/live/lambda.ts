// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The TV page's function (infra/site.yaml, LiveFunction; ADR 0020): answers `/lab/live/now.json`, `/lab/live/usage.json` for the usage
 * dashboard, `/lab/live/costs.json` for the costs dashboard (ADR 0022), and
 * `/lab/live/<key>.json` for one of its games, which only the pre-release site's CloudFront may ask for, behind its lock. It can read the two tables, their streams and the bill, and write
 * nothing. Bundled by `npm run live:build`; shipped by deploy.yml.
 */
import { createHash } from 'node:crypto';
import { DescribeTableCommand, DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBStreamsClient } from '@aws-sdk/client-dynamodb-streams';
import { DynamoDBDocumentClient, ScanCommand } from '@aws-sdk/lib-dynamodb';
import { dynamoStore } from '../rooms/dynamo';
import { nodeIds } from '../rooms/ids';
import type { StoredRecord } from '../rooms/records';
import { dynamoRecordsStore } from '../rooms/recordsDynamo';
import { awsBill } from './bill';
import { costsNow } from './costs';
import { liveFeed, type Change, type LiveSource } from './feed';
import { usageNow, type Item } from './usageNow';
import { follow } from './stream';

declare const __MY_DEVICES__: string[] | undefined;
declare const __PLAYER_NAMES__: Record<string, string> | undefined;
/** The owner's own browsers, by the codes they gave (lab-digest/my-devices.json), built in by scripts/live-build.mjs. */
const MINE = (typeof __MY_DEVICES__ === 'undefined' ? [] : __MY_DEVICES__).map((c) => c.replaceAll('-', '')).filter((c) => c.length >= 12);
const mine = (hash: string) => {
  const hex = Buffer.from(hash, 'base64').toString('hex');
  return MINE.findIndex((c) => hex.startsWith(c));
};

/** One way from a Keep-stats hash, and different for every use. A strength row's is scripts/records-pull.mjs's `refOf`. */
const ref = (hash: string, use: string) => createHash('sha256').update(`strength ${hash} ${use}`).digest('hex').slice(0, 12);
/** The players the owner has named, by `ref(hash, 'name')` (lab-digest/player-names.json), built in the same way. */
const NAMES = typeof __PLAYER_NAMES__ === 'undefined' ? {} : __PLAYER_NAMES__;
const nameOf = (hash: string): string | undefined => NAMES[ref(hash, 'name')];

const TABLES = { records: process.env.RECORDS_TABLE ?? 'whimsy-whist-records', rooms: process.env.ROOMS_TABLE ?? 'whimsy-whist-rooms' };
// The records table's reads are few a second (rooms.yaml): a read of all of it may have to wait its turn.
const db = new DynamoDBClient({ maxAttempts: 10 });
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
 * The day after the release whose privacy notice says that games are used to make the app better (ADR 0020). Only the
 * owner's own games are shown from before it.
 */
const OTHERS_SINCE: string | null = '2026-12-30';
const live = liveFeed(source, nodeIds, mine, OTHERS_SINCE, nameOf);
const usage = usageNow({
  async everything() {
    const out: Item[] = [];
    let from: Record<string, unknown> | undefined;
    do {
      const page = await doc.send(new ScanCommand({ TableName: TABLES.records, ExclusiveStartKey: from }));
      out.push(...((page.Items ?? []) as Item[]));
      from = page.LastEvaluatedKey;
    } while (from);
    return out;
  },
  mine,
  ref,
  nameOf,
});
const costs = costsNow(awsBill());
const HEADERS = { 'content-type': 'application/json', 'cache-control': 'no-store' };
/** Reading the bill costs money, so CloudFront keeps this one for a week, behind the lock like the rest (infra/site.yaml). */
const FOR_A_WEEK = { ...HEADERS, 'cache-control': 'max-age=0, s-maxage=604800' };
const answer = (statusCode: number, body: unknown, headers = HEADERS) => ({ statusCode, headers, body: JSON.stringify(body) });

export async function handler(event: { rawPath?: string }) {
  try {
    const what = /^\/lab\/live\/([A-Za-z0-9]+)\.json$/.exec(event.rawPath ?? '')?.[1];
    if (what === 'usage') return answer(200, await usage(Date.now()));
    if (what === 'costs') return answer(200, await costs(Date.now()), FOR_A_WEEK);
    if (what === 'now') return answer(200, await live.now(Date.now()));
    const game = what ? await live.replay(what, Date.now()) : null;
    return game ? answer(200, game) : answer(410, { error: 'no such game' });
  } catch (err) {
    console.error('the live feed failed', err);
    return answer(500, { error: 'the live feed failed' });
  }
}
