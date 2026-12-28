// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Knockout Whist's knobs: what its player on the shared engine (player.ts) is driven by, and the three levels as presets
 * of them. Easy, Medium and Hard differ in nothing else.
 */
import type { KnobFile } from '../engine/knobs';

export type KnockoutWhistKnobs = {
  /** Imagined deals for each decision. 0: the policy alone. */
  deals: number;
  /** Whether the imagined hands keep who has shown out of a suit. */
  reads: boolean;
  /** How readily it makes a choice that looked a little worse (0: never), in shares of the game. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (engine/beat.ts). Null: none. */
  thinkMs: number | null;
};

const HARD: KnockoutWhistKnobs = { deals: 64, reads: true, slips: 0, thinkMs: null };
const MEDIUM: KnockoutWhistKnobs = { ...HARD, deals: 8, slips: 0.03 };
const EASY: KnockoutWhistKnobs = { ...MEDIUM, deals: 2, reads: false, slips: 0.12 };

export const KNOCKOUT_WHIST: KnobFile<KnockoutWhistKnobs> = {
  game: 'knockout-whist',
  knobs: [
    { key: 'deals', label: 'Deals a choice', about: 'How many ways the other hands could lie it imagines for each decision, each choice played out to the end of the hand. 0: it plays by rule.', kind: 'integer', min: 0, max: 128 },
    { key: 'reads', label: 'Reads the table', about: 'It imagines the other hands with what the table has shown kept: who has shown out of a suit.', kind: 'boolean' },
    { key: 'slips', label: 'Slips', about: 'How readily it makes a choice that looked a little worse than its best, in shares of the game (a player left with three others has a quarter): one that looked much worse it almost never does. 0: never.', kind: 'number', min: 0, max: 1, step: 0.01 },
    { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
  ],
  presets: { easy: EASY, medium: MEDIUM, hard: HARD },
};
