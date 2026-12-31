// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { usageProblems } from '../ui/lab/privacy';
import { colouring, owner, passes, regulars, scoreLines, type Filters } from '../ui/lab/usage';
import { numbered, strengthNumbers, usageOf, type PulledRecord } from './usage';

const person = (player?: string) => ({ kind: 'human' as const, ...(player ? { player } : {}) });
const ai = (difficulty: string) => ({ kind: 'ai' as const, difficulty });
let n = 0;
const rec = (date: string, seats: PulledRecord['seats'], over: Partial<PulledRecord> = {}): PulledRecord => ({
  id: `r${String(++n).padStart(3, '0')}`, game: 'hearts', date, seed: 1, dealer: 0, channel: 'prod', complete: false, result: { score: [1, 2, 3, 4], winner: 3 }, seats, actions: [], ...over,
});
const records = [
  rec('2026-12-02', [person('A'), ai('easy'), ai('easy'), ai('hard')]),
  rec('2026-11-30', [person('B'), person('me'), ai('easy'), ai('hard')], { complete: true }),
  rec('2026-10-01', [person('C'), ai('easy'), ai('easy'), ai('hard')], { channel: undefined }),
  rec('2026-12-05', [person('A'), ai('easy'), ai('easy'), ai('hard')]),
  rec('2026-12-29', [person(), ai('easy'), ai('easy'), ai('hard')]),
  rec('2026-12-29', [person('me'), ai('medium'), ai('easy'), ai('hard')], { game: 'spades', result: { score: [30, 52], winner: 1 }, complete: true }),
  rec('2026-12-29', [person('D'), ai('easy'), ai('easy'), ai('hard')], { channel: 'dev' }),
];
const visits = { 'day#2026-12-28': { month: 3, browsers: 3 }, 'day#2027-01-01': { month: 5 }, 'day#2027-01-02': { month: 2 }, 'week#2026-12-28': { browsers: 3 } };
const usage = usageOf(records, visits, '2027-01-02T00:00:00Z', () => 2, () => []);

describe('the usage dashboard', () => {
  it('numbers players by who first came to the live site, and leaves local games out', () => {
    expect(usage.games.map((g) => [g.date, g.site, owner(g)])).toEqual([
      ['2026-10-01', 'before', 3],
      ['2026-11-30', 'live', 1],
      ['2026-12-02', 'live', 2],
      ['2026-12-05', 'live', 2],
      ['2026-12-29', 'live', 0],
      ['2026-12-29', 'live', 'me'],
    ]);
  });

  it('keeps every number when one of the owner’s browsers is enrolled, and gives the first three none', () => {
    const one = (date: string, player: string, own?: number) => rec(date, [own === undefined ? person(player) : { kind: 'human', player: 'me', own: { code: own, player } }]);
    const before = numbered([one('2026-11-01', 'A'), one('2026-11-02', 'x', 0), one('2026-11-03', 'B'), one('2026-11-04', 'C')]);
    expect([...before]).toEqual([['A', 1], ['B', 2], ['C', 3]]);
    const after = numbered([one('2026-11-01', 'A'), one('2026-11-02', 'x', 0), one('2026-11-03', 'B', 3), one('2026-11-04', 'C')]);
    expect(after.get('C')).toBe(3);
  });

  it('gives a newcomer the next number, on whichever site, and moves nobody', () => {
    const all = [rec('2026-10-01', [person('early')], { channel: undefined }), rec('2026-11-01', [person('live')])];
    expect([...numbered(all)]).toEqual([['live', 1], ['early', 2]]);
    const later = [...all, rec('2027-01-02', [person('pre')], { channel: 'pre' }), rec('2027-01-03', [person('new')]), rec('2027-01-04', [person('early')])];
    expect([...numbered(later)]).toEqual([['live', 1], ['early', 2], ['pre', 3], ['new', 4]]);
  });

  it('finds the strength dashboard’s players by their rows', () => {
    const at = (date: string, player: string, ref: string) => rec(date, [{ kind: 'human', player, ref }]);
    const all = [at('2026-11-01', 'A', 'a-hearts'), at('2026-11-02', 'B', 'b-hearts'), at('2026-11-03', 'B', 'b-spades')];
    expect(strengthNumbers(all)).toEqual({ 'a-hearts': 1, 'b-hearts': 2, 'b-spades': 2 });
  });

  it('counts a month’s browsers, or says the fewest there were where visits were not counted all month', () => {
    expect(usage.months).toEqual([
      { month: '2026-11', people: 1, least: true },
      { month: '2026-12', people: 3, least: true },
      { month: '2027-01', people: 7, least: false },
    ]);
  });

  it('names a winner only once a game is over, and scores partners together', () => {
    expect(usage.games[2]!.winner).toBeNull();
    expect(scoreLines(usage.games.at(-1)!)).toEqual([{ who: 'You & Easy', score: 30, won: false }, { who: 'Medium & Hard', score: 52, won: true }]);
  });

  it('gives a colour to whoever came back, which no filter changes', () => {
    expect(regulars(usage.games)).toEqual([2]);
    const { kinds, of } = colouring('player', usage.games);
    expect(kinds.map((k) => k.key)).toEqual(['2', 'few', 'me', 'nobody']);
    expect(usage.games.map(of)).toEqual(['few', 'few', '2', '2', 'nobody', 'me']);
  });

  it('filters by who was there and whether it was finished', () => {
    const all: Filters = { days: 'all', site: 'all', game: 'all', table: 'all', finished: 'all', rules: 'all' };
    const count = (f: Partial<Filters>) => usage.games.filter((g) => passes(g, { ...all, ...f })).length;
    expect([count({}), count({ table: 'people' }), count({ table: 'ais' }), count({ finished: 'yes' }), count({ site: 'live' }), count({ rules: 'changed' })]).toEqual([6, 1, 5, 2, 5, 0]);
  });

  it('may hold nothing that finds a game or a player: no id, hash, seed or time', () => {
    expect(usageProblems(usage)).toEqual([]);
    const more = (extra: object) => usageProblems({ ...usage, games: [{ ...usage.games[0], ...extra }] });
    expect(more({ id: 'r001' })).not.toEqual([]);
    expect(more({ seats: ['0123456789abcdef0123456789abcdef'] })).not.toEqual([]);
    expect(more({ date: '2026-12-29T10:00:00Z' })).not.toEqual([]);
  });
});
