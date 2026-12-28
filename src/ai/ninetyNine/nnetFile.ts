// SPDX-License-Identifier: AGPL-3.0-or-later
/** Ninety-Nine's networks read from the repository (Node: the league, the tests, the scripts). One file per network. */
// A namespace import, read only when a network is first used: in a browser (the phone bench's `league:` agents)
// Vite's stand-in for node:fs throws on any property read, so a named import would fail the roster's import.
import * as fs from 'node:fs';
import { loadNNet, type NNet } from './nnet';
import { loadMatchTable, type MatchTable } from './matchEquity';

const here = new URL('./models/', import.meta.url);
const cache = new Map<string, NNet>();

/** The network in `models/<name>.f16.bin`, loaded once. */
export const nnetFromFile = (name: string): NNet => {
  let n = cache.get(name);
  if (!n) cache.set(name, (n = loadNNet(fs.readFileSync(new URL(`${name}.f16.bin`, here)))));
  return n;
};

/** A play network and a bid network, by name, loaded once (for SearchOptions.nets). */
export const nnetPair = (play: string, bid: string) => () => ({ play: nnetFromFile(play), bid: nnetFromFile(bid) });

let table: MatchTable | null = null;
/** The match-equity table in `models/match.bin` (scripts/lab/nn-match-table.mts), loaded once. */
export const matchTableFromFile = (): MatchTable => (table ??= loadMatchTable(fs.readFileSync(new URL('match.bin', here))));
