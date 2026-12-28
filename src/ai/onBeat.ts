// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The app's levels in every game (docs/backlog.md, phase A; the owner's ruling, 2026-10-17: *"three presets of the
 * same knobs"*): the game's engine player at the level's preset, on the beat (engine/beat.ts). Easy and Medium rarely
 * need the clock; it is there so no level can hold up the table.
 *
 * The workers ask here, and so does the phone bench (scripts/bench/beat.mjs), so the bench measures what the app
 * plays. A new game's worker needs no line here: it puts its own player on the beat.
 */
import { onBeat } from './engine/beat';
import { GERMAN_WHIST } from './germanWhist/knobs';
import { germanWhistPlayer } from './germanWhist/player';
import { NINETY_NINE } from './ninetyNine/knobs';
import { ninetyNinePlayer } from './ninetyNine/player';
import { EUCHRE } from './euchre/knobs';
import { euchrePlayer } from './euchre/player';
import { HEURISTIC } from './hearts/heuristicKnobs';
import { heartsPlayer } from './hearts/player';
import { SCHNAPSEN } from './schnapsen/knobs';
import { schnapsenPlayer } from './schnapsen/player';
import { OH_SHT } from './ohSht/knobs';
import { ohShtPlayer } from './ohSht/player';
import { OCEANS } from './oceans/knobs';
import { oceansPlayer } from './oceans/player';

export { BEAT_SHARE } from './engine/beat';

const GAMES = {
  germanWhist: onBeat(GERMAN_WHIST, germanWhistPlayer),
  ninetyNine: onBeat(NINETY_NINE, ninetyNinePlayer),
  euchre: onBeat(EUCHRE, euchrePlayer),
  // Hearts' levels play on its own engine, which its worker loads (heartsWorker.ts); this is their stand-in without it.
  hearts: onBeat({ game: 'hearts', knobs: [], presets: HEURISTIC }, heartsPlayer),
  schnapsen: onBeat(SCHNAPSEN, schnapsenPlayer),
  ohSht: onBeat(OH_SHT, ohShtPlayer),
  oceans: onBeat(OCEANS, oceansPlayer),
};

/** The app's Easy, Medium and Hard in every game. */
export const levelOnBeat = {
  germanWhist: GAMES.germanWhist.level,
  ninetyNine: GAMES.ninetyNine.level,
  euchre: GAMES.euchre.level,
  hearts: GAMES.hearts.level,
  schnapsen: GAMES.schnapsen.level,
  ohSht: GAMES.ohSht.level,
  oceans: GAMES.oceans.level,
};

/** Each game's Hard on the beat (the phone bench and the league's beat@1 ask for it by name). */
export const hardOnBeat = {
  germanWhist: (budgetMs: number | null) => GAMES.germanWhist.level('hard', budgetMs),
  ninetyNine: (budgetMs: number | null) => GAMES.ninetyNine.level('hard', budgetMs),
  euchre: (budgetMs: number | null) => GAMES.euchre.level('hard', budgetMs),
  hearts: (budgetMs: number | null) => GAMES.hearts.level('hard', budgetMs),
  schnapsen: (budgetMs: number | null) => GAMES.schnapsen.level('hard', budgetMs),
  ohSht: (budgetMs: number | null) => GAMES.ohSht.level('hard', budgetMs),
  oceans: (budgetMs: number | null) => GAMES.oceans.level('hard', budgetMs),
};

/** A game's engine player on the knob sheet's knobs (src/ui/tuned.ts), on the beat. */
export const tunedOnBeat = {
  germanWhist: GAMES.germanWhist.tuned,
  ninetyNine: GAMES.ninetyNine.tuned,
  euchre: GAMES.euchre.tuned,
  hearts: GAMES.hearts.tuned,
  schnapsen: GAMES.schnapsen.tuned,
  ohSht: GAMES.ohSht.tuned,
  oceans: GAMES.oceans.tuned,
};
