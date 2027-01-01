// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's knobs (docs/backlog.md, phase A): what its player (player.ts) is driven by, and its presets. One
 * player at every level; what makes Medium and Easy weaker is what makes a person weaker, as in Hearts: they misjudge,
 * and Easy forgets which cards are gone. How the presets were set: docs/notebook.md, entry 208.
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type OceansKnobs = {
  /** It knows what is left in each deck (every card gone has been face up). Off: it supposes any cards not on the table. */
  counts: boolean;
  /** How far off it judges a draw, in chances of winning the game (one standard deviation). */
  misjudges: number;
  /** How much better than it is a draw looks to it, in chances of winning the game. */
  nerve: number;
  /** A decision's clock, in milliseconds (onBeat.ts). It never needs one: a look takes a few thousandths of a second. */
  thinkMs: number | null;
};

export const OCEANS_KNOBS: readonly Knob[] = [
  { key: 'counts', label: 'Counts the cards', about: 'It knows what is left in each deck, since every card gone has been face up. Off: it forgets, and supposes any cards not on the table.', kind: 'boolean' },
  { key: 'misjudges', label: 'Misjudges', about: 'How far off it judges a draw, in chances of winning the game: a close choice sometimes goes wrong, a clear one almost never. 0: never off.', kind: 'number', min: 0, max: 0.5, step: 0.01 },
  { key: 'nerve', label: 'Nerve', about: 'How much better than it is a draw looks to it, in chances of winning the game. Above 0 it fights longer than it should; below, it gives up sooner.', kind: 'number', min: -0.3, max: 0.3, step: 0.01 },
  { key: 'thinkMs', label: 'Thinking time', about: 'Unused: it answers in a few thousandths of a second.', kind: 'integer', min: 50, max: 4000, optional: true },
];

/**
 * Nerve goes with misjudging: a fold is final and a draw is not, so a player as often wrong either way would fold far
 * too soon, having only to be wrong once in a hand.
 */
const HARD: OceansKnobs = { counts: true, misjudges: 0, nerve: 0, thinkMs: null };
const MEDIUM: OceansKnobs = { ...HARD, misjudges: 0.12, nerve: 0.05 };
const EASY: OceansKnobs = { ...MEDIUM, counts: false, misjudges: 0.2, nerve: 0.1 };

export const OCEANS: KnobFile<OceansKnobs> = { game: 'oceans-eleven', knobs: OCEANS_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
