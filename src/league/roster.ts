// SPDX-License-Identifier: AGPL-3.0-or-later
/** Every game's league, by game key. German Whist first (docs/backlog.md, the AI workshop). */
import type { League } from './types';
import { euchreLeague } from './euchre';
import { heartsLeague, heartsStandardLeague } from './hearts';
import knockoutWhist from '../ai/knockoutWhist';
import { oceansLeague } from './oceans';
import spades from '../ai/spades';
import { ninetyNineLeague } from './ninetyNine';
import { ohShtLeague } from './ohSht';
import { schnapsenLeague } from './schnapsen';
import { standardLeague } from './standard';
import { whistLeague } from './whist';

export const LEAGUES: Readonly<Record<string, League>> = { 'german-whist': whistLeague, euchre: euchreLeague, hearts: heartsLeague, 'hearts-standard': heartsStandardLeague, 'ninety-nine': ninetyNineLeague, schnapsen: schnapsenLeague, 'oh-sht': ohShtLeague, 'knockout-whist': standardLeague(knockoutWhist), 'oceans-eleven': oceansLeague, spades: standardLeague(spades, {}) };
