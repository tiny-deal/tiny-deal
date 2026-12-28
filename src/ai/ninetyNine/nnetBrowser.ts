// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's value network for the app (docs/notebook.md, entries 171–): fetched once, on the first decision that
 * needs it, from the site's own copy. A decision waits for it at most `waitMs`; past that the caller plays without it
 * (Hard v2), and a later decision tries again.
 */
import netUrl from './models/nnet-value-2.f16.bin?url';
import { loadNNet, type NNet } from './nnet';

let loading: Promise<NNet> | null = null;
let net: NNet | null = null;

export async function valueNetInBrowser(waitMs: number): Promise<NNet | null> {
  if (net) return net;
  loading ??= fetch(netUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`the network: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => (net = loadNNet(b)));
  try {
    return await Promise.race([loading, new Promise<null>((done) => setTimeout(() => done(null), waitMs))]);
  } catch (err) {
    console.error('ninety-nine: the value network did not load', String(err));
    loading = null;
    return null;
  }
}
