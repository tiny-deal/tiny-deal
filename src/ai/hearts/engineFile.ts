// SPDX-License-Identifier: AGPL-3.0-or-later
/** Hearts' engine from the repository's own files (Node: the league, the tests, the scripts). One network, one engine. */
// A namespace import, as in hnetFile.ts: read only when an engine is first used.
import * as fs from 'node:fs';
import { heartsEngineNow, type HeartsEngine } from './engine';

const cache = new Map<string, HeartsEngine>();

/** The engine on the network in `models/<name>.f16.bin`, loaded once. */
export const engineFromFile = (name: string) => (): HeartsEngine => {
  let e = cache.get(name);
  if (!e) cache.set(name, (e = heartsEngineNow(fs.readFileSync(new URL('./native/hearts.wasm', import.meta.url)), fs.readFileSync(new URL(`./models/${name}.f16.bin`, import.meta.url)))));
  return e;
};
