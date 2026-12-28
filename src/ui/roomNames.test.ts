// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { GameView, PersonView, RoomView } from '../rooms/protocol';
import { aiLines, aiName, aiPhrase, awayNote, coverName, endingNote, roomSeatNames } from './roomNames';

const game = (seed: number, seats: (number | null)[]): GameView => ({
  number: 0,
  game: 'hearts',
  seed,
  seats,
  dealer: 0,
  dealt: true,
  draw: { options: [], winner: 'hearts', disputed: false },
  rules: {}, over: false,
  winners: null,
  winnerSeats: null,
  levels: [],
  names: [],
});

describe('AI names', () => {
  it('never seats the same name twice at a table', () => {
    for (let seed = 0; seed < 500; seed++) {
      const g = game(seed, [0, null, null, null]);
      const names = [1, 2, 3].map((s) => aiName(g, s));
      expect(new Set(names).size).toBe(3);
    }
  });

  it('draws Jim about twice as often as anyone else', () => {
    const count = new Map<string, number>();
    for (let seed = 0; seed < 6000; seed++) {
      const name = aiName(game(seed, [0, null]), 1);
      count.set(name, (count.get(name) ?? 0) + 1);
    }
    const jim = count.get('Jim')!;
    const gary = count.get('Gary')!;
    expect(jim / gary).toBeGreaterThan(1.6);
    expect(jim / gary).toBeLessThan(2.5);
    expect(count.has('Dee')).toBe(false);
  });
});

describe('AI seat labels at seating (the AI picker)', () => {
  it('is the name over the level, with no parentheses', () => {
    expect(aiLines('Theresa', 'Hard')).toEqual({ top: 'Theresa', bottom: 'Hard' });
  });
  it('reads as a phrase in a sentence', () => {
    expect(aiPhrase('Gary', 'Medium')).toBe('Gary, Medium');
  });
});

describe('what the table says of the people at it', () => {
  const person = (id: number, name: string, extra: Partial<PersonView> = {}): PersonView => ({ id, name, role: 'seated', ready: false, vote: null, stop: false, onward: false, levels: {}, ...extra });
  const view = (...people: PersonView[]) => ({ people }) as RoomView;
  const g = game(7, [0, 1, null, 2]);
  const seats = ['You', 'W', 'N', 'E'];

  it('names the AI covering somebody away, on their seat too, until they are back', () => {
    const cover = coverName(g, 1, [person(0, 'Remy'), person(1, 'Sam'), person(2, 'Jo')]);
    const away = view(person(0, 'Remy'), person(1, 'Sam', { role: 'lapsed' }), person(2, 'Jo'));
    expect(awayNote(away, g, 0)).toBe(`Sam is away. ${cover} is covering`);
    expect(roomSeatNames(away, g, 0, seats)).toEqual(['You', cover, aiName(g, 2), 'Jo']);
    const back = view(person(0, 'Remy'), person(1, 'Sam'), person(2, 'Jo'));
    expect(awayNote(back, g, 0)).toBeNull();
    expect(roomSeatNames(back, g, 0, seats)[1]).toBe('Sam');
  });

  it('never covers under a name somebody at the table has', () => {
    for (let seed = 0; seed < 300; seed++) {
      const t = game(seed, [0, 1, null, 2]);
      const people = [person(0, 'Remy'), person(1, 'Gary'), person(2, 'Lori')];
      const covers = [0, 1, 3].map((seat) => coverName(t, seat, people));
      expect(new Set(covers).size).toBe(3);
      for (const taken of ['Gary', 'Lori', aiName(t, 2)]) expect(covers).not.toContain(taken);
    }
  });

  it('names one person who votes to end the game, and counts more', () => {
    const [a, s, j] = [person(0, 'Remy'), person(1, 'Sam', { stop: true }), person(2, 'Jo')];
    expect(endingNote(view(a, s, j), g, 0)).toBe('Sam votes to end the game');
    expect(endingNote(view(a, s, j), g, 1)).toBe('You vote to end the game');
    expect(endingNote(view(a, s, { ...j, stop: true }), g, 0)).toBe('2 of 3 would end the game');
    expect(endingNote(view(a), g, 0)).toBeNull();
  });
});
