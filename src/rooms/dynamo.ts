// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The rooms store on DynamoDB. Every storage decision lives here.
 *
 * One table, two kinds of item, both under the same partition key so a room
 * and its log are read together:
 *
 *   pk = room#7QK2M3   sk = meta              the room: its people, its games
 *   pk = room#7QK2M3   sk = act#002#000041    action 41 of the room's third game
 *
 * Game and index are zero-padded because sort keys compare as strings, and
 * `act#9` would otherwise sort after `act#10`.
 *
 * Two conditional writes carry the whole concurrency story:
 *
 * - `append` puts an action with `attribute_not_exists(sk)`, so an index can
 *   be claimed exactly once. That is what makes two clients racing to play an
 *   AI seat safe, and what makes a retry on a flaky phone connection harmless.
 * - `put` writes the meta item only if the version has not moved, so two
 *   people tapping the same seat cannot both end up holding it.
 *
 * The SDK is the one the Node Lambda runtime already provides, so this needs
 * no dependency and the function needs no layer.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb';
import type { Look, RoomStore, StoredAction, StoredRoom } from './rooms';

const ACTION_DIGITS = 6;
const GAME_DIGITS = 3;

const metaKey = (id: string) => ({ pk: `room#${id}`, sk: 'meta' });
const actionKey = (id: string, game: number, index: number) => ({
  pk: `room#${id}`,
  sk: `act#${String(game).padStart(GAME_DIGITS, '0')}#${String(index).padStart(ACTION_DIGITS, '0')}`,
});

/**
 * The sort-key range holding actions `since` onwards. It needs an upper bound:
 * sort keys compare as strings and "meta" sorts after "act#…", so an open
 * `sk >= act#…` also returns the room's meta item, which polls then served as
 * an empty action. The in-memory store has no sort keys and cannot show this.
 */
export const actionRange = (id: string, game: number, since: number) => ({
  from: actionKey(id, game, since).sk,
  to: actionKey(id, game, 10 ** ACTION_DIGITS - 1).sk,
});

/**
 * The range for a whole look at the table: `game`'s actions from the one before `since` (so that the last one is there even
 * when nothing is new) up to the room's meta item, which sorts after every action. What was once a bug, above, wanted here.
 */
export const lookRange = (id: string, game: number, since: number) => ({ from: actionKey(id, game, Math.max(0, since - 1)).sk, to: metaKey(id).sk });

/** What a look's items say: the room, and that game's log from `since`. Null if the room isn't among them. */
export function readLook(items: readonly Record<string, unknown>[], id: string, game: number, since: number): Look | null {
  const room = asRoom(items.find((i) => i.sk === 'meta'));
  if (!room) return null;
  const { to } = actionRange(id, game, 0);
  const log = items.filter((i) => i.sk !== 'meta' && (i.sk as string) <= to).map(asAction);
  const top = log[log.length - 1];
  return { room, actions: log.filter((a) => a.index >= since), last: room.games.length - 1 === game ? (top ? { index: top.index, at: top.at } : null) : undefined };
}

// A room written by the first version of this API (seats, not people) is gone as far as this one is concerned. They
// expire within hours.
function asRoom(item: Record<string, unknown> | undefined): StoredRoom | null {
  if (!item || !Array.isArray(item.people)) return null;
  const { pk: _pk, sk: _sk, ...room } = item as unknown as StoredRoom & { pk: string; sk: string };
  return room;
}

const asAction = (i: Record<string, unknown>) =>
  ({ index: i.index, seat: i.seat, action: i.action, ...(i.by ? { by: i.by } : {}), ...(i.at ? { at: i.at } : {}) }) as StoredAction;

export function dynamoStore(table: string, client = new DynamoDBClient({})): RoomStore {
  const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });

  /** A conditional write that is *expected* to fail sometimes. */
  const tryWrite = async (command: PutCommand): Promise<boolean> => {
    try {
      await db.send(command);
      return true;
    } catch (err) {
      if ((err as { name?: string }).name === 'ConditionalCheckFailedException') return false;
      throw err;
    }
  };

  return {
    create(room) {
      return tryWrite(
        new PutCommand({
          TableName: table,
          Item: { ...metaKey(room.room), ...room },
          ConditionExpression: 'attribute_not_exists(pk)',
        }),
      );
    },

    async get(id) {
      const out = await db.send(new GetCommand({ TableName: table, Key: metaKey(id), ConsistentRead: true }));
      return asRoom(out.Item);
    },

    async look(id, game, since) {
      const range = lookRange(id, game, since);
      const out = await db.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: 'pk = :pk AND sk BETWEEN :from AND :to',
          ExpressionAttributeValues: { ':pk': `room#${id}`, ':from': range.from, ':to': range.to },
          ConsistentRead: true,
        }),
      );
      return readLook(out.Items ?? [], id, game, since);
    },

    put(room) {
      return tryWrite(
        new PutCommand({
          TableName: table,
          Item: { ...metaKey(room.room), ...room },
          // Only if nobody has written since we read.
          ConditionExpression: 'version = :was',
          ExpressionAttributeValues: { ':was': room.version - 1 },
        }),
      );
    },

    append(id, game, entry, expiresAt) {
      return tryWrite(
        new PutCommand({
          TableName: table,
          Item: { ...actionKey(id, game, entry.index), ...entry, expiresAt },
          ConditionExpression: 'attribute_not_exists(sk)',
        }),
      );
    },

    async list(id, game, since) {
      const range = actionRange(id, game, since);
      const out = await db.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: 'pk = :pk AND sk BETWEEN :from AND :to',
          ExpressionAttributeValues: { ':pk': `room#${id}`, ':from': range.from, ':to': range.to },
          // Consistent, because a client that has just written expects to see
          // its own action on the next poll.
          ConsistentRead: true,
        }),
      );
      return (out.Items ?? []).map(asAction);
    },

    async last(id, game) {
      const out = await db.send(
        new QueryCommand({
          TableName: table,
          KeyConditionExpression: 'pk = :pk AND begins_with(sk, :prefix)',
          ExpressionAttributeValues: { ':pk': `room#${id}`, ':prefix': `act#${String(game).padStart(GAME_DIGITS, '0')}#` },
          ScanIndexForward: false,
          Limit: 1,
          ConsistentRead: true,
        }),
      );
      const top = out.Items?.[0];
      return top ? { index: top.index as number, at: top.at as number | undefined } : null;
    },
  };
}
