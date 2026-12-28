// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Visit totals in the records table (infra/rooms.yaml), apart from the records by their key: pk `visits#<site>`, sk
 * `day#YYYY-MM-DD` or `week#YYYY-MM-DD`, each total a number on the item. `ADD` makes the item and the number if they
 * aren't there, so two visits at once both count.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { VisitStore } from './visits';

export function dynamoVisitStore(table: string, client = new DynamoDBClient({})): VisitStore {
  const db = DynamoDBDocumentClient.from(client);
  return {
    async add(channel, row, totals) {
      await db.send(
        new UpdateCommand({
          TableName: table,
          Key: { pk: `visits#${channel}`, sk: row },
          UpdateExpression: `ADD ${totals.map((_, i) => `#t${i} :one`).join(', ')}`,
          ExpressionAttributeNames: Object.fromEntries(totals.map((t, i) => [`#t${i}`, t])),
          ExpressionAttributeValues: { ':one': 1 },
        }),
      );
    },
  };
}
