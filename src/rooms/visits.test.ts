// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { handle } from './api';
import { memoryStore } from './memory';
import type { Ids } from './rooms';
import { dayName, dayNumber, memoryVisitStore, mondayOf } from './visits';

const ids: Ids = { roomId: () => 'ROOM', token: () => 'tok', hash: (v) => `h(${v})`, random: () => 0.5 };
// Sunday 3 January 2027.
const T = Date.UTC(2027, 0, 3, 15);
const send = async (body: unknown, visits = memoryVisitStore(), now = T) => ({
  visits,
  res: await handle(memoryStore(), ids, now, { method: 'POST', path: 'visits', query: {}, body }, null, null, visits),
});
const back = { channel: 'prod', day: '2027-01-03', kind: 'back', from: '2026-12-28', gap: 'yesterday', second: true, week: false, month: false };

describe('visit totals', () => {
  it('knows a real date and its Monday', () => {
    expect(dayName(mondayOf(dayNumber('2027-01-03')!))).toBe('2026-12-28');
    expect(dayName(mondayOf(dayNumber('2026-12-28')!))).toBe('2026-12-28');
    expect(dayNumber('2027-02-30')).toBeNull();
  });

  it('counts three new on Saturday, two back the next day, and keeps only that', async () => {
    const { visits } = await send({ channel: 'prod', day: '2027-01-02', kind: 'new', invited: false, name: 'June' });
    await send({ channel: 'prod', day: '2027-01-02', kind: 'new', invited: true }, visits);
    await send({ channel: 'prod', day: '2027-01-02', kind: 'new', invited: false }, visits);
    await send(back, visits);
    await send(back, visits);
    await send({ channel: 'prod', day: '2027-01-03', kind: 'played' }, visits);
    expect(visits.rows).toEqual({
      'prod day#2027-01-02': { browsers: 3, new: 3, month: 3, newInvited: 1 },
      'prod week#2026-12-28': { browsers: 3, 'from:2026-12-28': 3 },
      'prod day#2027-01-03': { browsers: 2, 'back:yesterday': 2, nextDay: 2, played: 1 },
    });
  });

  it('counts a browser once a week under its starting week, and never a next-day return for one from before', async () => {
    const { visits } = await send({ ...back, day: '2027-01-04', from: 'before', week: true }, undefined, T + 86_400_000);
    expect(visits.rows).toEqual({ 'prod day#2027-01-04': { browsers: 1, 'back:yesterday': 1 }, 'prod week#2027-01-04': { browsers: 1, 'from:before': 1 } });
  });

  it('refuses what is not a visit today, and anything it would have to invent a total for', async () => {
    const bad = [null, {}, { ...back, day: '2026-12-25' }, { ...back, channel: 'x' }, { ...back, gap: 'ages' }, { ...back, from: '2026-12-29' }, { ...back, from: '2020-01-06' }, { ...back, from: '2027-01-11' }, { ...back, kind: 'other' }];
    for (const body of bad) {
      const { res, visits } = await send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(visits.rows).toEqual({});
    }
    const off = await handle(memoryStore(), ids, T, { method: 'POST', path: 'visits', query: {}, body: back });
    expect(off.status).toBe(503);
  });
});
