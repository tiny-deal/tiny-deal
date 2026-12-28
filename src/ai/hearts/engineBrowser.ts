// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' engine in the app: its program (WebAssembly) and its network, fetched once from the site's own copies, on
 * the first decision that needs them. A decision waits for them at most `waitMs`; past that, or where they cannot
 * run (an old browser), the caller plays without them, and a later decision tries again.
 */
import networkUrl from './models/hnet-4.f16.bin?url';
import programUrl from './native/hearts.wasm?url';
import { loadHeartsEngine, type HeartsEngine } from './engine';

let loading: Promise<HeartsEngine> | null = null;
let engine: HeartsEngine | null = null;

async function bytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.arrayBuffer();
}

export async function heartsEngineInBrowser(waitMs: number): Promise<HeartsEngine | null> {
  if (engine) return engine;
  loading ??= Promise.all([bytes(programUrl), bytes(networkUrl)])
    .then(([program, network]) => loadHeartsEngine(program, new Uint8Array(network)))
    .then((e) => (engine = e));
  try {
    return await Promise.race([loading, new Promise<null>((done) => setTimeout(() => done(null), waitMs))]);
  } catch (err) {
    console.error('hearts: the engine did not load', String(err));
    loading = null;
    return null;
  }
}
