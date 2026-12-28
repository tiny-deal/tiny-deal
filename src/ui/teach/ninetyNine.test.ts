// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ninetyNineView } from '../../engine/ninetyNine';
import { NINETY_NINE_REFERENCE, ninetyNineReplay } from '../ninetyNine/stage';
import { CUE_MAX, cueFor } from './cue';
import { NINETY_NINE_CUES, type NinetyNineSeen } from './ninetyNine';

const seenAt = (step: number): NinetyNineSeen => {
  const s = ninetyNineReplay(step, false);
  return { view: ninetyNineView(s.game, 0), yourTurn: s.yourTurn };
};
const stepOf = (kind: string) => NINETY_NINE_REFERENCE.kinds.find((k) => k.kind === kind)!.step;
const cueAt = (step: number, level: 'teach' | 'remind' = 'teach') => cueFor(NINETY_NINE_CUES, seenAt(step), level)?.id ?? null;

describe('Ninety-Nine’s cues, through its reference match (plan 22)', () => {
  it('fire at the moments they are about', () => {
    expect(cueAt(stepOf('Your bid: three cards set aside'))).toBe('nn.bid');
    expect(cueAt(stepOf('The declaration round: declare, reveal, or pass'))).toBe('nn.declare');
    expect(cueAt(stepOf('You follow suit'))).toBe('nn.follow');
  });
  it('say something at every move of yours, and nothing at another’s', () => {
    for (let step = 0; step <= NINETY_NINE_REFERENCE.steps; step++) {
      const s = ninetyNineReplay(step, false);
      if (s.yourTurn) expect(cueAt(step)).not.toBeNull();
      else expect(cueAt(step)).toBeNull();
    }
  });
  it('say every line in a phone’s two lines', () => {
    for (let step = 0; step <= NINETY_NINE_REFERENCE.steps; step++) for (const c of NINETY_NINE_CUES) if (c.when(seenAt(step))) expect(c.say(seenAt(step)).length).toBeLessThanOrEqual(CUE_MAX);
  });
});
