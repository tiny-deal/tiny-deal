// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { heartsView } from '../../engine/hearts';
import { HEARTS_REFERENCE, heartsReplay } from '../hearts/stage';
import { CUE_MAX, cueFor } from './cue';
import { HEARTS_CUES, type HeartsSeen } from './hearts';

const seenAt = (step: number): HeartsSeen => {
  const s = heartsReplay(step, false);
  return { view: heartsView(s.game, 0), yourTurn: s.yourTurn };
};
const stepOf = (kind: string) => HEARTS_REFERENCE.kinds.find((k) => k.kind === kind)!.step;
const cueAt = (step: number, level: 'teach' | 'remind' = 'teach') => cueFor(HEARTS_CUES, seenAt(step), level)?.id ?? null;

describe('Hearts’ cues, through its reference match (plan 22)', () => {
  it('fire at the moments they are about', () => {
    expect(cueAt(stepOf('Your pass to the left'))).toBe('hearts.pass');
    expect(cueAt(stepOf('You lead the 2♣'))).toBe('hearts.open');
    expect(cueAt(stepOf('You follow suit'))).toBe('hearts.follow');
    expect(['hearts.void', 'hearts.first-trick-void']).toContain(cueAt(stepOf('You throw off a heart')));
  });
  it('say something at every move of yours, and nothing at another’s', () => {
    for (let step = 0; step <= HEARTS_REFERENCE.steps; step++) {
      const s = heartsReplay(step, false);
      if (s.yourTurn) expect(cueAt(step)).not.toBeNull();
      else expect(cueAt(step)).toBeNull();
    }
  });
  it('at Remind me, say only the rules', () => {
    expect(cueAt(stepOf('Your pass to the left'), 'remind')).toBeNull();
  });
  it('say every line in a phone’s two lines', () => {
    for (let step = 0; step <= HEARTS_REFERENCE.steps; step++) for (const c of HEARTS_CUES) if (c.when(seenAt(step))) expect(c.say(seenAt(step)).length).toBeLessThanOrEqual(CUE_MAX);
  });
});
