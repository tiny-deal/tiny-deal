// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { suitOf, type Card } from './cards';
import {
  applyAction,
  eldest,
  forbiddenBid,
  handSizes,
  handPoints,
  OH_SHT_NOW,
  OH_SHT_RULES,
  legalBids,
  legalBidsFromView,
  legalCards,
  legalCardsFromView,
  newOhShtGame,
  next,
  ohShtView,
  replayOhSht,
  seatsAt,
  trickWinner,
  voidsFromTricks,
  type OhShtState,
  type Seat,
} from './ohSht';

const SEATS = seatsAt(5);
import { mulberry32 } from './rng';

/** 1, 2, … `n`. */
const upTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** One random legal action (the next hand dealt between hands). */
function step(s: OhShtState, rng: () => number): OhShtState {
  if (s.phase === 'handOver') return applyAction(s, { type: 'next' });
  if (s.phase === 'bid') {
    const bids = legalBids(s, s.turn);
    return applyAction(s, { type: 'bid', bid: bids[Math.floor(rng() * bids.length)]! });
  }
  const cards = legalCards(s, s.turn);
  return applyAction(s, { type: 'play', card: cards[Math.floor(rng() * cards.length)]! });
}

function playOut(seed: number, dealer: Seat = 4): OhShtState[] {
  const rng = mulberry32(seed * 7 + 1);
  const out = [newOhShtGame(seed, dealer, OH_SHT_NOW)];
  while (out[out.length - 1]!.phase !== 'over') out.push(step(out[out.length - 1]!, rng));
  return out;
}

/** The last hand, ten cards each, with `dealer` dealing it: the hands before played at random. */
function tenCards(seed: number, dealer: Seat = 4): OhShtState {
  const rng = mulberry32(seed * 7 + 3);
  let s = newOhShtGame(seed, (((dealer - 7) % 5) + 5) % 5 as Seat, OH_SHT_NOW);
  while (s.handIndex < 7) s = step(s, rng);
  return s;
}

describe('the hands', () => {
  it('run from three cards up to the most the pack deals evenly', () => {
    const at = (seats: number) => handSizes({ ...OH_SHT_NOW, seats });
    expect(at(4)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(at(5)).toEqual([3, 4, 5, 6, 7, 8, 9, 10]);
    expect(at(6)).toEqual([3, 4, 5, 6, 7, 8]);
    expect(newOhShtGame(1, 4, OH_SHT_NOW).size).toBe(3);
  });

  it('ran from one card up to ten, or eight, by version 1, which a log with no version still means', () => {
    const at = (seats: number) => handSizes({ seats });
    expect([at(4), at(5)]).toEqual([upTo(10), upTo(10)]);
    expect(at(6)).toEqual(upTo(8));
    expect(newOhShtGame(1).size).toBe(1);
  });

  it('deals each seat the hand size, one at a time from the left, and turns the next card for trump', () => {
    const s = tenCards(42);
    expect(s.size).toBe(10);
    expect(s.dealer).toBe(4);
    for (const seat of SEATS) expect(s.hands[seat].length).toBe(10);
    const all = [...s.hands.flat(), s.trumpCard];
    expect(new Set(all).size).toBe(51);
    expect(s.phase).toBe('bid');
  });

  it('starts with the player to the Dealer’s left, bidding and then leading', () => {
    const s = newOhShtGame(1, 2);
    expect(s.turn).toBe(3);
    expect(s.leader).toBe(3);
    expect(eldest(4, 5)).toBe(0);
  });
});

describe('bidding', () => {
  it('goes clockwise from the Dealer’s left, the Dealer last', () => {
    let s = newOhShtGame(5, 4);
    const order: Seat[] = [];
    while (s.phase === 'bid') {
      order.push(s.turn);
      s = applyAction(s, { type: 'bid', bid: 0 === forbiddenBid(s) ? 1 : 0 });
    }
    expect(order).toEqual([0, 1, 2, 3, 4]);
    expect(s.phase).toBe('play');
    expect(s.turn).toBe(0);
  });

  it('sticks the Dealer: the bid that would make the total the hand’s size is refused', () => {
    let s = tenCards(7, 4);
    for (const b of [2, 3, 1, 2]) s = applyAction(s, { type: 'bid', bid: b });
    expect(s.turn).toBe(4);
    expect(forbiddenBid(s)).toBe(2);
    expect(legalBids(s, 4)).not.toContain(2);
    expect(() => applyAction(s, { type: 'bid', bid: 2 })).toThrow('illegal bid');
    expect(applyAction(s, { type: 'bid', bid: 0 }).phase).toBe('play');
  });

  it('leaves the Dealer free when the others already bid past the hand', () => {
    let s = tenCards(7, 4);
    for (const b of [4, 4, 3, 0]) s = applyAction(s, { type: 'bid', bid: b });
    expect(forbiddenBid(s)).toBeNull();
    expect(legalBids(s, 4)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('refuses a bid out of turn or above the hand size', () => {
    const s = newOhShtGame(9, 4);
    expect(legalBids(s, 3)).toEqual([]);
    expect(() => applyAction(s, { type: 'bid', bid: 11 })).toThrow('illegal bid');
    expect(() => applyAction(s, { type: 'bid', bid: -1 })).toThrow('illegal bid');
  });
});

describe('play', () => {
  it('must follow suit, and may play anything when void', () => {
    const view = ohShtView(tenCards(3), 0);
    expect(view.hand.length).toBe(10);
    let s = tenCards(3, 4);
    while (s.phase === 'bid') s = applyAction(s, { type: 'bid', bid: legalBids(s, s.turn)[0]! });
    const lead = legalCards(s, 0)[0]!;
    s = applyAction(s, { type: 'play', card: lead });
    const hand = s.hands[1];
    const follow = hand.filter((c) => suitOf(c) === suitOf(lead));
    expect(legalCards(s, 1)).toEqual(follow.length > 0 ? follow : [...hand]);
  });

  it('gives the trick to the highest trump, or else the highest of the suit led', () => {
    const plays = (cards: Card[]) => cards.map((card, i) => ({ seat: i as Seat, card }));
    expect(trickWinner(plays(['KH', 'AH', '2S', 'QH', '3D']), 'S')).toBe(2);
    expect(trickWinner(plays(['KH', 'AH', '2D', 'QH', '3D']), 'S')).toBe(1);
    // With no trump, only the suit led can win.
    expect(trickWinner(plays(['KH', 'AH', '2S', 'QH', 'AD']), null)).toBe(1);
    expect(trickWinner(plays(['5C', '2S', '3S', 'AC', 'KS']), 'S')).toBe(4);
  });

  it('lets the trick’s winner lead the next', () => {
    const states = playOut(11);
    for (let i = 1; i < states.length; i++) {
      const [a, b] = [states[i - 1]!, states[i]!];
      if (b.tricks.length === a.tricks.length + 1 && b.phase === 'play') expect(b.turn).toBe(b.tricks[b.tricks.length - 1]!.winner);
    }
  });
});

describe('scoring', () => {
  it('scores ten plus the bid when made, nothing when missed', () => {
    for (const size of [3, 10]) {
      expect(handPoints(0, 0, size, OH_SHT_RULES)).toBe(10);
      expect(handPoints(3, 3, size, OH_SHT_RULES)).toBe(13);
      expect(handPoints(3, 2, size, OH_SHT_RULES)).toBe(0);
      expect(handPoints(0, 1, size, OH_SHT_RULES)).toBe(0);
    }
  });

  it('by the Alternate, scores Glassman’s book’s five examples, from the eighth round', () => {
    const rules = { ...OH_SHT_RULES, scoring: 'glassman' } as const;
    const at = (bid: number, tricks: number) => handPoints(bid, tricks, 8, rules);
    expect(at(4, 4)).toBe(14);
    // The draft says 2 here, against its own rule: "one for each trick, no bonus".
    expect(at(2, 1)).toBe(1);
    expect(at(1, 2)).toBe(2);
    expect(at(0, 1)).toBe(1);
    expect(at(0, 0)).toBe(13);
  });

  it('by either scoring a game is the same cards, and only its made zeros and missed bids score differently', () => {
    const end = playOut(7).at(-1)!;
    const other = replayOhSht(7, end.results[0]!.dealer, end.actions, { ...OH_SHT_NOW, scoring: 'glassman' });
    const cells = end.results.flatMap((r, i) => r.seats.map((x, s) => ({ x, y: other.results[i]!.seats[s]!, size: r.size })));
    expect(cells.some(({ x }) => x.made && x.bid === 0)).toBe(true);
    for (const { x, y, size } of cells) expect(y).toEqual({ ...x, points: !x.made ? x.tricks : x.bid === 0 ? 5 + size : x.points });
  });
});

describe('whole games, played at random', () => {
  const seeds = Array.from({ length: 60 }, (_, i) => i + 1);

  it('hold every rule from first bid to last trick', () => {
    for (const seed of seeds) {
      const states = playOut(seed, (seed % 5) as Seat);
      const end = states[states.length - 1]!;
      expect(end.results.length).toBe(8);
      for (const [i, r] of end.results.entries()) {
        expect(r.size).toBe(handSizes(OH_SHT_NOW)[i]);
        // The Dealer is stuck: no hand's bids add up to its size.
        expect(r.seats.reduce((t, x) => t + x.bid, 0)).not.toBe(r.size);
        expect(r.seats.reduce((t, x) => t + x.tricks, 0)).toBe(r.size);
        for (const x of r.seats) expect(x.points).toBe(handPoints(x.bid, x.tricks, r.size, OH_SHT_NOW));
        // The deal passes to the left.
        if (i > 0) expect(r.dealer).toBe(next(end.results[i - 1]!.dealer, 5));
      }
      for (const s of SEATS) expect(end.score[s]).toBe(end.results.reduce((t, r) => t + r.seats[s]!.points, 0));
      const top = Math.max(...end.score);
      expect(end.winners).toEqual(SEATS.filter((s) => end.score[s] === top));
      // A game is its seed, its first Dealer and its actions.
      expect(replayOhSht(seed, (seed % 5) as Seat, end.actions, OH_SHT_NOW)).toEqual(end);
    }
  });

  it('keep every card in exactly one place', () => {
    for (const seed of seeds.slice(0, 15)) {
      for (const s of playOut(seed)) {
        if (s.phase === 'over' || s.phase === 'handOver') continue;
        const cards = [...s.hands.flat(), s.trumpCard, ...s.trick.map((p) => p.card), ...s.tricks.flatMap((t) => t.plays.map((p) => p.card))];
        expect(new Set(cards).size).toBe(cards.length);
        expect(cards.length).toBe(s.size * 5 + 1);
      }
    }
  });

  it('give each seat a view that agrees with the table', () => {
    for (const s of playOut(23).filter((x) => x.phase === 'bid' || x.phase === 'play')) {
      const v = ohShtView(s, s.turn);
      expect(legalCardsFromView(v)).toEqual(legalCards(s, s.turn));
      expect(legalBidsFromView(v)).toEqual(legalBids(s, s.turn));
      // Unseen: everything but your hand, the turned trump and the cards played.
      const played = s.tricks.length * 5 + s.trick.length;
      expect(v.unseen.length).toBe(52 - v.hand.length - 1 - played);
      for (const c of v.hand) expect(v.unseen).not.toContain(c);
      expect(v.unseen).not.toContain(s.trumpCard);
    }
  });

  it('know who showed out of a suit', () => {
    for (const s of playOut(31).filter((x) => x.phase === 'play')) {
      const voids = voidsFromTricks(s.tricks, s.trick, 5);
      for (const seat of SEATS) for (const suit of voids[seat]) expect(s.hands[seat].some((c) => suitOf(c) === suit)).toBe(false);
    }
  });
});

describe.each([
  [4, 1, 1, 10],
  [6, 1, 1, 8],
  [4, 2, 3, 13],
  [6, 2, 3, 8],
])('at a table of %i, by version %i', (n, version, first, most) => {
  it(`deals ${first} up to ${most}, a card turned whenever one is left, and the deal goes all the way round`, () => {
    const rng = mulberry32(n);
    const rules = { ...OH_SHT_RULES, seats: n, ...(version > 1 ? { version } : {}) };
    let s = newOhShtGame(77, undefined, rules);
    expect(s.dealer).toBe(n - 1);
    while (s.phase !== 'over') {
      if (s.phase === 'bid' && s.bids.every((b) => b === null)) {
        const left = 52 - n * s.size;
        const all = [...s.hands.flat(), ...(s.trumpCard ? [s.trumpCard] : [])];
        expect(s.hands.map((h) => h.length)).toEqual(seatsAt(n).map(() => s.size));
        expect(new Set(all).size).toBe(n * s.size + Math.min(1, left));
        // Four hands of thirteen are the whole pack: no trump, and nothing unseen but what the others hold.
        expect(s.trumpCard === null).toBe(left === 0);
        expect(ohShtView(s, 0).trump === null).toBe(left === 0);
        expect(ohShtView(s, 0).unseen.length).toBe(52 - s.size - Math.min(1, left));
      }
      s = step(s, rng);
    }
    expect(s.results.map((r) => r.size)).toEqual(upTo(most).slice(first - 1));
    expect(s.results.map((r) => r.dealer)).toEqual(s.results.map((_, i) => (n - 1 + i) % n));
    for (const r of s.results) expect(r.seats.reduce((t, x) => t + x.tricks, 0)).toBe(r.size);
    expect(s.tricks.every((t) => t.plays.length === n)).toBe(true);
    expect(replayOhSht(77, (n - 1) as Seat, s.actions, rules)).toEqual(s);
  });
});
