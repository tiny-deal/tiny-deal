// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A frozen agent's fingerprint: a hash of every move it makes over a few
 * fixed duplicate pairs against Random. Any change to how it plays changes
 * the hash, so a frozen agent cannot drift: fingerprints.test.ts compares
 * them with fingerprints.json, and a change has to ship as a new version.
 */
import { mix, playPair } from './play';
import type { League } from './types';

const SEED = 20261006;
const PAIRS = 6;
const FOIL = 'random@1';

/** Every frozen agent's fingerprint, as `npm run league -- fingerprint` prints them. A live agent has none yet: it is still moving. */
export function fingerprints(league: League): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of Object.keys(league.agents).filter((id) => league.agents[id]!.frozen)) out[id] = fingerprintOf(league, id);
  return out;
}

/** One agent's fingerprint (frozen or not). */
export function fingerprintOf(league: League, id: string): string {
  let h = 7;
  for (let i = 0; i < (league.agents[id]!.fingerprintPairs ?? PAIRS); i++) {
    const r = playPair(league, [{ a: id, b: FOIL }], 0, i, SEED, true);
    for (const g of r.logs!) for (const a of g.actions) h = mix(h, a.seat, ...[...JSON.stringify(a.action)].map((c) => c.charCodeAt(0)));
    h = mix(h, ...r.points, ...r.margins.map((x) => x + 100));
  }
  return h.toString(16).padStart(8, '0');
}
