// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Card primitives shared by every game the platform will support.
 *
 * A card is a two-character string such as "AS" (ace of spades) or "TD"
 * (ten of diamonds). Strings keep equality, serialisation and debugging
 * trivial; the helpers below give typed access to rank and suit.
 */

export type Suit = 'S' | 'H' | 'D' | 'C';
export const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

/** Ranks are numeric so comparisons are direct: 2..10, J=11, Q=12, K=13, A=14. */
export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
export const RANKS: readonly Rank[] = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const RANK_CHARS = '23456789TJQKA';
type RankChar = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | 'T' | 'J' | 'Q' | 'K' | 'A';

export type Card = `${RankChar}${Suit}`;

export function makeCard(rank: Rank, suit: Suit): Card {
  return `${RANK_CHARS[rank - 2] as RankChar}${suit}`;
}

// Lookup tables for the hot paths (the engines sort and rank cards millions of times a run).
const RANK_VALUE: Record<string, number> = Object.fromEntries([...RANK_CHARS].map((c, i) => [c, i + 2]));
const SUIT_ORDER: Record<string, number> = { S: 0, H: 1, D: 2, C: 3 };

export function rankOf(card: Card): Rank {
  return (RANK_VALUE[card[0]!] ?? 1) as Rank;
}

export function suitOf(card: Card): Suit {
  return card[1] as Suit;
}

export function isCard(s: string): s is Card {
  return s.length === 2 && RANK_CHARS.includes(s[0]!) && (SUITS as readonly string[]).includes(s[1]!);
}

/** All 52 cards in a fixed canonical order (suits S H D C, ranks ascending). */
export const FULL_DECK: readonly Card[] = SUITS.flatMap((s) => RANKS.map((r) => makeCard(r, s)));

export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME: Record<Suit, string> = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
export const RANK_NAME: Record<Rank, string> = {
  2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};

export function cardName(card: Card): string {
  return `${RANK_NAME[rankOf(card)]}${SUIT_SYMBOL[suitOf(card)]}`;
}

/**
 * Canonical hand ordering: by suit (S H D C) then rank descending.
 * Used so that engine state is deterministic regardless of play order.
 */
export function compareCards(a: Card, b: Card): number {
  const s = SUIT_ORDER[a[1]!]! - SUIT_ORDER[b[1]!]!;
  return s !== 0 ? s : rankOf(b) - rankOf(a);
}

export function sortCards(cards: readonly Card[]): Card[] {
  return [...cards].sort(compareCards);
}

/** `sorted` (in canonical order) with `card` added in its place: sortCards([...sorted, card]), without a sort. */
export function withCard(sorted: readonly Card[], card: Card): Card[] {
  let i = 0;
  while (i < sorted.length && compareCards(sorted[i]!, card) < 0) i++;
  return [...sorted.slice(0, i), card, ...sorted.slice(i)];
}

/**
 * Display ordering: trump on the left, then suits alternating colour so the
 * breaks between suits are easy to see (the convention bridge software and
 * most card games use). E.g. hearts trump → ♥ ♠ ♦ ♣.
 */
const DISPLAY_SUITS: readonly Suit[] = ['S', 'H', 'C', 'D'];
const RED: readonly Suit[] = ['H', 'D'];
export function displayOrder(trump: Suit): Suit[] {
  const isRed = (s: Suit) => RED.includes(s);
  const same = DISPLAY_SUITS.find((s) => s !== trump && isRed(s) === isRed(trump))!;
  const others = DISPLAY_SUITS.filter((s) => isRed(s) !== isRed(trump));
  return [trump, others[0]!, same, others[1]!];
}

/** The fixed order, for a game with no trump or a player who sorts *Spades first*: alternating colours. */
export const SPADES_FIRST: readonly Suit[] = ['S', 'H', 'C', 'D'];

/**
 * A hand in the order it should be laid out: trump on the left when there is
 * one (unless `trumpFirst` is off, the player's *Spades first*), then
 * alternating colours, each suit high to low. Games whose card ranking is more
 * than rank-within-suit (Euchre's bowers) sort their own.
 */
export function displaySorted(hand: readonly Card[], trump: Suit | null, trumpFirst = true): Card[] {
  const order: readonly Suit[] = trump === null || !trumpFirst ? SPADES_FIRST : displayOrder(trump);
  return [...hand].sort((a, b) => {
    const s = order.indexOf(suitOf(a)) - order.indexOf(suitOf(b));
    return s !== 0 ? s : rankOf(b) - rankOf(a);
  });
}
