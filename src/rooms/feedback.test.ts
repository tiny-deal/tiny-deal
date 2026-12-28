// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { handle } from './api';
import { MAX_ATTACHED, MAX_TEXT, memoryFeedbackStore } from './feedback';
import { memoryStore } from './memory';
import type { Ids } from './rooms';

const ids: Ids = { roomId: () => 'ROOM', token: () => 'tok-0123456789abcdef-rest', hash: (v) => `h(${v})`, random: () => 0.5 };
const T = Date.UTC(2026, 9, 17, 15, 42, 7);
const post = (body: unknown, feedback = memoryFeedbackStore()) =>
  handle(memoryStore(), ids, T, { method: 'POST', path: 'feedback', query: {}, body }, null, feedback).then((res) => ({ res, feedback }));

describe('feedback', () => {
  it('keeps a note with only what it was sent, dated by day', async () => {
    const { res, feedback } = await post({
      text: '  The AI took forever on my phone.  ',
      game: 'hearts',
      version: 'abc1234',
      channel: 'pre',
      device: { browser: 'Mozilla/5.0 (iPhone)', screen: '390x844@3', language: 'en-US', layout: 'page 390×700', extra: 'dropped' },
      attached: { actions: [1, 2, 3] },
      name: 'Remy',
    });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(feedback.notes).toEqual([
      {
        id: 'tok-0123456789ab',
        date: '2026-10-17',
        text: 'The AI took forever on my phone.',
        game: 'hearts',
        version: 'abc1234',
        channel: 'pre',
        device: { browser: 'Mozilla/5.0 (iPhone)', screen: '390x844@3', language: 'en-US', layout: 'page 390×700' },
        attached: '{"actions":[1,2,3]}',
      },
    ]);
  });

  it('keeps a note from a page that sends no layout, and bounds a long one', async () => {
    const { feedback } = await post({ text: 'hi', device: { browser: 'b', screen: 's', language: 'l' } });
    expect(feedback.notes[0]!.device.layout).toBe('');
    await post({ text: 'hi', device: { layout: 'x'.repeat(1000) } }, feedback);
    expect(feedback.notes[1]!.device.layout).toHaveLength(300);
  });

  it('refuses an empty note, a long one, and a long attachment', async () => {
    expect((await post({ text: '   ' })).res.status).toBe(400);
    expect((await post({ text: 'x'.repeat(MAX_TEXT + 1) })).res.status).toBe(400);
    expect((await post({ text: 'ok', attached: 'y'.repeat(MAX_ATTACHED) })).res.status).toBe(400);
    expect((await post('just a string')).res.status).toBe(400);
  });

  it('ignores an unknown game, and answers 503 while switched off', async () => {
    const { feedback } = await post({ text: 'hi', game: 'poker' });
    expect(feedback.notes[0]!.game).toBeNull();
    const off = await handle(memoryStore(), ids, T, { method: 'POST', path: 'feedback', query: {}, body: { text: 'hi' } }, null, null);
    expect(off.status).toBe(503);
    const get = await handle(memoryStore(), ids, T, { method: 'GET', path: 'feedback', query: {}, body: undefined }, null, memoryFeedbackStore());
    expect(get.status).toBe(405);
  });
});
