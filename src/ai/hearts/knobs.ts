// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' knobs (docs/backlog.md, phase A; docs/decisions/0016): one engine at every level, and what makes Medium and
 * Easy weaker is what makes a person weaker: they forget cards that have gone by, and misjudge how good a card is.
 * How the presets were set, against the league and the records: docs/notebook.md.
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type HeartsKnobs = {
  /** The most deals it imagines for a card. */
  deals: number;
  /** How many of the last tricks each imagined deal plays out exactly. */
  exactTricks: number;
  /** The chance it has forgotten an ordinary card, or that a seat is out of a suit. */
  forgets: number;
  /** How far off it judges a card, in points (one standard deviation). */
  jitter: number;
  /** How unsteady its pass is (0: always its best three). */
  passJitter: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (onBeat.ts). Null: none. */
  thinkMs: number | null;
};

export const HEARTS_KNOBS: readonly Knob[] = [
  { key: 'deals', label: 'Deals a card', about: 'The most ways the other hands could lie it imagines for a card, each played out by its network.', kind: 'integer', min: 1, max: 512 },
  { key: 'exactTricks', label: 'Exact tricks', about: 'How many of the last tricks each imagined deal plays out exactly, not by the network.', kind: 'integer', min: 0, max: 5 },
  { key: 'forgets', label: 'Forgets', about: 'The chance it has forgotten each card that has gone by, or that a player is out of a suit. The Q♠, the J♦ to the A♦, and the hearts during a moon, it never forgets.', kind: 'number', min: 0, max: 1, step: 0.05 },
  { key: 'jitter', label: 'Misjudges', about: 'How far off it judges each card, in points: a card nearly as good as the best is sometimes played, one much worse almost never. 0: never off.', kind: 'number', min: 0, max: 12, step: 0.1 },
  { key: 'passJitter', label: 'Unsteady pass', about: 'How far its pass strays from its best three. 0: never.', kind: 'number', min: 0, max: 1, step: 0.01 },
  { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
];

const HARD: HeartsKnobs = { deals: 128, exactTricks: 4, forgets: 0, jitter: 0, passJitter: 0, thinkMs: null };
const MEDIUM: HeartsKnobs = { ...HARD, deals: 32, forgets: 0.6, jitter: 0.8, passJitter: 0.02 };
const EASY: HeartsKnobs = { ...MEDIUM, forgets: 1, jitter: 3, passJitter: 0.07 };

export const HEARTS: KnobFile<HeartsKnobs> = { game: 'hearts', knobs: HEARTS_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
