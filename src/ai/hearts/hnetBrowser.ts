// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' small network for the app (docs/notebook.md, entries 143–): fetched once, on the first decision that
 * needs it, from the site's own copy. A decision waits for it at most `waitMs`; past that the caller plays without
 * it (today's Hard), and a later decision tries again.
 */
import netUrl from './models/hnet-s3.f16.bin?url';
import { loadHNet, type HNet } from './hnet';

let loading: Promise<HNet> | null = null;
let net: HNet | null = null;

export async function hnetInBrowser(waitMs: number): Promise<HNet | null> {
  if (net) return net;
  loading ??= fetch(netUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`the network: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => (net = loadHNet(b)));
  try {
    return await Promise.race([loading, new Promise<null>((done) => setTimeout(() => done(null), waitMs))]);
  } catch (err) {
    console.error('hearts: the network did not load', String(err));
    loading = null;
    return null;
  }
}
