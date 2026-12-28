// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's knobs (docs/backlog.md, phase A): what its player on the shared engine (player.ts) is driven by, and
 * its presets. Hard is Hard v2's settings (search.ts, HARD_OPTIONS; docs/notebook.md, entries 165–170), so the
 * engine plays exactly as the app's Hard v2 does.
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type NinetyNineKnobs = {
  /** Imagined deals for each card, and for each trump weighed in the declaration round. */
  deals: number;
  /** The bid's rounds: fresh imagined deals in each. */
  bidDeals: readonly number[];
  /** The set-asides that go on after each round (the last round keeps them all). */
  bidKeep: readonly number[];
  declareAt: number;
  revealAt: number;
  coherentBids: boolean;
  objective: 'points' | 'relative';
  exactEnd: number;
  jitter: number;
  spoil: boolean;
  /** How readily it plays a card, or sets aside three, that looked a little worse (0: never), in points. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (onBeat.ts). Null: none. */
  thinkMs: number | null;
};

export const NINETY_NINE_KNOBS: readonly Knob[] = [
  { key: 'deals', label: 'Deals a card', about: 'How many ways the unseen cards could lie it imagines for each card it might play, and for each trump it might name.', kind: 'integer', min: 1, max: 1024 },
  { key: 'bidDeals', label: 'Deals for the bid', about: 'The bid is weighed in rounds over every three cards it could set aside: the imagined deals in each round.', kind: 'list', min: 1, max: 2048 },
  { key: 'bidKeep', label: 'Set-asides kept', about: 'How many of the best set-asides go on to the next round of the bid.', kind: 'list', min: 1, max: 220 },
  { key: 'declareAt', label: 'Declares at', about: 'It declares when its imagined chance of making its bid, under the best trump to name, is at least this. Above 1: never.', kind: 'number', min: 0, max: 1.01, step: 0.01 },
  { key: 'revealAt', label: 'Reveals at', about: 'It reveals its hand when that chance is at least this. Above 1: never.', kind: 'number', min: 0, max: 1.01, step: 0.01 },
  { key: 'coherentBids', label: 'Reads bids from set-asides', about: 'Each imagined opponent bids what the set-aside dealt to it spells. Off: every unknown bid is taken as 3.', kind: 'boolean' },
  { key: 'objective', label: 'Plays for', about: 'Its own points in the deal, or its points less the others’ mean.', kind: 'choice', choices: ['points', 'relative'] },
  { key: 'exactEnd', label: 'Exact end', about: 'Plays the last tricks exactly once it holds this many cards or fewer. 0: never.', kind: 'integer', min: 0, max: 4 },
  { key: 'jitter', label: 'Playout variety', about: 'How much the imagined players’ appetite for tricks varies from deal to deal.', kind: 'number', min: 0, max: 0.5, step: 0.01 },
  { key: 'spoil', label: 'Imagined spoilers', about: 'In the imagined deals, a declarer’s opponents play to break the bid when that pays them more.', kind: 'boolean' },
  {
    key: 'slips',
    label: 'Slips',
    about: 'How readily it plays a card, or bids a set-aside, that looked a little worse than its best, in points: one that looked much worse it almost never plays. 0: never.',
    kind: 'number',
    min: 0,
    max: 20,
    step: 0.25,
  },
  { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
];

/** Hard v2's settings. */
const HARD: NinetyNineKnobs = {
  deals: 256,
  bidDeals: [32, 128, 512],
  bidKeep: [24, 6, 1],
  declareAt: 0.6,
  revealAt: 0.85,
  coherentBids: true,
  objective: 'points',
  exactEnd: 0,
  jitter: 0.09,
  spoil: false,
  slips: 0,
  thinkMs: null,
};

/**
 * Medium (the backlog's table: *"imagines a few deals, doesn't read the bids"*): fewer deals for each card and for
 * the bid, every unknown bid taken as 3, declaring only on good odds and never revealing, the odd slip.
 */
const MEDIUM: NinetyNineKnobs = { ...HARD, deals: 24, bidDeals: [16, 64], bidKeep: [16, 1], declareAt: 0.8, revealAt: 1.01, coherentBids: false, slips: 3 };

/** Easy: a handful of deals, a one-round bid, never declares or reveals, and more slips. */
const EASY: NinetyNineKnobs = { ...MEDIUM, deals: 8, bidDeals: [8], bidKeep: [1], declareAt: 1.01, slips: 4 };

export const NINETY_NINE: KnobFile<NinetyNineKnobs> = { game: 'ninety-nine', knobs: NINETY_NINE_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
