/**
 * __Label__'s knobs: what its player on the shared engine (player.ts) is driven by, and the three levels as presets
 * of them. Easy, Medium and Hard differ in nothing else.
 */
import type { KnobFile } from '../engine/knobs';

export type __Name__Knobs = {
  /** Imagined deals for each decision. 0: the policy alone. */
  deals: number;
  /** Whether the imagined hands keep who has shown out of a suit. */
  reads: boolean;
  /** How readily it makes a choice that looked a little worse (0: never), in points. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (engine/beat.ts). Null: none. */
  thinkMs: number | null;
};

const HARD: __Name__Knobs = { deals: 40, reads: true, slips: 0, thinkMs: null };
const MEDIUM: __Name__Knobs = { ...HARD, deals: 8, slips: 0.15 };
const EASY: __Name__Knobs = { ...MEDIUM, deals: 2, reads: false, slips: 0.6 };

export const __CONST__: KnobFile<__Name__Knobs> = {
  game: '__key__',
  knobs: [
    { key: 'deals', label: 'Deals a choice', about: 'How many ways the other hands could lie it imagines for each decision, each choice played out to the end of the hand. 0: it plays by rule.', kind: 'integer', min: 0, max: 128 },
    { key: 'reads', label: 'Reads the table', about: 'It imagines the other hands with what the table has shown kept: who has shown out of a suit.', kind: 'boolean' },
    { key: 'slips', label: 'Slips', about: 'How readily it makes a choice that looked a little worse than its best, in points: one that looked much worse it almost never does. 0: never.', kind: 'number', min: 0, max: 4, step: 0.05 },
    { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
  ],
  presets: { easy: EASY, medium: MEDIUM, hard: HARD },
};
