// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { usageNow, type Item } from './usageNow';

const NOW = Date.parse('2027-01-05T15:00:00Z');
const ai = { kind: 'ai', difficulty: 'easy' };
const rec = (id: string, date: string, playerHash: string | null, over: object = {}): Item => ({
  pk: `rec#${id}`, sk: 'v', id, game: 'hearts', seed: 1, dealer: 0, actions: [], seats: [{ kind: 'human', playerHash }, ai, ai, ai], result: { score: [1, 2, 3, 4], winner: null }, complete: false, date, zone: 'America/New_York', appVersion: 'x', channel: 'prod', assisted: false, ...over,
});
function setup(items: Item[]) {
  let reads = 0;
  const ask = usageNow({
    everything: async () => (reads++, items),
    mine: (h) => (h === 'hash-mine' ? 0 : -1),
    ref: (h, game) => `${h.slice(5)}-${game}`,
  });
  return { ask, items, reads: () => reads };
}

describe('the usage numbers, made when asked for', () => {
  it('reads games and live visits from the one table, and passes over everything else in it', async () => {
    const s = setup([
      rec('a', '2027-01-02', 'hash-one'),
      rec('b', '2027-01-03', 'hash-mine'),
      rec('c', '2027-01-04', null),
      { pk: 'visits#prod', sk: 'day#2027-01-01', month: 4, browsers: 4 },
      { pk: 'visits#pre', sk: 'day#2027-01-01', month: 9, browsers: 9 },
      { pk: 'player#hash-one', sk: 'rec#a' },
      { pk: 'feedback#2027-01', sk: 'x', text: 'hello' },
    ]);
    const u = await s.ask(NOW);
    expect(u.games.map((g) => g.seats[0])).toEqual([1, 'me', 0]);
    expect(u.months).toEqual([{ month: '2027-01', people: 4, least: false }]);
    expect(u.strength).toEqual({ 'one-hearts': 1 });
    expect(JSON.stringify(u)).not.toMatch(/hash-|hello/);
  });

  it('calls a player what the owner named them, by who they are and not by their number', async () => {
    const items = [rec('b', '2027-01-04', 'hash-two')];
    let now = NOW;
    const ask = usageNow({ everything: async () => items, mine: () => -1, ref: () => '', nameOf: (h) => (h === 'hash-two' ? '#1 User' : undefined) });
    expect((await ask(now)).names).toEqual({ 1: '#1 User' });
    items.push(rec('a', '2027-01-04', 'hash-one'));
    const u = await ask((now += 6 * 60_000));
    expect([u.names, u.games.map((g) => g.seats[0])]).toEqual([{ 2: '#1 User' }, [1, 2]]);
  });

  it('reads the table once for everyone who asks within a few minutes, then again', async () => {
    const s = setup([rec('a', '2027-01-02', 'hash-one')]);
    await Promise.all([s.ask(NOW), s.ask(NOW + 1000)]);
    expect(s.reads()).toBe(1);
    s.items.length = 0;
    expect((await s.ask(NOW + 6 * 60_000)).games).toEqual([]);
    expect(s.reads()).toBe(2);
  });

  it('tries again at once after a read that failed', async () => {
    let fail = true;
    const ask = usageNow({ everything: async () => { if (fail) throw new Error('busy'); return []; }, mine: () => -1, ref: () => '' });
    await expect(ask(NOW)).rejects.toThrow('busy');
    fail = false;
    expect((await ask(NOW + 1)).games).toEqual([]);
  });
});
