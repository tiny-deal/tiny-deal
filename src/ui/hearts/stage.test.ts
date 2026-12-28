// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { HEARTS_REFERENCE, heartsReplay } from './stage';

describe('Hearts’ reference match (docs/plans/21-reference-matches.md)', () => {
  const ref = HEARTS_REFERENCE;
  const at = (kind: string) => heartsReplay(ref.kinds.find((k) => k.kind === kind)!.step, false);

  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= ref.steps; step++) heartsReplay(step, false);
    expect(heartsReplay(ref.steps, false).game.phase).toBe('over');
  });

  it('opens each pass of yours as you choose it, in every direction', () => {
    for (const [kind, direction] of [['Your pass to the left', 'left'], ['Your pass to the right', 'right'], ['Your pass across', 'across']] as const) {
      const s = at(kind);
      expect(s.yourTurn && s.game.phase === 'pass' && s.game.direction === direction).toBe(true);
    }
  });

  it('holds a moon shot and a hand with no pass', () => {
    expect(at('Someone shoots the moon').game.results.some((r) => r.shooter !== null)).toBe(true);
    expect(at('A hand with no pass').game.direction).toBe('hold');
  });

  it('is at its most crowded with a trick lying in the middle', () => {
    expect(heartsReplay(ref.crowded, false).shownTrick?.plays.length).toBe(4);
  });
});
