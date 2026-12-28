// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { cueFor, cueOf, forgetShown, noteShown, QUIET_AFTER, type Cue } from './cue';

const cues: Cue<number>[] = [
  { id: 'rule', level: 'remind', when: (n) => n > 0, say: () => 'a rule' },
  { id: 'teach', level: 'teach', when: () => true, say: () => 'what happens' },
  { id: 'broken', level: 'teach', when: () => { throw new Error('boom'); }, say: () => '' },
];

describe('the cue layer (plan 22)', () => {
  it('shows the first that fires, at the level asked', () => {
    expect(cueFor(cues, 1, 'teach')?.id).toBe('rule');
    expect(cueFor(cues, 0, 'teach')?.id).toBe('teach');
    expect(cueFor(cues, 0, 'remind')).toBeNull();
    expect(cueFor(cues, 1, 'off')).toBeNull();
  });
  it('never lets a failing cue take the game down (rule 9)', () => {
    expect(cueFor([cues[2]!], 0, 'teach')).toBeNull();
  });
  it('thins out: a cue shown on enough of your moves goes quiet, and the next one speaks', () => {
    forgetShown();
    for (let i = 0; i < QUIET_AFTER; i++) {
      expect(cueOf(cues, 1, 'teach')?.id).toBe('rule');
      noteShown('rule');
    }
    expect(cueOf(cues, 1, 'teach')?.id).toBe('teach');
    forgetShown();
    expect(cueOf(cues, 1, 'teach')?.id).toBe('rule');
  });
});
