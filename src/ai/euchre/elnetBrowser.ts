// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * euchre-lab's network for the app (docs/notebook.md, entry 136): fetched once, on the first decision that needs
 * it, from the site's own copy of the weights (the licence travels beside them). A decision waits for it at most
 * `waitMs`; past that the caller plays without it (today's Hard), and a later decision tries again.
 */
// The int8 weights: half the float16 download, and the same strength in the league (notebook 138).
import netUrl from './models/euchre-lab-v1.i8.bin?url';
import tableJson from './models/euchre-lab-v1.wintable.json';
import { loadElNet, type ElNet, type WinTable } from './elnet';

let loading: Promise<ElNet> | null = null;
let net: ElNet | null = null;

export const winTable = tableJson as WinTable;

export async function elNetInBrowser(waitMs: number): Promise<ElNet | null> {
  if (net) return net;
  loading ??= fetch(netUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`the network: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => (net = loadElNet(b)));
  try {
    return await Promise.race([loading, new Promise<null>((done) => setTimeout(() => done(null), waitMs))]);
  } catch (err) {
    console.error('euchre: the network did not load', String(err));
    loading = null;
    return null;
  }
}
