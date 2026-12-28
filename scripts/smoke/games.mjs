// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from 'node:fs';

/**
 * Every game, as the smoke suite knows it: one entry here, and every probe that loops over the games covers a new
 * one (`src/ui/smokeGames.test.ts` fails until the app's games and these agree).
 *
 * - `key`: the app's GameKey, which is also its address.
 * - `short`: the name the older probes call it by (`open(browser, { game })`).
 * - `preview`: behind the pre-release flag (the app's `PREVIEW_GAMES`), so the released site's Home leaves it out, and this build's does until it has
 *   a `reference`.
 * - `seed`: the deal a probe opens with `?seed=`.
 * - `watch`: how long a watched game (the AIs in every seat, fast) must run to show two deals and a hand's end, in
 *   ms; and what it shows in that time (`deals`, the fewest deals; `handEnd`, whether a hand's end gathers).
 * - `reference`: its reference match in src/ui (docs/plans/21-reference-matches.md), once it has one; null until then.
 * - `moves`: the table's anchors that are allowed to move during play. Every other `[data-anchor]` holds one place
 *   and size for the whole game (CLAUDE.md rule 1). `paper-*` (a played card, laid askew), the pack (it goes to each
 *   hand's Dealer) and the text labels move
 *   in every game, so they are listed once, in `ALWAYS_MOVES`.
 */
export const ALWAYS_MOVES = [/^paper-/, /^pack$/, /^trump$/, /^broken$/];

export const GAMES = [
  { key: 'german-whist', short: 'whist', reference: 'whistReference.json', seed: 42, watch: { ms: 30_000, deals: 1, handEnd: false }, moves: [] },
  { key: 'hearts', short: 'hearts', reference: 'hearts/reference.json', seed: 7, watch: { ms: 110_000, deals: 2, handEnd: true }, moves: [] },
  // The kitty, its upcard and the pack go to the next Dealer's place as each hand ends.
  { key: 'euchre', short: 'euchre', reference: 'euchre/reference.json', seed: 3, watch: { ms: 45_000, deals: 2, handEnd: true }, moves: [/^kitty$/, /^offer$/] },
  { key: 'ninety-nine', short: 'ninetyNine', reference: 'ninetyNine/reference.json', seed: 5, watch: { ms: 60_000, deals: 2, handEnd: true }, moves: [] },
  // The pack goes aside once dealt and comes back to the next Dealer; a trick is a pile, each card dropped askew.
  { key: 'oh-sht', short: 'ohSht', reference: 'ohSht/reference.json', seed: 3, watch: { ms: 40_000, deals: 2, handEnd: true }, moves: [/^slot-/] },
  { key: 'schnapsen', short: 'schnapsen', preview: true, reference: null, seed: 11, watch: { ms: 60_000, deals: 1, handEnd: false }, moves: [] },
  // Each row is centred and grows a card at a time, every card laid askew.
  { key: 'oceans-eleven', short: 'oceans', reference: 'oceans/reference.json', seed: 11, watch: { ms: 30_000, deals: 0, handEnd: false }, moves: [/^row-/] },
  { key: 'knockout-whist', short: 'knockoutWhist', reference: 'knockoutWhist/reference.json', seed: 7, watch: { ms: 110000, deals: 2, handEnd: true }, moves: [] },
  { key: 'spades', short: 'spades', reference: 'spades/reference.json', seed: 7, watch: { ms: 110000, deals: 2, handEnd: true }, moves: [] },
];

/** How many steps a game's reference match has (`?stage=replay#n`, 0 to this), or null without one. */
export const referenceSteps = (game) => (game.reference ? JSON.parse(readFileSync(new URL(`../../src/ui/${game.reference}`, import.meta.url), 'utf8')).steps : null);

/** The older probes' map, by short name: `{ whist: '/german-whist?seed=42', … }`. */
export const GAME_PATHS = Object.fromEntries(GAMES.map((g) => [g.short, `/${g.key}?seed=${g.seed}`]));
