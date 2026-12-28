// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What the pilot network sees (docs/notebook.md, entries 58–59): a German Whist
 * building position, from one seat's view, as a fixed-length vector.
 *
 * Every card's location as the seat knows it (one of six), then a few
 * numbers. Suits are renamed so trump is always the first; the other three
 * follow in an order the caller may permute (training shows each position
 * under several, so the network learns that plain suits are alike). It
 * takes a view, never a state, so a hidden card cannot leak in.
 */
import { makeCard, rankOf, SUITS, suitOf, type Card, type Rank, type Suit } from '../../engine/cards';
import type { PlayerView } from '../../engine/germanWhist';
import { voidCaps } from '../sampling';

export const ENCODING_VERSION = 1;

/** Where a card is, as the seat knows it. */
export const LOCATIONS = ['mine', 'theirs', 'faceUp', 'trick', 'played', 'unseen'] as const;
const CARD_INPUTS = 52 * LOCATIONS.length;
/** Cards left in the stock (0–1), whether I lead, then for each suit: capped by a void read, and the cap (0–1). */
const EXTRAS = 2 + 4 * 2;
export const INPUTS = CARD_INPUTS + EXTRAS;

/** The plain suits in the order the network sees them, given a permutation of the three (0–5). */
const PERMS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [1, 2, 0],
  [2, 0, 1],
  [2, 1, 0],
] as const;
export const SUIT_ORDERS = PERMS.length;

/** The suits in the network's order: trump first, then the plain suits as permuted. */
export function suitOrder(trump: Suit, perm = 0): Suit[] {
  const plain = SUITS.filter((s) => s !== trump);
  return [trump, ...PERMS[perm]!.map((k) => plain[k]!)];
}

/** A card's slot (0–51) in the network's order: suit position × 13 + rank, two low. */
export function cardIndex(card: Card, order: readonly Suit[]): number {
  return order.indexOf(suitOf(card)) * 13 + (rankOf(card) - 2);
}

/** The card in slot `i` of the network's order. */
export function cardAt(i: number, order: readonly Suit[]): Card {
  return makeCard(((i % 13) + 2) as Rank, order[Math.floor(i / 13)]!);
}

/** The view as the network's inputs (0 or 1, and a few fractions). Building phase only. */
export function encode(view: PlayerView, perm = 0): Float32Array {
  const order = suitOrder(view.trump, perm);
  const x = new Float32Array(INPUTS);
  const put = (cards: Iterable<Card>, loc: (typeof LOCATIONS)[number]) => {
    const k = LOCATIONS.indexOf(loc);
    for (const c of cards) x[cardIndex(c, order) * LOCATIONS.length + k] = 1;
  };
  const inTrick = new Set(view.trick);
  put(view.hand, 'mine');
  put(view.opponentKnown, 'theirs');
  if (view.faceUp) put([view.faceUp], 'faceUp');
  put(view.trick, 'trick');
  // `played` holds the current trick's cards too; they are on the table, not gone.
  put(
    view.played.filter((c) => !inTrick.has(c)),
    'played',
  );
  put(view.unseen, 'unseen');
  let i = CARD_INPUTS;
  x[i++] = view.stockCount / 26;
  x[i++] = view.trick.length === 0 ? 1 : 0;
  const caps = voidCaps(view);
  for (const s of order) {
    const cap = caps[s];
    x[i++] = cap === undefined ? 0 : 1;
    x[i++] = cap === undefined ? 0 : cap / 13;
  }
  return x;
}
