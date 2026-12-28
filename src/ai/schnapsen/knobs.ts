// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen's knobs (docs/backlog.md, phase A): what its player on the shared engine (player.ts) is driven by, and
 * its presets. Schnapsen's first search: its Hard had been Medium's heuristic with a lighter rule for closing.
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type SchnapsenKnobs = {
  /** Imagined deals for each action it weighs. */
  deals: number;
  informed: boolean;
  closing: boolean;
  exchange: boolean;
  /** How readily it takes an action that looked a little worse (0: never), in game points. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (onBeat.ts). Null: none. */
  thinkMs: number | null;
};

export const SCHNAPSEN_KNOBS: readonly Knob[] = [
  { key: 'deals', label: 'Deals an action', about: 'How many ways the opponent’s hand and the talon could lie it imagines for each action it weighs, each played out by the Medium heuristic for both seats.', kind: 'integer', min: 1, max: 256 },
  { key: 'informed', label: 'Reads the table', about: 'It imagines the opponent holding what the table has shown it holds: the trump card it drew, the partner of a marriage it declared.', kind: 'boolean' },
  { key: 'closing', label: 'Weighs closing', about: 'It weighs closing the talon as one of its choices. Off: it closes only as the heuristic would.', kind: 'boolean' },
  { key: 'exchange', label: 'Weighs the exchange', about: 'It weighs exchanging the trump Jack for the face-up trump as one of its choices. Off: the heuristic decides.', kind: 'boolean' },
  {
    key: 'slips',
    label: 'Slips',
    about: 'How readily it takes an action that looked a little worse than its best, in game points: one that looked much worse it almost never takes. 0: never.',
    kind: 'number',
    min: 0,
    max: 2,
    step: 0.05,
  },
  { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
];

const HARD: SchnapsenKnobs = { deals: 32, informed: true, closing: true, exchange: true, slips: 0, thinkMs: null };

/** Medium: a few deals an action, the table remembered, closing and the exchange left to the heuristic, the odd slip. */
const MEDIUM: SchnapsenKnobs = { ...HARD, deals: 6, closing: false, exchange: false, slips: 0.75 };

/** Easy: two deals an action, the table forgotten, more slips. */
const EASY: SchnapsenKnobs = { ...MEDIUM, deals: 2, informed: false, slips: 1.15 };

export const SCHNAPSEN: KnobFile<SchnapsenKnobs> = { game: 'schnapsen', knobs: SCHNAPSEN_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
