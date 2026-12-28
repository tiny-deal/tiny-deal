// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The DynamoDB store's key range, checked the way DynamoDB compares sort keys:
 * as strings. The in-memory store has no sort keys, so this is the only test
 * that can see the meta item leaking into a poll — which it did, live.
 */
import { describe, expect, it } from 'vitest';
import { actionRange } from './dynamo';

const inRange = (sk: string, { from, to }: { from: string; to: string }) => sk >= from && sk <= to;

describe('actionRange', () => {
  it('never includes the meta item', () => {
    expect(inRange('meta', actionRange('ROOM01', 0, 0))).toBe(false);
    expect(inRange('meta', actionRange('ROOM01', 0, 41))).toBe(false);
  });

  it('includes the action at since and everything after', () => {
    const range = actionRange('ROOM01', 0, 41);
    expect(inRange('act#000#000041', range)).toBe(true);
    expect(inRange('act#000#000042', range)).toBe(true);
    expect(inRange('act#000#999999', range)).toBe(true);
  });

  it('keeps each game to its own log', () => {
    expect(inRange('act#001#000000', actionRange('ROOM01', 0, 0))).toBe(false);
    expect(inRange('act#000#000005', actionRange('ROOM01', 1, 0))).toBe(false);
    expect(inRange('act#001#000005', actionRange('ROOM01', 1, 0))).toBe(true);
  });

  it('excludes actions before since', () => {
    expect(inRange('act#000040', actionRange('ROOM01', 0, 41))).toBe(false);
  });
});
