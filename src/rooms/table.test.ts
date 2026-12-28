// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The table's rules from docs/flows.md, one decision at a time.
 */
import { describe, expect, it } from 'vitest';
import { CAST_SIZE, GAME_KEYS, PREVIEW_GAMES, type GameKey } from './protocol';
import { arrange, ballot, castOf, cleanCast, defaultGame, draw, drawCast, drawRoll, firstDealer, reshuffle, roles, sameSeating, seatCast, fullCast, type StoredGame, type StoredPerson, type TableState } from './table';

const person = (id: number, extra: Partial<StoredPerson> = {}): StoredPerson => ({
  id,
  name: `P${id}`,
  tokenHash: `h${id}`,
  seenAt: 0,
  ready: false,
  vote: null,
  ghost: false,
  lapsed: false,
  stop: false,
  onward: false,
  ...extra,
});

const table = (people: StoredPerson[], extra: Partial<TableState> = {}): TableState => ({
  phase: 'seating',
  people,
  games: [],
  statusQuo: 'hearts',
  arrangement: 1,
  ...extra,
});

const game = (seats: (number | null)[], extra: Partial<StoredGame> = {}): StoredGame => ({
  number: 0,
  game: 'hearts',
  seed: 1,
  seats,
  dealer: 0,
  dealt: true,
  draw: { options: [{ game: 'hearts', votes: 1 }], winner: 'hearts', disputed: false },
  over: false,
  winners: null,
  lastDealer: null,
  ...extra,
});

describe('who is where', () => {
  it('seats everyone who is here at seating, except those who chose to watch', () => {
    const t = table([person(0), person(1, { ghost: true }), person(2, { lapsed: true }), person(3)]);
    expect(roles(t)).toEqual(['seated', 'ghost', 'lapsed', 'seated']);
  });

  it('seats as many as its game has chairs; the rest watch until one frees up (ADR 0011)', () => {
    const six = [0, 1, 2, 3, 4, 5].map((i) => person(i));
    expect(roles(table(six))).toEqual(['seated', 'seated', 'seated', 'seated', 'watching', 'watching']);
    expect(roles(table(six.slice(0, 3), { statusQuo: 'german-whist' }))).toEqual(['seated', 'seated', 'watching']);
    const left = [person(0, { lapsed: true }), person(1), person(2)];
    expect(roles(table(left, { statusQuo: 'german-whist' }))).toEqual(['lapsed', 'seated', 'seated']);
  });

  it('during a game, whoever is not in it watches — and is seated at the next seating', () => {
    const people = [person(0), person(1), person(2)];
    expect(roles(table(people, { phase: 'playing', games: [game([0, null, 1, null])] }))).toEqual(['seated', 'seated', 'watching']);
    expect(roles(table(people))).toEqual(['seated', 'seated', 'seated']);
  });
});

describe('the ballot (the Snot Boogie rule)', () => {
  it('starts every vote on the status quo', () => {
    const b = ballot(table([person(0), person(1)]));
    expect(b.find((o) => o.game === 'hearts')!.votes).toEqual([0, 1]);
  });

  it('shows every game, but only those that seat everyone seated can win', () => {
    const b = ballot(table([person(0), person(1), person(2)]));
    expect(b.map((o) => o.game)).toEqual(GAME_KEYS.filter((g) => !PREVIEW_GAMES.includes(g)));
    expect(b.find((o) => o.game === 'german-whist')!.fits).toBe(false);
    expect(b.find((o) => o.game === 'ninety-nine')!.fits).toBe(true);
  });

  it('stays on its game however many turn up', () => {
    const b = ballot(table([person(0), person(1), person(2)], { statusQuo: 'german-whist' }));
    expect(b.find((o) => o.game === 'german-whist')!.votes).toEqual([0, 1]);
  });

  it('counts a vote for a game that does not fit as a vote for the default', () => {
    const b = ballot(table([person(0, { vote: 'german-whist' }), person(1), person(2)]));
    expect(b.find((o) => o.game === 'german-whist')!.votes).toEqual([]);
    expect(b.find((o) => o.game === 'hearts')!.votes).toEqual([0, 1, 2]);
  });

  it('offers a game under pre-release testing only at a table already playing it (Schnapsen, phase 1)', () => {
    expect(PREVIEW_GAMES).toContain('schnapsen');
    const elsewhere = ballot(table([person(0, { vote: 'schnapsen' }), person(1)], { statusQuo: 'german-whist' }));
    expect(elsewhere.map((o) => o.game)).not.toContain('schnapsen');
    // A vote for it anyway (an old client, a hand-made request) counts for the default.
    expect(elsewhere.find((o) => o.game === 'german-whist')!.votes).toEqual([0, 1]);
    const there = ballot(table([person(0), person(1)], { statusQuo: 'schnapsen' }));
    expect(there.map((o) => o.game)).toContain('schnapsen');
    expect(there.find((o) => o.game === 'schnapsen')!.votes).toEqual([0, 1]);
    // Nor is it ever the fallback for a table that has outgrown its game.
    for (const g of GAME_KEYS) for (const n of [1, 2, 3, 4, 5]) if (g !== 'schnapsen') expect(defaultGame(g, n)).not.toBe('schnapsen');
  });

  it('counts only the seated: ghosts and the lost have no vote', () => {
    const b = ballot(table([person(0), person(1, { ghost: true, vote: 'euchre' }), person(2, { lapsed: true, vote: 'euchre' })]));
    expect(b.find((o) => o.game === 'euchre')!.votes).toEqual([]);
  });
});

describe('the draw (next-game anarchy)', () => {
  const options = (votes: Partial<Record<GameKey, number[]>>) => GAME_KEYS.map((game) => ({ game, seats: 4, fits: true, votes: votes[game] ?? [] }));

  it('is not a draw when everyone agrees', () => {
    const d = draw(options({ hearts: [0, 1, 2] }), 0.99);
    expect(d).toEqual({ options: [{ game: 'hearts', votes: 3 }], winner: 'hearts', disputed: false });
  });

  it('gives an option with M of N votes an M/N chance — even 3 to 1', () => {
    const o = options({ hearts: [0, 1, 2], euchre: [3] });
    expect(draw(o, 0).winner).toBe('hearts');
    expect(draw(o, 0.74).winner).toBe('hearts');
    expect(draw(o, 0.75).winner).toBe('euchre');
    expect(draw(o, 0.999).winner).toBe('euchre');
    expect(draw(o, 0.5).disputed).toBe(true);
  });

  it('draws the same result on every screen, from the room seed', () => {
    expect(drawRoll(1234, 3)).toBe(drawRoll(1234, 3));
    expect(drawRoll(1234, 3)).not.toBe(drawRoll(1234, 4));
    const rolls = Array.from({ length: 2000 }, (_, i) => drawRoll(99, i));
    const low = rolls.filter((r) => r < 0.25).length / rolls.length;
    expect(low).toBeGreaterThan(0.2);
    expect(low).toBeLessThan(0.3);
  });
});

describe('seating and the shuffle', () => {
  it('fills the empty chairs with the AI', () => {
    const s = arrange(7, [0, 1], 4);
    expect(s.filter((x) => x === null)).toHaveLength(2);
    expect([...s].filter((x) => x !== null).sort()).toEqual([0, 1]);
  });

  it('moves nobody when someone joins: the newcomer takes the next chair', () => {
    const before = arrange(11, [0, 1], 4);
    const after = arrange(11, [0, 1, 2], 4);
    expect(after.indexOf(0)).toBe(before.indexOf(0));
    expect(after.indexOf(1)).toBe(before.indexOf(1));
    expect(before[after.indexOf(2)]).toBeNull();
  });

  it('treats two seatings as the same if one is the other turned round the table', () => {
    expect(sameSeating([0, 1, null, null], [null, null, 0, 1])).toBe(true);
    expect(sameSeating([0, null, 1, null], [0, 1, null, null])).toBe(false);
    // Who is on your left matters: it is who you pass to.
    expect(sameSeating([0, 1, 2, null], [0, 2, 1, null])).toBe(false);
  });

  it('always moves to a different seating when there is one', () => {
    let seed = 5;
    let random = 0.1;
    for (let i = 0; i < 50; i++) {
      const next = reshuffle(seed, [0, 1, 2], 4, () => (random = (random * 9301 + 0.4927) % 1));
      expect(sameSeating(arrange(next, [0, 1, 2], 4), arrange(seed, [0, 1, 2], 4))).toBe(false);
      seed = next;
    }
  });

  it('does not loop for ever when every seating is the same', () => {
    expect(() => reshuffle(5, [0], 4, Math.random)).not.toThrow();
  });
});

describe('who deals first', () => {
  it('is drawn by lot in the first game, from every seat, the same for the same seed', () => {
    const seats = [null, 2, 0, 1];
    const counts = [0, 0, 0, 0];
    for (let seed = 0; seed < 4000; seed++) counts[firstDealer(null, seats, seed)]!++;
    // Each seat about a quarter of the time, AI seats included.
    for (const c of counts) expect(c).toBeGreaterThan(850);
    expect(firstDealer(null, seats, 77)).toBe(firstDealer(null, seats, 77));
    // Heads-up against an AI: you deal about half the time.
    const solo = [0, 0];
    for (let seed = 0; seed < 2000; seed++) solo[firstDealer(null, [0, null], seed)]!++;
    expect(solo[0]).toBeGreaterThan(900);
    expect(solo[1]).toBeGreaterThan(900);
  });

  it('is the winner of the last game, wherever they now sit', () => {
    const last = game([0, 1, 2, 3], { winners: [2], lastDealer: 0 });
    expect(firstDealer(last, [2, 3, 0, 1], 1)).toBe(0);
  });

  it('of several winners, is the first in rotation after the last dealer', () => {
    const partners = game([0, 1, 2, 3], { winners: [0, 2], lastDealer: 1 });
    expect(firstDealer(partners, [0, 1, 2, 3], 1)).toBe(2);
    const tie = game([0, 1, 2, 3], { winners: [1, 3], lastDealer: 3 });
    expect(firstDealer(tie, [0, 1, 2, 3], 1)).toBe(1);
  });

  it('is the seat an AI won from, when an AI won', () => {
    const ai = game([0, null, 1, null], { winners: [3], lastDealer: 0 });
    expect(firstDealer(ai, [0, null, 1], 1)).toBe(0);
  });

  it('falls back to the lot when a game was stopped early', () => {
    for (const seed of [1, 2, 3]) expect(firstDealer(game([1, 0, null, null]), [null, 1, 0, null], seed)).toBe(firstDealer(null, [null, 1, 0, null], seed));
  });
});

describe('the cast (plan 17)', () => {
  it('draws five different people (the most AIs beside one person: Oh Sh*t), at Medium, the same way for the same seed', () => {
    expect(CAST_SIZE).toBe(5);
    for (let seed = 0; seed < 300; seed++) {
      const cast = drawCast(seed);
      expect(cast).toHaveLength(CAST_SIZE);
      expect(new Set(cast.map((m) => m.name)).size).toBe(CAST_SIZE);
      expect(cast.every((m) => m.level === 'medium')).toBe(true);
      expect(drawCast(seed)).toEqual(cast);
    }
  });

  it('seats the cast in order in the AI seats, whoever sits where', () => {
    expect(seatCast([null, 0, null, null])).toEqual([0, null, 1, 2]);
    expect(seatCast([3, null])).toEqual([null, 0]);
    expect(seatCast([1, 0])).toEqual([null, null]);
  });

  it('keeps only a real cast: three different people from the pool, at real levels', () => {
    const ok = [
      { name: 'Gary', level: 'hard' },
      { name: 'Lori', level: 'medium' },
      { name: 'Jim', level: 'easy' },
    ];
    expect(cleanCast(ok)).toEqual(ok);
    // An older browser's Random or Chart is a Medium now.
    expect(cleanCast([ok[0], { name: 'Lori', level: 'chart' }, { name: 'Jim', level: 'random' }])).toEqual([ok[0], ok[1], { name: 'Jim', level: 'medium' }]);
    // One saved short of today's size is kept (three, from before five seats); one longer than a table needs is not.
    expect(cleanCast(ok.slice(0, 2))).toEqual(ok.slice(0, 2));
    expect(cleanCast([])).toBeNull();
    expect(cleanCast([...ok, ...['Lynn', 'Joey', 'Chuck'].map((name) => ({ name, level: 'hard' }))])).toBeNull();
    expect(cleanCast([ok[0], ok[0], ok[1]])).toBeNull();
    expect(cleanCast([{ name: 'Zeus', level: 'hard' }, ok[1], ok[2]])).toBeNull();
    expect(cleanCast([{ name: 'Gary', level: 'grandmaster' }, ok[1], ok[2]])).toBeNull();
    expect(cleanCast('Gary')).toBeNull();
  });

  it('fills a cast saved short of today’s size with the seed’s next names, keeping every member as it was', () => {
    const three = [
      { name: 'Gary', level: 'hard' as const },
      { name: 'Lori', level: 'easy' as const, partner: 'easy' as const },
      { name: 'Jim', level: 'medium' as const },
    ];
    for (let seed = 0; seed < 100; seed++) {
      const full = fullCast(three, seed);
      expect(full).toHaveLength(CAST_SIZE);
      expect(full.slice(0, 3)).toEqual(three);
      expect(new Set(full.map((m) => m.name)).size).toBe(CAST_SIZE);
      expect(full[3]!.level).toBe('medium');
      expect(fullCast(three, seed)).toEqual(full);
    }
    // A full cast is as it was; the table's own (castOf) is always full.
    const four = drawCast(7);
    expect(fullCast(four, 99)).toEqual(four);
    expect(castOf({ cast: three, seed: 5 })).toHaveLength(CAST_SIZE);
  });
});
