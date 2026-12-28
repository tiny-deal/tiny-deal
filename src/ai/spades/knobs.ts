// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Spades's knobs: what its player on the shared engine (player.ts) is driven by, and the three levels as presets
 * of them. Easy, Medium and Hard differ in nothing else.
 */
import type { KnobFile } from '../engine/knobs';

export type SpadesKnobs = {
  /** Imagined deals for each decision. 0: the policy alone. */
  deals: number;
  /** Whether the imagined hands keep who has shown out of a suit. */
  reads: boolean;
  /** How readily it makes a choice that looked a little worse (0: never), in points: a trick bid is 10. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (engine/beat.ts). Null: none. */
  thinkMs: number | null;
};

const HARD: SpadesKnobs = { deals: 40, reads: true, slips: 0, thinkMs: null };
const MEDIUM: SpadesKnobs = { ...HARD, deals: 8, slips: 3 };
const EASY: SpadesKnobs = { ...MEDIUM, deals: 3, reads: false, slips: 6 };

export const SPADES: KnobFile<SpadesKnobs> = {
  game: 'spades',
  knobs: [
    { key: 'deals', label: 'Deals a choice', about: 'How many ways the other hands could lie it imagines for each decision, each choice played out to the end of the hand. 0: it plays by rule.', kind: 'integer', min: 0, max: 128 },
    { key: 'reads', label: 'Reads the table', about: 'It imagines the other hands with what the table has shown kept: who has shown out of a suit.', kind: 'boolean' },
    { key: 'slips', label: 'Slips', about: 'How readily it makes a choice that looked a little worse than its best, in points: one that looked much worse it almost never does. 0: never.', kind: 'number', min: 0, max: 40, step: 0.5 },
    { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
  ],
  presets: { easy: EASY, medium: MEDIUM, hard: HARD },
};
