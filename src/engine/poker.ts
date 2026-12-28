// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Poker hands with wild twos (or, by a house rule, none), as Ocean’s Eleven compares its rows (docs/rules-oceans-eleven.md).
 *
 * A row is any number of distinct cards from one pack. Its best five make a poker hand; fewer than five count the rest
 * as blanks, lower than any card and of no suit; twos are wild, each standing for a card the hand does not already
 * hold. Rows whose best hands tie are compared on the cards left over, made into a hand the same way, and so on.
 *
 * A hand's worth is one number: its category, then its five ranks in order of significance (a blank is 0, an ace in
 * A-2-3-4-5 is 1), in base 16. Higher is better; equal is a tie.
 */
import { rankOf, suitOf, type Card, type Rank, type Suit } from './cards';

export const HIGH_CARD = 0;
export const PAIR = 1;
export const TWO_PAIR = 2;
export const TRIPS = 3;
export const STRAIGHT = 4;
export const FLUSH = 5;
export const FULL_HOUSE = 6;
export const QUADS = 7;
export const STRAIGHT_FLUSH = 8;

const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

/** A best five: what it is worth, and the cards of the row it takes (its wild cards among them). */
export interface Five {
  readonly value: number;
  readonly used: readonly Card[];
}

/** Which cards are wild: the twos, or (a house rule) none, when a two is just a two. */
export type Wild = 'twos' | 'none';

export const isWild = (card: Card, wild: Wild = 'twos'): boolean => wild === 'twos' && card[0] === '2';

function worth(category: number, ranks: readonly number[]): number {
  let v = category;
  for (let i = 0; i < 5; i++) v = v * 16 + (ranks[i] ?? 0);
  return v;
}

export const categoryOf = (value: number): number => Math.floor(value / 16 ** 5);
/** The five ranks of a worth, most significant first (0: a blank). */
export const ranksOf = (value: number): number[] => [4, 3, 2, 1, 0].map((i) => Math.floor(value / 16 ** i) % 16);

/**
 * The best five-card hand in `cards` (one pack's, so no two alike), or null for no cards. Among equally good choices,
 * natural cards are used before wild ones, so the wild cards are kept back for the next hand.
 */
export function bestFive(cards: readonly Card[], wild: Wild = 'twos'): Five | null {
  if (cards.length === 0) return null;
  /** The lowest rank a card can be of its own. */
  const low = wild === 'twos' ? 3 : 2;
  const wilds: Card[] = [];
  // byRank[r]: the natural cards of rank r; bySuit[s][r]: the natural card of that suit and rank.
  const byRank: Card[][] = Array.from({ length: 15 }, () => []);
  const bySuit: Record<Suit, (Card | undefined)[]> = { S: [], H: [], D: [], C: [] };
  for (const c of cards) {
    if (isWild(c, wild)) {
      wilds.push(c);
      continue;
    }
    const r = rankOf(c);
    byRank[r]!.push(c);
    bySuit[suitOf(c)][r] = c;
  }
  const w = wilds.length;
  const n = (r: number) => byRank[r]!.length;
  /** The highest natural ranks not in `skip`, one card each, up to `k` of them. */
  const kickers = (skip: readonly number[], k: number): Card[] => {
    const out: Card[] = [];
    for (let r = 14; r >= low && out.length < k; r--) if (!skip.includes(r) && n(r) > 0) out.push(byRank[r]![0]!);
    return out;
  };
  const pad = (ranks: number[]) => ranks.concat([0, 0, 0, 0, 0]).slice(0, 5);

  // Straight flush: the highest top, then the fewest wild cards.
  for (let top = 14; top >= 5; top--) {
    let best: { suit: Suit; missing: number } | null = null;
    for (const s of SUITS) {
      let missing = 0;
      for (let r = top - 4; r <= top; r++) if (!bySuit[s][r === 1 ? 14 : r]) missing++;
      if (missing <= w && (!best || missing < best.missing)) best = { suit: s, missing };
    }
    if (best) {
      const used: Card[] = [];
      for (let r = top - 4; r <= top; r++) {
        const c = bySuit[best.suit][r === 1 ? 14 : r];
        if (c) used.push(c);
      }
      used.push(...wilds.slice(0, best.missing));
      return { value: worth(STRAIGHT_FLUSH, [top, top - 1, top - 2, top - 3, top - 4]), used };
    }
  }

  // Four of a kind: the highest rank, then the best kicker (a spare wild card as an ace, or a king beside four aces).
  for (let r = 14; r >= low; r--) {
    const need = Math.max(0, 4 - n(r));
    if (need > w) continue;
    const used = [...byRank[r]!.slice(0, 4), ...wilds.slice(0, need)];
    const natural = kickers([r], 1)[0];
    const wildRank = r === 14 ? 13 : 14;
    let kick = 0;
    if (w > need && (!natural || rankOf(natural) < wildRank)) {
      used.push(wilds[need]!);
      kick = wildRank;
    } else if (natural) {
      used.push(natural);
      kick = rankOf(natural);
    }
    return { value: worth(QUADS, [r, r, r, r, kick]), used };
  }

  // Full house: the highest three, then the highest pair.
  for (let t = 14; t >= low; t--) {
    const needT = Math.max(0, 3 - n(t));
    if (needT > w) continue;
    for (let p = 14; p >= low; p--) {
      if (p === t) continue;
      const needP = Math.max(0, 2 - n(p));
      if (needT + needP > w) continue;
      const used = [...byRank[t]!.slice(0, 3), ...byRank[p]!.slice(0, 2), ...wilds.slice(0, needT + needP)];
      return { value: worth(FULL_HOUSE, [t, t, t, p, p]), used };
    }
  }

  // Flush: in each suit, the highest cards, a wild card standing for each missing one on the way down.
  let flush: { value: number; used: Card[]; spent: number } | null = null;
  for (const s of SUITS) {
    let have = 0;
    for (let r = low; r <= 14; r++) if (bySuit[s][r]) have++;
    if (have + w < 5) continue;
    const ranks: number[] = [];
    const used: Card[] = [];
    let spent = 0;
    for (let r = 14; r >= 2 && ranks.length < 5; r--) {
      const c = bySuit[s][r];
      if (c) {
        ranks.push(r);
        used.push(c);
      } else if (spent < w) {
        ranks.push(r);
        used.push(wilds[spent++]!);
      }
    }
    if (ranks.length < 5) continue;
    const value = worth(FLUSH, ranks);
    if (!flush || value > flush.value || (value === flush.value && spent < flush.spent)) flush = { value, used, spent };
  }
  if (flush) return { value: flush.value, used: flush.used };

  // Straight: the highest top.
  for (let top = 14; top >= 5; top--) {
    let missing = 0;
    for (let r = top - 4; r <= top; r++) if (n(r === 1 ? 14 : r) === 0) missing++;
    if (missing > w) continue;
    const used: Card[] = [];
    for (let r = top - 4; r <= top; r++) {
      const at = byRank[r === 1 ? 14 : r]!;
      if (at.length > 0) used.push(at[0]!);
    }
    used.push(...wilds.slice(0, missing));
    return { value: worth(STRAIGHT, [top, top - 1, top - 2, top - 3, top - 4]), used };
  }

  // Three of a kind.
  for (let t = 14; t >= low; t--) {
    const need = Math.max(0, 3 - n(t));
    if (need > w) continue;
    const ks = kickers([t], 2);
    return { value: worth(TRIPS, pad([t, t, t, ...ks.map(rankOf)])), used: [...byRank[t]!.slice(0, 3), ...wilds.slice(0, need), ...ks] };
  }

  // Two pair.
  for (let h = 14; h >= low; h--) {
    const needH = Math.max(0, 2 - n(h));
    if (needH > w) continue;
    for (let l = h - 1; l >= low; l--) {
      const needL = Math.max(0, 2 - n(l));
      if (needH + needL > w) continue;
      const ks = kickers([h, l], 1);
      return {
        value: worth(TWO_PAIR, pad([h, h, l, l, ...ks.map(rankOf)])),
        used: [...byRank[h]!.slice(0, 2), ...byRank[l]!.slice(0, 2), ...wilds.slice(0, needH + needL), ...ks],
      };
    }
  }

  // A pair.
  for (let p = 14; p >= low; p--) {
    const need = Math.max(0, 2 - n(p));
    if (need > w) continue;
    const ks = kickers([p], 3);
    return { value: worth(PAIR, pad([p, p, ...ks.map(rankOf)])), used: [...byRank[p]!.slice(0, 2), ...wilds.slice(0, need), ...ks] };
  }

  // High card: a lone wild card is an ace.
  const ks = kickers([], 5);
  if (ks.length === 0) return { value: worth(HIGH_CARD, [14]), used: [wilds[0]!] };
  return { value: worth(HIGH_CARD, pad(ks.map(rankOf))), used: ks };
}

/** A row's hands, best first: its best five, then the best five of what is left, until no card is. */
export function rowHands(row: readonly Card[], wild: Wild = 'twos'): Five[] {
  const out: Five[] = [];
  let rest = row;
  for (let f = bestFive(rest, wild); f; f = bestFive(rest, wild)) {
    out.push(f);
    const used = new Set(f.used);
    rest = rest.filter((c) => !used.has(c));
  }
  return out;
}

/** Positive when row `a` is ahead of row `b`, negative when behind, 0 when they are equal. */
export function compareRows(a: readonly Card[], b: readonly Card[], wild: Wild = 'twos'): number {
  let ra = a;
  let rb = b;
  for (;;) {
    const fa = bestFive(ra, wild);
    const fb = bestFive(rb, wild);
    if (!fa || !fb) return (fa ? 1 : 0) - (fb ? 1 : 0);
    if (fa.value !== fb.value) return fa.value > fb.value ? 1 : -1;
    const ua = new Set(fa.used);
    const ub = new Set(fb.used);
    ra = ra.filter((c) => !ua.has(c));
    rb = rb.filter((c) => !ub.has(c));
  }
}

const PLURAL: Record<number, string> = { 14: 'aces', 13: 'kings', 12: 'queens', 11: 'jacks', 10: '10s', 9: '9s', 8: '8s', 7: '7s', 6: '6s', 5: '5s', 4: '4s', 3: '3s', 2: '2s' };
const SINGLE: Record<number, string> = { 14: 'ace', 13: 'king', 12: 'queen', 11: 'jack', 10: '10', 9: '9', 8: '8', 7: '7', 6: '6', 5: '5', 4: '4', 3: '3', 2: '2', 1: 'ace' };

/** A hand's name, as a player says it: *Pair of 9s*, *Kings full of 7s*, *Flush, ace high*. */
export function handName(value: number): string {
  const [a, , c, d] = ranksOf(value) as [number, number, number, number, number];
  const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);
  switch (categoryOf(value)) {
    case STRAIGHT_FLUSH:
      return a === 14 ? 'Royal flush' : `Straight flush, ${SINGLE[a]} high`;
    case QUADS:
      return `Four ${PLURAL[a]}`;
    case FULL_HOUSE:
      return `${cap(PLURAL[a]!)} full of ${PLURAL[d]}`;
    case FLUSH:
      return `Flush, ${SINGLE[a]} high`;
    case STRAIGHT:
      return `Straight, ${SINGLE[a]} high`;
    case TRIPS:
      return `Three ${PLURAL[a]}`;
    case TWO_PAIR:
      return `${cap(PLURAL[a]!)} and ${PLURAL[c]}`;
    case PAIR:
      return `Pair of ${PLURAL[a]}`;
    default:
      return `${cap(SINGLE[a]!)} high`;
  }
}

/** The rank of a card as a word in a kicker: *with a 3*, *with a king*. */
export const rankWord = (rank: Rank | number): string => SINGLE[rank] ?? String(rank);

/**
 * What a row says beside the other: its best hand's name, and where the two rows' names are the same, what decides
 * between them (*Pair of 5s, 3 kicker*), or the next hand (*Three kings + 5 high*). `other` may be empty.
 */
export function rowCaption(row: readonly Card[], other: readonly Card[], wild: Wild = 'twos'): string {
  const mine = rowHands(row, wild);
  if (mine.length === 0) return '';
  const theirs = rowHands(other, wild);
  const first = handName(mine[0]!.value);
  if (theirs.length === 0 || handName(theirs[0]!.value) !== first) return first;
  // The same name: the first hand's kickers decide, or else the next hands.
  const ma = ranksOf(mine[0]!.value);
  const ta = ranksOf(theirs[0]!.value);
  for (let i = 0; i < 5; i++) {
    if (ma[i] === ta[i]) continue;
    const r = ma[i]!;
    return r === 0 ? first : `${first}, ${rankWord(r)} kicker`;
  }
  for (let k = 1; k < Math.max(mine.length, theirs.length); k++) {
    const m = mine[k];
    const t = theirs[k];
    if (m && t && m.value === t.value) continue;
    return m ? `${first} + ${handName(m.value).replace(/^./, (x) => x.toLowerCase())}` : first;
  }
  return first;
}

/** How many of a best five's cards make its category (the rest are kickers), by category. */
const MADE: Record<number, number> = { [HIGH_CARD]: 1, [PAIR]: 2, [TWO_PAIR]: 4, [TRIPS]: 3, [STRAIGHT]: 5, [FLUSH]: 5, [FULL_HOUSE]: 5, [QUADS]: 4, [STRAIGHT_FLUSH]: 5 };

/**
 * The cards of a row's best five that show what it is against the other row: the cards that make its hand (the pair,
 * not its kickers), and a kicker only when it is what decides between the two rows, down to the one that does. A pair
 * of 9s against ace high is the two 9s; a pair of 9s against a pair of 9s is the 9s and the kickers down to the first
 * that differs. Best fives that tie whole show whole. Wild cards count as the cards they stand for.
 */
export function decidingCards(row: readonly Card[], other: readonly Card[], wild: Wild = 'twos'): Card[] {
  const mine = bestFive(row, wild);
  if (!mine) return [];
  const made = MADE[categoryOf(mine.value)]!;
  const theirs = bestFive(other, wild);
  if (!theirs) return mine.used.slice(0, made);
  const a = ranksOf(mine.value);
  const b = ranksOf(theirs.value);
  if (categoryOf(mine.value) !== categoryOf(theirs.value)) return mine.used.slice(0, made);
  const differ = a.findIndex((r, i) => r !== b[i]);
  if (differ === -1) return [...mine.used];
  return mine.used.slice(0, Math.max(made, differ + 1));
}
