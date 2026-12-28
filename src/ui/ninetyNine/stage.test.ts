// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { NINETY_NINE_REFERENCE, ninetyNineReplay } from './stage';

describe('Ninety-Nine’s reference match (docs/plans/21-reference-matches.md)', () => {
  const ref = NINETY_NINE_REFERENCE;
  const at = (kind: string) => ninetyNineReplay(ref.kinds.find((k) => k.kind === kind)!.step, false);

  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= ref.steps; step++) ninetyNineReplay(step, false);
    expect(ninetyNineReplay(ref.steps, false).game.phase).toBe('over');
  });

  it('opens your bid and your answer to the declaration round as you make them', () => {
    expect(at('Your bid: three cards set aside').game.phase).toBe('bid');
    const d = at('The declaration round: declare, reveal, or pass');
    expect(d.yourTurn && d.game.phase === 'declare').toBe(true);
  });

  it('holds a declaration and a revelation, yours and another’s', () => {
    expect(at('You declare').game.declaration).toBe('declare');
    expect(at('You reveal').game.declaration).toBe('reveal');
    expect(at('Another reveals: their hand on the table').game.declarer).not.toBe(0);
  });
});
