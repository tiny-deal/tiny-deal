// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's knobs (docs/backlog.md, phase A): what its player on the shared engine (player.ts) is driven by,
 * and its presets.
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type OceansKnobs = {
  /** Imagined orders of the two decks for each choice it weighs. */
  deals: number;
  /** It knows what is left in each deck (every card gone has been face up). Off: it imagines any cards not in a row. */
  counts: boolean;
  /** How freely the imagined players spend cards on a hand (1: the rule of thumb as it stands). */
  spend: number;
  /** It does not concede before its row has this many cards, unless it is two or more kinds of hand behind. */
  holdsOn: number;
  /** How readily it takes a choice that looked a little worse (0: never), in games won. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (onBeat.ts). Null: none. */
  thinkMs: number | null;
  /**
   * How each imagined order is judged: played to the game's end by the rule of thumb (`rollouts`), or to the hand's
   * end and then asked of the value network (`network`; vnet.ts, ADR 0004).
   */
  judge: 'rollouts' | 'network';
};

export const OCEANS_KNOBS: readonly Knob[] = [
  { key: 'deals', label: 'Deals a choice', about: 'How many orders of the two decks it imagines for dealing and for conceding, each played out to the end of the game by the rule of thumb for both seats.', kind: 'integer', min: 1, max: 512 },
  { key: 'counts', label: 'Counts the cards', about: 'It knows what is left in each deck, since every card gone has been face up. Off: it forgets, and imagines any cards not on the table.', kind: 'boolean' },
  { key: 'spend', label: 'Spending', about: 'How freely the imagined players spend cards to win a hand: 1 is the rule of thumb; lower conceded sooner, higher fought longer.', kind: 'number', min: 0.25, max: 3, step: 0.05 },
  { key: 'holdsOn', label: 'Holds on', about: 'It does not concede before its row has this many cards, unless the other row is two or more kinds of hand ahead (a pair against three of a kind, say). 1: it may give up on its first card.', kind: 'integer', min: 1, max: 6 },
  {
    key: 'slips',
    label: 'Slips',
    about: 'How readily it takes a choice that looked a little worse than its best, in games won: one that looked much worse it almost never takes. 0: never.',
    kind: 'number',
    min: 0,
    max: 1,
    step: 0.01,
  },
  {
    key: 'judge',
    label: 'Judge',
    about: 'How it judges each imagined order: rollouts plays the whole game out by the rule of thumb; network plays to the end of the hand, then asks the trained value network how likely the game is won from there.',
    kind: 'choice',
    choices: ['rollouts', 'network'],
  },
  { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
];

/** Hard: the network judges (docs/notebook.md, entries 190–), on 64 orders, holding on past the first card. */
const HARD: OceansKnobs = { deals: 64, counts: true, spend: 1, holdsOn: 2, slips: 0, thinkMs: null, judge: 'network' };

/** Hard as it was to 2026-12-21: 96 orders, each played to the game's end by the rule of thumb. */
export const HARD_ROLLOUTS: OceansKnobs = { ...HARD, deals: 96, judge: 'rollouts' };

/** Medium: a handful of deals, the cards counted, the odd slip. */
const MEDIUM: OceansKnobs = { ...HARD_ROLLOUTS, deals: 32, slips: 0.08 };

/** Easy: a few deals, the cards forgotten, more slips. */
const EASY: OceansKnobs = { ...MEDIUM, deals: 6, counts: false, slips: 0.3 };

export const OCEANS: KnobFile<OceansKnobs> = { game: 'oceans-eleven', knobs: OCEANS_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
