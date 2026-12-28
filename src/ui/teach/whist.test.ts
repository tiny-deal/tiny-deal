// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { viewFor } from '../../engine/germanWhist';
import { WHIST_REFERENCE, whistReplay } from '../whistStage';
import { CUE_MAX, cueFor } from './cue';
import { WHIST_CUES, type WhistSeen } from './whist';

/** What the learner sees at a step of the reference deal (src/ui/whistStage.ts). */
const seenAt = (step: number): WhistSeen => {
  const s = whistReplay(step);
  return { view: viewFor(s.game, 0), yourTurn: s.yourTurn, holdPile: s.holdPile };
};
const stepOf = (kind: string) => WHIST_REFERENCE.kinds.find((k) => k.kind === kind)!.step;
const cueAt = (step: number, level: 'teach' | 'remind' = 'teach') => cueFor(WHIST_CUES, seenAt(step), level)?.id ?? null;

describe('German Whist’s cues, through its reference deal (plan 22)', () => {
  it('fire at the moments they are about', () => {
    expect(cueAt(0)).toBe('gw.first-lead');
    expect(cueAt(stepOf('You follow for it'))).toBe('gw.follow');
    expect(cueAt(stepOf('You trump for it'))).toBe('gw.void');
    expect(cueAt(stepOf('The stock runs out: turn your tricks over'))).toBe('gw.turn-over');
    expect(cueAt(stepOf('You follow suit for points'))).toBe('gw.follow');
  });

  it('say nothing while it is not your move', () => {
    for (let step = 0; step <= WHIST_REFERENCE.steps; step++) {
      const s = whistReplay(step);
      if (!s.yourTurn && !s.holdPile) expect(cueAt(step)).toBeNull();
    }
  });

  it('at Remind me, say only the rules, as they bite', () => {
    expect(cueAt(0, 'remind')).toBeNull();
    expect(cueAt(stepOf('You trump for it'), 'remind')).toBe('gw.void');
    expect(cueAt(stepOf('The stock runs out: turn your tricks over'), 'remind')).toBeNull();
  });

  it('cover every move of yours with something to say at Teach me', () => {
    for (let step = 0; step <= WHIST_REFERENCE.steps; step++) if (whistReplay(step).yourTurn) expect(cueAt(step)).not.toBeNull();
  });

  it('say every line in a phone’s two lines', () => {
    for (const c of WHIST_CUES) for (let step = 0; step <= WHIST_REFERENCE.steps; step++) if (c.when(seenAt(step))) expect(c.say(seenAt(step)).length).toBeLessThanOrEqual(CUE_MAX);
  });
});
