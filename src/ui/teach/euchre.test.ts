// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { euchreView } from '../../engine/euchre';
import { EUCHRE_REFERENCE, euchreReplay } from '../euchre/stage';
import { CUE_MAX, cueFor } from './cue';
import { EUCHRE_CUES, type EuchreSeen } from './euchre';

const seenAt = (step: number): EuchreSeen => {
  const s = euchreReplay(step, false);
  return { view: euchreView(s.game, 0), yourTurn: s.yourTurn };
};
const stepOf = (kind: string) => EUCHRE_REFERENCE.kinds.find((k) => k.kind === kind)!.step;
const cueAt = (step: number, level: 'teach' | 'remind' = 'teach') => cueFor(EUCHRE_CUES, seenAt(step), level)?.id ?? null;

describe('Euchre’s cues, through its reference match (plan 22)', () => {
  it('fire at the moments they are about', () => {
    expect(cueAt(stepOf('Round one: order it up, or pass'))).toBe('euchre.order-up');
    expect(cueAt(stepOf('Round one as Dealer: pick it up, or pass'))).toBe('euchre.pick-up');
    expect(cueAt(stepOf('Round two: name trump, or pass'))).toBe('euchre.call');
    expect(cueAt(stepOf('Round two, stuck as Dealer'))).toBe('euchre.stuck');
    expect(cueAt(stepOf('Your discard as Dealer'))).toBe('euchre.discard');
  });
  it('say something at every move of yours, and nothing at another’s', () => {
    for (let step = 0; step <= EUCHRE_REFERENCE.steps; step++) {
      const s = euchreReplay(step, false);
      if (s.yourTurn) expect(cueAt(step)).not.toBeNull();
      else expect(cueAt(step)).toBeNull();
    }
  });
  it('say every line in a phone’s two lines', () => {
    for (let step = 0; step <= EUCHRE_REFERENCE.steps; step++) for (const c of EUCHRE_CUES) if (c.when(seenAt(step))) expect(c.say(seenAt(step)).length).toBeLessThanOrEqual(CUE_MAX);
  });
});
