// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t's knobs (docs/backlog.md, phase A): what its player on the shared engine (player.ts) is driven by, and its
 * presets. The first game born on the engine: its levels were set by these knobs from the start, and the ladder
 * between them checked in the league (docs/notebook.md).
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type OhShtKnobs = {
  /** Imagined deals for each card. 0: the policy alone. */
  deals: number;
  /** Imagined deals for each bid it might make. 0: it bids by the count. */
  bidDeals: number;
  /** Whether the imagined hands keep who has shown out of a suit. */
  reads: boolean;
  /** How readily it makes a choice that looked a little worse (0: never), in points. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (onBeat.ts). Null: none. */
  thinkMs: number | null;
};

export const OH_SHT_KNOBS: readonly Knob[] = [
  { key: 'deals', label: 'Deals a card', about: 'How many ways the other hands could lie it imagines for each card it might play, each played out to the end of the hand. 0: it plays by rule.', kind: 'integer', min: 0, max: 128 },
  { key: 'bidDeals', label: 'Deals a bid', about: 'How many imagined deals it plays out for each bid it might make, to see how often each is made. 0: it bids by counting its likely tricks.', kind: 'integer', min: 0, max: 128 },
  { key: 'reads', label: 'Reads the table', about: 'It imagines the other hands with what the table has shown kept: who has shown out of a suit.', kind: 'boolean' },
  { key: 'slips', label: 'Slips', about: 'How readily it makes a bid or plays a card that looked a little worse than its best, in points: one that looked much worse it almost never does. 0: never.', kind: 'number', min: 0, max: 8, step: 0.1 },
  { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
];

/** Hard: dozens of imagined deals for every card and every bid, the table read, no slips. */
const HARD: OhShtKnobs = { deals: 32, bidDeals: 48, reads: true, slips: 0, thinkMs: null };

/** Medium: a handful of deals a card and a bid, the table read, the odd slip. */
const MEDIUM: OhShtKnobs = { ...HARD, deals: 8, bidDeals: 12, slips: 1 };

/** Easy: two deals a card, the bid by the count, the table forgotten, more slips. */
const EASY: OhShtKnobs = { ...MEDIUM, deals: 2, bidDeals: 0, reads: false, slips: 3 };

export const OH_SHT: KnobFile<OhShtKnobs> = { game: 'oh-sht', knobs: OH_SHT_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
