// SPDX-License-Identifier: AGPL-3.0-or-later
/** German Whist's networks read from the repository (Node: the league, the tests, the scripts). */
// A namespace import, read only when a network is first used: in a browser (the phone bench's `league:` agents)
// Vite's stand-in for node:fs throws on any property read, so a named import would fail the roster's import.
import * as fs from 'node:fs';
import { loadGNet, type GNet } from './gnet';

const here = new URL('./models/', import.meta.url);
const cache = new Map<string, GNet>();

/** The network in `models/<name>.f16.bin`, loaded once. */
export const gnetFromFile = (name: string) => (): GNet => {
  let n = cache.get(name);
  if (!n) cache.set(name, (n = loadGNet(fs.readFileSync(new URL(`${name}.f16.bin`, here)))));
  return n;
};
