// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Feedback kept in the records table (infra/rooms.yaml), apart from the records by its key: pk `feedback#YYYY-MM`,
 * sk `YYYY-MM-DD#<id>`, so a month's notes are one query. Provisioned like the rest of the table, so a flood of notes
 * is throttled, never billed. No stack change: the function may already put to the table.
 */
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';
import type { FeedbackStore } from './feedback';

export function dynamoFeedbackStore(table: string, client = new DynamoDBClient({})): FeedbackStore {
  const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });
  return {
    async put(note) {
      await db.send(new PutCommand({ TableName: table, Item: { pk: `feedback#${note.date.slice(0, 7)}`, sk: `${note.date}#${note.id}`, ...note } }));
    },
  };
}
