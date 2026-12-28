// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { EUCHRE_REFERENCE, euchreReplay } from './stage';

describe('Euchre’s reference match (docs/plans/21-reference-matches.md)', () => {
  const ref = EUCHRE_REFERENCE;
  const at = (kind: string) => euchreReplay(ref.kinds.find((k) => k.kind === kind)!.step, false);

  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= ref.steps; step++) euchreReplay(step, false);
    expect(euchreReplay(ref.steps, false).game.phase).toBe('over');
  });

  it('opens each bid of yours as you face it, the stuck Dealer’s too', () => {
    expect(at('Round one: order it up, or pass').game.phase).toBe('bid1');
    const stuck = at('Round two, stuck as Dealer');
    expect(stuck.yourTurn && stuck.game.phase === 'bid2' && stuck.game.dealer === 0).toBe(true);
    expect(at('Your discard as Dealer').game.phase).toBe('discard');
  });

  it('holds a loner of yours and one you sit out', () => {
    expect(at('You go alone').yourTurn).toBe(true);
    expect(at('You sit out: your partner goes alone').game.sittingOut).toBe(0);
  });
});
