// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { poseIn } from './trickMotion';
import { cardsPlayed, trickView, wonTricks } from './trickView';

const live = [{ seat: 1, card: 'QS' }, { seat: 2, card: 'KS' }] as const;
const done = { plays: [...live, { seat: 3, card: 'AS' }, { seat: 0, card: '2S' }], winner: 3 } as const;

describe('trickView', () => {
  it('shows the finished trick while it is shown, with its winner', () => {
    const v = trickView(4, [], done);
    expect(v.plays).toBe(done.plays);
    expect(v.winner).toBe(3);
  });
  it('holds the swept trick\'s poses once the engine has emptied it', () => {
    const v = trickView(4, [], null, done.plays);
    expect(v.plays).toEqual([]);
    expect(v.posePlays).toBe(done.plays);
  });
  it('never moves an earlier card when a later one is played', () => {
    const before = poseIn(4, trickView(4, live, null).posePlays, 1);
    const after = poseIn(4, trickView(4, [...live, { seat: 3, card: 'AS' }], null).posePlays, 1);
    expect(after).toEqual(before);
  });
});

describe('wonTricks', () => {
  const next = { plays: [{ seat: 3, card: '2C' as const }], winner: 3 };
  it("holds a seat's tricks, less the one still shown in the middle", () => {
    expect(wonTricks([done, next], cardsPlayed, null, 3)).toEqual([cardsPlayed(done), ['2C']]);
    expect(wonTricks([done, next], cardsPlayed, ['2C'], 3)).toEqual([cardsPlayed(done)]);
    expect(wonTricks([done, next], cardsPlayed, null, 1)).toEqual([]);
  });
});
