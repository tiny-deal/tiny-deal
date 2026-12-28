// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every game's table, by key: the one place the shell finds a game's App, its knobs and the match behind its home.
 * Root (the table being played) and the splash both draw a game through here, so a new game is one entry below.
 *
 * Each game's App is its own chunk, fetched the first time that game is drawn: a visitor to Hearts downloads no other
 * game's table. The engines stay in the main chunk, since the shell's specs (engine/specs.ts) replay any game's log.
 */
import { useEffect, useState, type ComponentType } from 'react';
import { GERMAN_WHIST } from '../ai/germanWhist/knobs';
import { HEARTS } from '../ai/hearts/knobs';
import { EUCHRE } from '../ai/euchre/knobs';
import { NINETY_NINE } from '../ai/ninetyNine/knobs';
import { OH_SHT } from '../ai/ohSht/knobs';
import { SCHNAPSEN } from '../ai/schnapsen/knobs';
import { OCEANS } from '../ai/oceans/knobs';
import { KNOCKOUT_WHIST } from '../ai/knockoutWhist/knobs';
import { SPADES } from '../ai/spades/knobs';
import type { KnobFile, KnobValues } from '../ai/engine/knobs';
import type { GameKey } from '../rooms/protocol';
import euchreBackdrop from './euchre/backdrop.json';
import { HEARTS_REFERENCE } from './hearts/stage';
import { NINETY_NINE_REFERENCE } from './ninetyNine/stage';
import { OCEANS_REFERENCE } from './oceans/stage';
import { OH_SHT_REFERENCE } from './ohSht/stage';
import { KNOCKOUT_WHIST_REFERENCE } from './knockoutWhist/reference';
import { SPADES_REFERENCE } from './spades/reference';
import type { RoomSeatContext } from './useRoomLink';
import { WHIST_REFERENCE } from './whistStage';

export type GameApp = ComponentType<{ net: RoomSeatContext }>;

/** A match behind a game's home (Splash.tsx), where only your hand is drawn: its deal and every move, in order. */
export interface BackdropMatch {
  seed: number;
  /** The first hand's Dealer, as the game's table spec names it (engine/specs.ts). */
  dealer: number;
  actions: readonly unknown[];
  /** How many of the actions are already played when the table appears: it shows the rest. */
  from?: number;
}

/** What the app holds of each game, beside its rules (engine/specs.ts) and its line in rooms/protocol.ts. */
export interface GameUi {
  /** Its App, in a chunk of its own. */
  app: () => Promise<GameApp>;
  /** Its AI's knobs (src/ai/<game>/knobs.ts): the Lab's knob sheet and `withTuned` (tuned.ts). */
  knobs: KnobFile<KnobValues>;
  /** Home offers no game without one. Usually its reference match (scripts/reference-match.mts). */
  backdrop?: BackdropMatch;
}

export const GAME_UI: Record<GameKey, GameUi> = {
  'german-whist': {
    app: () => import('./App').then((m) => m.GermanWhistApp),
    knobs: GERMAN_WHIST,
    // Its match names its first leader; a table names its Dealer, the other player (engine/specs.ts, whistSpec).
    backdrop: { ...WHIST_REFERENCE, dealer: 1 - WHIST_REFERENCE.dealer },
  },
  hearts: {
    app: () => import('./hearts/HeartsApp').then((m) => m.HeartsApp),
    knobs: HEARTS,
    backdrop: HEARTS_REFERENCE,
  },
  euchre: {
    app: () => import('./euchre/EuchreApp').then((m) => m.EuchreApp),
    knobs: EUCHRE,
    // Its reference match has you sit out its first hand, your hand greyed and still, so it has its own
    // (scripts/backdrop-match.mts).
    backdrop: euchreBackdrop,
  },
  'ninety-nine': {
    app: () => import('./ninetyNine/NinetyNineApp').then((m) => m.NinetyNineApp),
    knobs: NINETY_NINE,
    backdrop: NINETY_NINE_REFERENCE,
  },
  'oh-sht': {
    app: () => import('./ohSht/OhShtApp').then((m) => m.OhShtApp),
    knobs: OH_SHT,
    // Its hands grow from one card, and a hand of one or two is hardly a hand: joined as the sixth hand, of six
    // cards, is dealt (action 104).
    backdrop: { ...OH_SHT_REFERENCE, from: 104 },
  },
  schnapsen: {
    app: () => import('./schnapsen/SchnapsenApp').then((m) => m.SchnapsenApp),
    knobs: SCHNAPSEN,
  },
  'oceans-eleven': {
    app: () => import('./oceans/OceansApp').then((m) => m.OceansApp),
    knobs: OCEANS,
    backdrop: OCEANS_REFERENCE,
  },
  'knockout-whist': {
    app: () => import('./knockoutWhist/KnockoutWhistApp').then((m) => m.KnockoutWhistApp),
    knobs: KNOCKOUT_WHIST,
    backdrop: KNOCKOUT_WHIST_REFERENCE,
  },
  spades: {
    app: () => import('./spades/SpadesApp').then((m) => m.SpadesApp),
    knobs: SPADES,
    backdrop: SPADES_REFERENCE,
  },
};

const loaded = new Map<GameKey, GameApp>();
const loading = new Map<GameKey, Promise<GameApp>>();

/** Start fetching a game's table, if it isn't already here. Resolves to its App. */
export function loadGame(game: GameKey): Promise<GameApp> {
  const have = loaded.get(game);
  if (have) return Promise.resolve(have);
  let p = loading.get(game);
  if (!p) {
    p = GAME_UI[game].app().then((App) => {
      loaded.set(game, App);
      return App;
    });
    // A failed fetch (offline, a deploy in between) may be tried again on the next draw.
    p.catch(() => loading.delete(game));
    loading.set(game, p);
  }
  return p;
}

/**
 * A game's App once its chunk is here; null until then. Not Suspense: a table's controller builds its game from the
 * log it mounts with, so a caller that feeds the log in step by step (the splash's match) must know when the table
 * has actually mounted, and wait for it.
 */
export function useGameApp(game: GameKey): GameApp | null {
  const [App, setApp] = useState<GameApp | null>(() => loaded.get(game) ?? null);
  useEffect(() => {
    let live = true;
    const have = loaded.get(game);
    if (have) {
      setApp(() => have);
      return;
    }
    setApp(null);
    loadGame(game).then(
      (A) => live && setApp(() => A),
      (err) => console.error(`tiny-deal: ${game}'s table could not be loaded`, err),
    );
    return () => {
      live = false;
    };
  }, [game]);
  return App;
}
