// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Lambda entry point. Everything interesting is in `api.ts` and
 * `rooms.ts`; this only translates between a Function URL event and the plain
 * request shape those work with, and adds the CORS headers.
 *
 * Bundled by `npm run rooms:build`, which leaves the AWS SDK external because
 * the Node runtime already provides it.
 */
import { appsyncBell } from './bell';
import type { FeedbackStore } from './feedback';
import { dynamoFeedbackStore } from './feedbackDynamo';
import { handle, type ApiRequest } from './api';
import { dynamoStore } from './dynamo';
import { nodeIds } from './ids';
import { dynamoRecordsStore } from './recordsDynamo';
import type { RecordStore } from './records';
import type { VisitStore } from './visits';
import { dynamoVisitStore } from './visitsDynamo';

interface FunctionUrlEvent {
  requestContext?: { http?: { method?: string; path?: string } };
  rawPath?: string;
  rawQueryString?: string;
  headers?: Record<string, string | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
}

const TABLE = process.env.ROOMS_TABLE ?? 'whimsy-whist-rooms';
const store = dynamoStore(TABLE);

/**
 * Records are optional at runtime (docs/records.md build order): the owner
 * can upload the template that adds `RecordsTable` and its permissions before
 * the client ever sends a record, so this must not assume the table exists.
 * Unset `RECORDS_TABLE` — the placeholder function, or a stack update that
 * has not run yet — means the two record routes answer 503 instead of
 * throwing on a table that is not there.
 */
const records: RecordStore | null = process.env.RECORDS_TABLE ? dynamoRecordsStore(process.env.RECORDS_TABLE) : null;
/** Feedback is kept in the records table, apart by its key (feedbackDynamo.ts). */
const feedback: FeedbackStore | null = process.env.RECORDS_TABLE ? dynamoFeedbackStore(process.env.RECORDS_TABLE) : null;
/** So are the visit totals (visitsDynamo.ts). */
const visits: VisitStore | null = process.env.RECORDS_TABLE ? dynamoVisitStore(process.env.RECORDS_TABLE) : null;

/** The bell (bell.ts), once the stack has made one. Unset, phones look on their own clock. */
const { BELL_HTTP, BELL_REALTIME, BELL_KEY } = process.env;
const bell = BELL_HTTP && BELL_REALTIME && BELL_KEY ? appsyncBell({ http: BELL_HTTP, realtime: BELL_REALTIME, key: BELL_KEY }) : null;

/**
 * Function URL CORS covers the browser, but a reply still needs these for the
 * cases CORS config does not reach (an error thrown before it applies), and
 * `no-store` because a poll that a CDN cached would be a poll that never
 * changes.
 */
const HEADERS = {
  'content-type': 'application/json',
  'cache-control': 'no-store',
};

export async function handler(event: FunctionUrlEvent) {
  const method = event.requestContext?.http?.method ?? 'GET';
  const rawPath = event.requestContext?.http?.path ?? event.rawPath ?? '/';

  if (method === 'OPTIONS') return { statusCode: 204, headers: HEADERS, body: '' };

  const req: ApiRequest = {
    method,
    path: rawPath.replace(/^\/+/, ''),
    query: Object.fromEntries(new URLSearchParams(event.rawQueryString ?? '')),
    body: parseBody(event),
  };

  const { status, body } = await handle(store, nodeIds, Date.now(), req, records, feedback, visits, bell);
  return { statusCode: status, headers: HEADERS, body: JSON.stringify(body) };
}

function parseBody(event: FunctionUrlEvent): unknown {
  if (!event.body) return undefined;
  try {
    const text = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
    return JSON.parse(text);
  } catch {
    // A body that is not JSON is the same as no body; the checks in rooms.ts
    // will reject whatever was needed from it.
    return undefined;
  }
}
