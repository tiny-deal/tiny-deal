// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's knobs (docs/backlog.md, phase A): what its player on the shared engine (player.ts) is driven by,
 * and its presets. Hard is Hard v6's settings (agents.ts, hardSixAgent; docs/notebook.md, entries 129–131), so the
 * engine plays exactly as Hard v6 does. The app's Hard is Hard v7, a network on top of Hard v6's search; whether the
 * network stays is decided once the league has measured it (phase A).
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type GermanWhistKnobs = {
  /** Imagined deals for each building card. */
  deals: number;
  judge: 'solvenow2' | 'solvenow' | 'count';
  /** The exact end search: for the last this many building tricks (0: none). */
  endTricks: number;
  endDeals: number;
  endEvery: number;
  endBudget: number;
  /** What it remembers: the face-up cards the opponent took, and the suits they showed out of. */
  reads: boolean;
  /** How readily it plays a card that looked a little worse (0: never), in chances of winning. */
  slips: number;
  /** The second half: solved exactly, or played by the rules. */
  scoring: 'solve' | 'rules';
  /** The clock for each search, in milliseconds (null: none, as in the league). */
  thinkMs: number | null;
};

export const GERMAN_WHIST_KNOBS: readonly Knob[] = [
  { key: 'deals', label: 'Deals a card', about: 'How many ways the unseen cards could lie it imagines for each card it might play while building.', kind: 'integer', min: 1, max: 256 },
  {
    key: 'judge',
    label: 'Judges a deal by',
    about: 'After the trick, each imagined deal is judged by the scoring tricks it would take if building ended there, solved exactly (as a chance: solvenow2; as tricks: solvenow), or by the card count.',
    kind: 'choice',
    choices: ['solvenow2', 'solvenow', 'count'],
  },
  { key: 'endTricks', label: 'Exact end', about: 'For the last this many building tricks, it searches every deal exactly for a card that forces a won scoring phase. 0: never.', kind: 'integer', min: 0, max: 3 },
  { key: 'endDeals', label: 'End deals', about: 'How many deals the exact end search tries when there are too many to try them all.', kind: 'integer', min: 1, max: 64 },
  { key: 'endEvery', label: 'End: every deal up to', about: 'The exact end search tries every deal the cards could be when there are this many or fewer.', kind: 'integer', min: 1, max: 64 },
  { key: 'endBudget', label: 'End budget', about: 'Building positions each deal’s end search may visit before giving up.', kind: 'integer', min: 1000, max: 1_000_000 },
  {
    key: 'reads',
    label: 'Remembers the table',
    about: 'It imagines the opponent’s hand with what the table has shown: the face-up cards they took, and the suits they showed out of. Off: any unseen card could be anywhere.',
    kind: 'boolean',
  },
  {
    key: 'slips',
    label: 'Slips',
    about: 'How readily it plays a card that looked a little worse than its best, in chances of winning: a card that looked much worse it almost never plays. 0: never.',
    kind: 'number',
    min: 0,
    max: 0.2,
    step: 0.005,
  },
  { key: 'scoring', label: 'Second half', about: 'Once the stock is gone and every card is known: solved exactly, or played by the rules a good player would follow.', kind: 'choice', choices: ['solve', 'rules'] },
  { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds each search may take on a slow phone before it answers from what it has. Unset: no limit.', kind: 'integer', min: 100, max: 4000, optional: true },
];

/** Hard v6's settings, on the app's clock. */
const HARD: GermanWhistKnobs = { deals: 32, judge: 'solvenow2', endTricks: 2, endDeals: 16, endEvery: 16, endBudget: 50_000, reads: true, slips: 0, scoring: 'solve', thinkMs: 1500 };

/**
 * Medium (the backlog's table: *"remembers every card, imagines a few deals"*): a few deals judged by the card
 * count, no exact end, the second half by the rules, and the odd slip between near-equal cards.
 */
const MEDIUM: GermanWhistKnobs = { ...HARD, deals: 8, judge: 'count', endTricks: 0, slips: 0.02, scoring: 'rules' };

/** Easy (*"sees only the current trick, reads nothing into play"*): two or three deals, nothing remembered, more slips. */
const EASY: GermanWhistKnobs = { ...MEDIUM, deals: 3, reads: false, slips: 0.08 };

export const GERMAN_WHIST: KnobFile<GermanWhistKnobs> = { game: 'german-whist', knobs: GERMAN_WHIST_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
