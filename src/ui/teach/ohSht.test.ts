// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ohShtView } from '../../engine/ohSht';
import { OH_SHT_REFERENCE, ohShtReplay } from '../ohSht/stage';
import { CUE_MAX, cueFor } from './cue';
import { OH_SHT_CUES, type OhShtSeen } from './ohSht';

const seenAt = (step: number): OhShtSeen => {
  const s = ohShtReplay(step, false);
  return { view: ohShtView(s.game, 0), yourTurn: s.yourTurn };
};
const stepOf = (kind: string) => OH_SHT_REFERENCE.kinds.find((k) => k.kind === kind)!.step;
const cueAt = (step: number, level: 'teach' | 'remind' = 'teach') => cueFor(OH_SHT_CUES, seenAt(step), level)?.id ?? null;

describe('Oh Sh*t’s cues, through its reference match (plan 22)', () => {
  it('fire at the moments they are about', () => {
    expect(cueAt(stepOf('Your bid'))).toBe('os.bid');
    expect(cueAt(stepOf('Your bid as the stuck Dealer'))).toBe('os.stuck');
    expect(cueAt(stepOf('You trump in'))).toBe('os.void');
    expect(cueAt(stepOf('You follow suit'))).toBe('os.follow');
    expect(cueAt(stepOf('Your lead'))).toBe('os.lead');
  });
  it('say something at every move of yours, and nothing at another’s', () => {
    for (let step = 0; step <= OH_SHT_REFERENCE.steps; step++) {
      const s = ohShtReplay(step, false);
      if (s.yourTurn) expect(cueAt(step)).not.toBeNull();
      else expect(cueAt(step)).toBeNull();
    }
  });
  it('say every line in a phone’s two lines', () => {
    for (let step = 0; step <= OH_SHT_REFERENCE.steps; step++) for (const c of OH_SHT_CUES) if (c.when(seenAt(step))) expect(c.say(seenAt(step)).length).toBeLessThanOrEqual(CUE_MAX);
  });
});
