// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { WHIST_REFERENCE, whistReplay } from './whistStage';

describe('German Whist’s reference deal (docs/plans/21-reference-matches.md)', () => {
  const ref = WHIST_REFERENCE;
  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= ref.steps; step++) whistReplay(step);
    expect(whistReplay(ref.steps).game.phase).toBe('over');
  });
  it('holds the build tricks for turning over when the stock runs out', () => {
    const s = whistReplay(ref.kinds.find((k) => k.kind === 'The stock runs out: turn your tricks over')!.step);
    expect(s.holdPile && !s.yourTurn).toBe(true);
  });
  it('opens your plays as you make them', () => {
    expect(whistReplay(ref.kinds.find((k) => k.kind === 'You trump for it')!.step).yourTurn).toBe(true);
  });
});
