// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ids for a room that lives only in this tab (docs/plans/02-unify.md): no
 * security boundary to speak of, since nothing but this tab can ever reach
 * it before an invite hands its state to the real server. Browser-only
 * (crypto.randomUUID, Math.random), the mirror of ids.ts's Node-only one.
 */
import type { Ids } from './rooms';

export const browserIds: Ids = {
  roomId: () => 'LOCAL',
  token: () => crypto.randomUUID(),
  hash: (v) => v, // never persisted or compared across a boundary that matters
  random: () => Math.random(),
};
