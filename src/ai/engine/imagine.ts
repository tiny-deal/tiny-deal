// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * An imagined deal: the cards a seat has not seen, dealt out to the seats that hold them, each as many as it holds,
 * no seat given a suit it has shown out of. What a new game's player imagines with; cards beyond the seats' (a stock,
 * a kitty) stay undealt.
 */
import { suitOf, type Card, type Suit } from '../../engine/cards';
import { shuffle, type Rng } from '../../engine/rng';

/** Tries before what the table has shown is let go: random dealing gets stuck only in a hand's last few cards. */
const TRIES = 24;

/** Seat by seat, `sizes[seat]` cards of `unseen` (0 for the seat that is imagining). */
export function dealUnseen(unseen: readonly Card[], sizes: readonly number[], voids: readonly ReadonlySet<Suit>[] | null, rng: Rng): Card[][] {
  for (let t = voids ? 0 : TRIES; t <= TRIES; t++) {
    const pack = shuffle(unseen, rng);
    const strict = t < TRIES;
    // The seats that can take fewest suits are dealt first.
    const order = sizes.map((_, seat) => seat).sort((a, b) => (strict ? voids![b]!.size - voids![a]!.size : 0));
    const hands: Card[][] = sizes.map(() => []);
    let whole = true;
    for (const seat of order) {
      const hand = hands[seat]!;
      for (let i = pack.length - 1; i >= 0 && hand.length < sizes[seat]!; i--) if (!strict || !voids![seat]!.has(suitOf(pack[i]!))) hand.push(...pack.splice(i, 1));
      if (hand.length < sizes[seat]!) whole = false;
    }
    if (whole) return hands;
  }
  throw new Error('dealUnseen: fewer cards unseen than the seats hold');
}
