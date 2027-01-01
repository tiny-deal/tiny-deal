// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { GAME_KEYS } from '../../rooms/protocol';
import { askedDemo, nextGame, rememberedDemo, rulesTurn, samsTurn, type Demo } from './mode';

const ask = (query: string, here: Demo['only'] = null, was: Demo | null = null) => askedDemo(new URLSearchParams(query), here, was);
const run = (d: Demo, games: number) => Array.from({ length: games }, (_, i) => ({ ...d, done: d.done + i }));

describe('what a demo’s address asks for', () => {
  it('goes round every game from Home, and one game from its own address', () => {
    expect(ask('demo')).toMatchObject({ only: null, done: 0 });
    expect(ask('demo', 'euchre')).toMatchObject({ only: 'euchre' });
    expect(ask('demo=hearts')).toMatchObject({ only: 'hearts' });
  });
  it('goes round every game from the one it is asked for on', () => {
    expect(nextGame(ask('demo=all', 'ninety-nine')!)).toBe('ninety-nine');
  });
  it('says nothing: what the tab remembers goes on, and nothing starts by itself', () => {
    const was = ask('demo=hearts')!;
    expect(ask('go=play', 'hearts', was)).toEqual(was);
    expect(ask('go=play', 'hearts')).toBeNull();
    expect(ask('demo=off', 'hearts', was)).toBeNull();
  });
  it('leaves Sam to ?friend when that is said', () => {
    expect(ask('demo&friend=drops')!.sam).toBe('always');
    expect(ask('demo&friend=off')!.sam).toBe('never');
    expect(ask('demo')!.sam).toBe('turns');
  });
  it('reads back what it wrote, and nothing else', () => {
    const d = ask('demo', 'oh-sht')!;
    expect(rememberedDemo(JSON.stringify(d))).toEqual(d);
    for (const bad of [null, '', '{', 'null', '{"done":-1}', '{"done":"2"}']) expect(rememberedDemo(bad)).toBeNull();
  });
});

describe('the walk', () => {
  it('starts at the part asked for, and is remembered where it had got to', () => {
    expect(ask('demo=tour', 'hearts')).toMatchObject({ only: 'hearts', tour: { part: 0, step: 0 } });
    expect(ask('demo=tour&part=3')).toMatchObject({ only: null, tour: { part: 2, step: 0 } });
    for (const odd of ['0', 'x', '-2', '1.5']) expect(ask(`demo=tour&part=${odd}`)!.tour!.part).toBe(0);
    const d = { ...ask('demo=tour')!, tour: { part: 2, step: 4, n: 7 } };
    expect(rememberedDemo(JSON.stringify(d))).toEqual(d);
    expect(rememberedDemo(JSON.stringify({ ...d, tour: { list: 'tour', step: 1 } }))!.tour).toBeUndefined();
  });
});

describe('the round', () => {
  it('plays every game, then every game again, each once with Sam and once without', () => {
    const laps = run(ask('demo')!, GAME_KEYS.length * 2);
    expect(laps.map(nextGame)).toEqual([...GAME_KEYS, ...GAME_KEYS]);
    for (const game of GAME_KEYS) expect(laps.filter((d) => nextGame(d) === game).map(samsTurn).sort()).toEqual([false, true]);
  });
  it.each([2, 3, 4])('goes round a game’s %i sets of rules, each with Sam and without', (n) => {
    const seen = run(ask('demo=hearts')!, n * 2).map((d) => `${rulesTurn(d, n)} ${samsTurn(d)}`);
    expect(seen.slice(0, n).map((s) => Number(s[0]))).toEqual(Array.from({ length: n }, (_, i) => i));
    expect(new Set(seen).size).toBe(n * 2);
    const every = run(ask('demo')!, GAME_KEYS.length * n).filter((d) => nextGame(d) === 'hearts').map((d) => rulesTurn(d, n));
    expect(every).toEqual(Array.from({ length: n }, (_, i) => i));
  });
  it('plays one game for ever, with Sam at every other one', () => {
    const games = run(ask('demo=hearts')!, 4);
    expect(games.map(nextGame)).toEqual(['hearts', 'hearts', 'hearts', 'hearts']);
    expect(games.map(samsTurn)).toEqual([true, false, true, false]);
  });
});
