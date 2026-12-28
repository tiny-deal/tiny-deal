// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's network for the app (docs/notebook.md, entries 147–153): fetched once, on the first decision that
 * needs it, from the site's own copy. A decision waits for it at most `waitMs`; past that the caller plays without
 * it (Hard v6), and a later decision tries again.
 */
import netUrl from './models/gnet2XL.f16.bin?url';
import { loadGNet, type GNet } from './gnet';

let loading: Promise<GNet> | null = null;
let net: GNet | null = null;

export async function gnetInBrowser(waitMs: number): Promise<GNet | null> {
  if (net) return net;
  loading ??= fetch(netUrl)
    .then((r) => {
      if (!r.ok) throw new Error(`the network: ${r.status}`);
      return r.arrayBuffer();
    })
    .then((b) => (net = loadGNet(b)));
  try {
    return await Promise.race([loading, new Promise<null>((done) => setTimeout(() => done(null), waitMs))]);
  } catch (err) {
    console.error('german whist: the network did not load', String(err));
    loading = null;
    return null;
  }
}
