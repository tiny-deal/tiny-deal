// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { knockoutWhistSpec, type Action } from '../engine/knockoutWhist';
import { rulesToDeal } from './dealRules';
import { playedTo } from './playedTo';

describe('a seed played up to a step', () => {
  // The address in docs/architecture.md: if a rule or the policy moves this, find another seed and change it there too.
  it('is the same game every time, and Knockout Whist’s opens at the last trick before you are spared', async () => {
    const deal = { seed: 1071, dealer: 3, actions: [rulesToDeal('knockout-whist', { dog: 'card' })] };
    const actions = (await playedTo('knockout-whist', deal, 25)) as Action[];
    expect(actions).toHaveLength(25);
    expect(await playedTo('knockout-whist', deal, 25)).toEqual(actions);
    const state = knockoutWhistSpec.replay({ ...deal, actions });
    expect(state.hands.map((h) => h.length)).toEqual([1, 1, 1, 1]);
    const next = knockoutWhistSpec.replay({ ...deal, actions: (await playedTo('knockout-whist', deal, 30)) as Action[] });
    expect(next.dogs).toEqual([true, false, false, false]);
  });
});
