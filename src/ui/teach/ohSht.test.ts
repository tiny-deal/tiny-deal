// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ohShtView } from '../../engine/ohSht';
import { OH_SHT_REFERENCE, ohShtReplay } from '../ohSht/stage';
import { CUE_MAX, cueFor } from './cue';
import { OH_SHT_CUES, type OhShtSeen } from './ohSht';

const seenAt = (step: number, scoring?: 'glassman'): OhShtSeen => {
  const s = ohShtReplay(step, false, scoring);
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
  it('say what a zero is worth where the table scores it its own way', () => {
    const seen = seenAt(stepOf('Your bid'), 'glassman');
    expect(cueFor(OH_SHT_CUES, seen, 'teach')!.say(seen)).toContain(`(${5 + seen.view.size} for 0)`);
  });
  it('say a missed bid’s tricks still score, by the Alternate scoring alone', () => {
    const cue = (scoring?: 'glassman') => {
      const seen = seenAt(stepOf('Your lead'), scoring);
      const over = { ...seen, view: { ...seen.view, tricksWon: seen.view.tricksWon.map((n, s) => (s === 0 ? seen.view.bids[0]! + 1 : n)) as unknown as typeof seen.view.tricksWon } };
      const c = cueFor(OH_SHT_CUES, over, 'teach')!;
      expect(c.say(over).length).toBeLessThanOrEqual(CUE_MAX);
      return c.id;
    };
    expect(cue('glassman')).toBe('os.lead.missed');
    expect(cue()).toBe('os.lead');
  });
  it('say every line in a phone’s two lines', () => {
    for (let step = 0; step <= OH_SHT_REFERENCE.steps; step++) for (const scoring of [undefined, 'glassman'] as const) for (const c of OH_SHT_CUES) if (c.when(seenAt(step, scoring))) expect(c.say(seenAt(step, scoring)).length).toBeLessThanOrEqual(CUE_MAX);
  });
});
