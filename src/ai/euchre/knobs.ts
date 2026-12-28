// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre's knobs (docs/backlog.md, phase A): what its player on the shared engine (player.ts) is driven by, and its
 * presets. Hard is the search Hard's settings (agent.ts, the league's hard@1), so the engine plays exactly as it
 * does. The app's Hard is euchre-lab's network; whether it stays is the owner's to decide, now the league has
 * measured it (docs/notebook.md, entries 136–139 and 179).
 */
import type { KnobFile, Knob } from '../engine/knobs';

export type EuchreKnobs = {
  /** Imagined deals for each card. */
  playDeals: number;
  /** Imagined deals for each way to call (each trump, alone or not). */
  bidDeals: number;
  callAt: number;
  lonerMargin: number;
  /** How it decides to call: by imagined deals, or by counting its hand's points as most people do. */
  bidding: 'deals' | 'count';
  /** What it remembers: the suits each player has shown out of. */
  reads: boolean;
  /** How readily it plays a card that looked a little worse (0: never), in tricks. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (onBeat.ts). Null: none. */
  thinkMs: number | null;
};

export const EUCHRE_KNOBS: readonly Knob[] = [
  { key: 'playDeals', label: 'Deals a card', about: 'How many ways the unseen cards could lie it imagines for each card it might play, each solved exactly.', kind: 'integer', min: 1, max: 128 },
  { key: 'bidDeals', label: 'Deals a call', about: 'How many imagined deals it solves to weigh each way to call trump, alone or with its partner.', kind: 'integer', min: 1, max: 128 },
  {
    key: 'callAt',
    label: 'Calls at',
    about: 'It orders up or names trump when the best way to do it is worth at least this many points to its side, on average. Higher: a more cautious caller.',
    kind: 'number',
    min: -2,
    max: 4,
    step: 0.05,
  },
  {
    key: 'lonerMargin',
    label: 'Loner caution',
    about: 'It goes alone only when a loner promises at least this many more points than playing with its partner. Lower: more speculative loners. (A lay-down it can prove, it always calls alone.)',
    kind: 'number',
    min: -2,
    max: 4,
    step: 0.05,
  },
  { key: 'bidding', label: 'Calls by', about: 'Imagined deals, each solved for the points the call would make; or a count of its hand’s points, as most people call.', kind: 'choice', choices: ['deals', 'count'] },
  { key: 'reads', label: 'Remembers the table', about: 'It imagines the other hands with the suits each player has shown out of kept. Off: any unseen card could be anywhere.', kind: 'boolean' },
  {
    key: 'slips',
    label: 'Slips',
    about: 'How readily it plays a card that looked a little worse than its best, in tricks: one that looked much worse it almost never plays. 0: never.',
    kind: 'number',
    min: 0,
    max: 2,
    step: 0.05,
  },
  { key: 'thinkMs', label: 'Thinking time', about: 'Milliseconds a decision may take before it answers from the deals it has judged (the app gives it the beat). Unset: no limit.', kind: 'integer', min: 50, max: 4000, optional: true },
];

/** The search Hard's settings (the league's hard@1). */
const HARD: EuchreKnobs = { playDeals: 32, bidDeals: 24, callAt: 0.15, lonerMargin: 0.3, bidding: 'deals', reads: true, slips: 0, thinkMs: null };

/** Medium: a few deals for each card and each call, the table remembered, a rare slip (slips cost a lot in Euchre). */
const MEDIUM: EuchreKnobs = { ...HARD, playDeals: 6, bidDeals: 8, slips: 0.05 };

/** Easy: calls by counting its hand, as most people do; two deals a card, the table forgotten, more slips. */
const EASY: EuchreKnobs = { ...MEDIUM, playDeals: 2, bidding: 'count', reads: false, slips: 0.2 };

export const EUCHRE: KnobFile<EuchreKnobs> = { game: 'euchre', knobs: EUCHRE_KNOBS, presets: { easy: EASY, medium: MEDIUM, hard: HARD } };
