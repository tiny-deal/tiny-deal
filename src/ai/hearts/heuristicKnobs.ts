// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The settings of Hearts' player before its own engine (player.ts): heuristic playouts on the shared engine. The app
 * plays them only where the engine cannot run (heartsWorker.ts); the league keeps them as engine@1, medium@2 and
 * easy@2. The levels' own knobs are in knobs.ts.
 */
export type HeuristicKnobs = {
  /** Imagined deals for each card. */
  playDeals: number;
  passDeals: number;
  passTries: number;
  exactEnd: boolean;
  endDeals: number;
  informed: boolean;
  clocked: boolean;
  slip: number;
  /** How readily it plays a card that looked a little worse (0: never), in points. */
  slips: number;
  /** A decision's clock, in milliseconds: the beat it is asked in (onBeat.ts). Null: none. */
  thinkMs: number | null;
};

/** The informed search Hard's settings, on the app's clock. */
const HARD: HeuristicKnobs = { playDeals: 24, passDeals: 6, passTries: 6, exactEnd: true, endDeals: 10, informed: true, clocked: true, slip: 0, slips: 0, thinkMs: null };

/** Medium: a few deals a card, the table remembered, the pass by the heuristic, no exact end, the odd slip. */
const MEDIUM: HeuristicKnobs = { ...HARD, playDeals: 6, passDeals: 0, passTries: 1, exactEnd: false, slips: 0.5 };

/** Easy: two deals a card, the table forgotten, more slips. */
const EASY: HeuristicKnobs = { ...MEDIUM, playDeals: 2, informed: false, slips: 3 };

export const HEURISTIC = { easy: EASY, medium: MEDIUM, hard: HARD } as const;
