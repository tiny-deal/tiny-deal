// SPDX-License-Identifier: AGPL-3.0-or-later
/** Hearts' networks read from the repository (Node: the league, the tests, the scripts). One file per iteration. */
// A namespace import, read only when a network is first used: in a browser (the phone bench's `league:` agents)
// Vite's stand-in for node:fs throws on any property read, so a named import would fail the roster's import.
import * as fs from 'node:fs';
import { loadHNet, type HNet } from './hnet';

const here = new URL('./models/', import.meta.url);
const cache = new Map<string, HNet>();

/** The network in `models/<name>.f16.bin`, loaded once. */
export const hnetFromFile = (name: string) => (): HNet => {
  let n = cache.get(name);
  if (!n) cache.set(name, (n = loadHNet(fs.readFileSync(new URL(`${name}.f16.bin`, here)))));
  return n;
};
