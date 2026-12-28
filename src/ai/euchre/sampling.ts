// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Determinization: draw a full deal consistent with what one seat knows.
 * Used by the sampling agent to turn an imperfect-information decision into
 * many perfect-information ones.
 */
import type { Card } from '../../engine/cards';
import { effectiveSuit, type EuchreView, type Seat } from '../../engine/euchre';
import { shuffle, type Rng } from '../../engine/rng';
import type { Hands } from './solver';

const MAX_TRIES = 200;

/**
 * Sample the hidden cards. The sitting-out seat (if any) gets an empty hand,
 * and cards not in any active hand are left out (kitty, discard, dead hand).
 */
export function sampleWorld(view: EuchreView, rng: Rng): Hands {
  const me = view.seat;
  const hands: Card[][] = [[], [], [], []];
  hands[me] = [...view.hand];

  // Slots to fill per seat, and cards already known to sit there.
  const slots: number[] = [0, 0, 0, 0];
  for (const seat of [0, 1, 2, 3] as Seat[]) {
    if (seat === me || seat === view.sittingOut) continue;
    let n = view.handSizes[seat];
    if (seat === view.dealer && view.dealerHoldsUpcard) {
      hands[seat]!.push(view.upcard);
      n -= 1;
    }
    slots[seat] = n;
  }
  if (view.sittingOut !== null && view.sittingOut !== me) hands[view.sittingOut] = [];

  const need = slots.reduce((a, b) => a + b, 0);
  if (view.unseen.length < need) throw new Error(`not enough unseen cards to sample: ${view.unseen.length} < ${need}`);
  const trump = view.trump;

  /**
   * A world must always be complete: every active seat gets exactly its hand
   * size. Void constraints are a preference, not a guarantee — a seat can be
   * marked void in every suit left in the pool, and an incomplete world would
   * send the double-dummy solver into a position it cannot reason about.
   */
  let fallback: Card[][] | null = null;
  for (let attempt = 0; attempt < MAX_TRIES; attempt++) {
    const pool = shuffle(view.unseen, rng);
    const trial = hands.map((h) => [...h]);
    let idx = 0;
    let respectsVoids = true;
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      const n = slots[seat]!;
      if (n === 0) continue;
      const take = pool.slice(idx, idx + n);
      idx += n;
      trial[seat]!.push(...take);
      const voids = view.voids[seat] ?? [];
      if (trump !== null && voids.length > 0 && take.some((c) => voids.includes(effectiveSuit(c, trump)))) respectsVoids = false;
    }
    if (respectsVoids) return trial as unknown as Hands;
    fallback = trial;
  }
  return fallback as unknown as Hands;
}
