// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { visit, type VisitNote } from './visits';

const fresh = { before: false, invited: false };
const note = (n: Partial<VisitNote>): VisitNote => ({ week: '2026-12-28', before: false, last: '2027-01-02', days: 1, played: true, ...n });

describe('what a browser says of a visit', () => {
  it('is new once, and says nothing more that day', () => {
    const first = visit(null, '2027-01-02', { before: false, invited: true })!;
    expect(first.say).toEqual({ kind: 'new', day: '2027-01-02', invited: true });
    expect(first.keep).toEqual({ week: '2026-12-28', before: false, last: '2027-01-02', days: 1, played: false });
    expect(visit(first.keep, '2027-01-02', fresh)).toBeNull();
    // A clock set back is not another visit.
    expect(visit(first.keep, '2027-01-01', fresh)).toBeNull();
  });

  it('says it is back the next day, across a new year', () => {
    const second = visit(note({ last: '2026-12-31' }), '2027-01-01', fresh)!;
    expect(second.say).toEqual({ kind: 'back', day: '2027-01-01', from: '2026-12-28', gap: 'yesterday', second: true, week: false, month: true });
    expect(second.keep).toEqual({ week: '2026-12-28', before: false, last: '2027-01-01', days: 2, played: false });
  });

  it('says only roughly how long it was away', () => {
    const gap = (today: string) => (visit(note({}), today, fresh)!.say as { gap: string }).gap;
    expect(['2027-01-03', '2027-01-04', '2027-01-08', '2027-01-09', '2027-02-01', '2027-02-02'].map(gap)).toEqual(['yesterday', 'week', 'week', 'month', 'month', 'longer']);
  });

  it('is not new if it was here before counting began, or once its note runs out after 13 months', () => {
    const known = visit(null, '2027-01-02', { before: true, invited: false })!;
    expect(known.say).toEqual({ kind: 'before', day: '2027-01-02' });
    expect(visit(known.keep, '2027-01-04', fresh)!.say).toMatchObject({ from: 'before', week: true });
    expect(visit(note({ last: '2028-01-20' }), '2028-01-27', fresh)!.say.kind).toBe('back');
    expect(visit(note({ last: '2028-01-20' }), '2028-01-28', fresh)!).toMatchObject({ say: { kind: 'before' }, keep: { week: '2028-01-24', days: 1 } });
  });
});
