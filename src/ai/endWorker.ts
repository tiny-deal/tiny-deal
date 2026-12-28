// SPDX-License-Identifier: AGPL-3.0-or-later
/** One of EndPool's workers (endPool.ts): counts, for its share of the end search's deals, where each card forces a win. */
import { endShare, type EndShare } from './endPool';

self.onmessage = (e: MessageEvent<{ id: number; share: EndShare }>) => {
  self.postMessage({ id: e.data.id, counts: endShare(e.data.share) });
};
