// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { newEuchreGame } from '../engine/euchre';
import { newHeartsGame } from '../engine/hearts';
import { newNinetyNineGame } from '../engine/ninetyNine';
import { euchrePrimary } from './euchre/narration';
import { heartsPrimary } from './hearts/narration';
import { ninetyNinePrimary } from './ninetyNine/narration';
import { seatText } from './seatText';

describe('seatText', () => {
  const { name, does, verb } = seatText<0 | 1 | 2>({ 0: 'You', 1: 'West', 2: 'East' }, 0);

  it('gives you the bare verb and everyone else the third person', () => {
    expect(does(0, 'deal')).toBe('You deal');
    expect(does(1, 'deal')).toBe('West deals');
    expect(does(0, 'take')).toBe('You take');
    expect(does(2, 'win')).toBe('East wins');
  });

  it('takes an irregular third person', () => {
    expect(does(0, 'are', 'is')).toBe('You are');
    expect(does(1, 'are', 'is')).toBe('West is');
  });

  it('hands back the parts on their own', () => {
    expect(name(1)).toBe('West');
    expect(verb(0, 'deal')).toBe('deal');
    expect(verb(1, 'deal')).toBe('deals');
  });
});

/**
 * The line that was wrong in three games at once. Each game's dealer rotates,
 * so drive it with you in the chair: "You deals." is what shipped.
 */
describe('the dealing line agrees with its seat', () => {
  it('in Hearts', () => {
    const you = heartsPrimary({ ...newHeartsGame(1, 3), dealer: 0 }, null, false, true, 0);
    const them = heartsPrimary({ ...newHeartsGame(1, 3), dealer: 1 }, null, false, true, 0);
    expect(you.text).toBe('You deal.');
    expect(them.text).toBe('West deals.');
  });

  it('in Ninety-Nine', () => {
    const you = ninetyNinePrimary({ ...newNinetyNineGame(1, 2), dealer: 0 }, null, false, true, 0);
    const them = ninetyNinePrimary({ ...newNinetyNineGame(1, 2), dealer: 2 }, null, false, true, 0);
    expect(you.text).toBe('You deal.');
    expect(them.text).toBe('East deals.');
  });

  it('in Euchre', () => {
    const you = euchrePrimary({ ...newEuchreGame(1, 3), dealer: 0 }, null, false, true);
    const them = euchrePrimary({ ...newEuchreGame(1, 3), dealer: 3 }, null, false, true);
    expect(you.text).toBe('You deal.');
    expect(them.text).toBe('East deals.');
  });
});
