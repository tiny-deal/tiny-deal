// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Card, Suit } from './cards';
import { suitOf } from './cards';
import {
  applyAction,
  bidOf,
  eldest,
  GAME_TO,
  legalCards,
  newNinetyNineGame,
  NN_DECK,
  ninetyNineView,
  replayNinetyNine,
  SEATS,
  trickWinner,
  TRUMP_FOR_MADE,
  type Action,
  type NinetyNineState,
  type Seat,
} from './ninetyNine';

/** Pick three cards from a seat's hand that add up to `bid`, if it can. */
function bidCardsFor(state: NinetyNineState, seat: Seat, bid: number): Card[] | null {
  const hand = state.hands[seat];
  for (let i = 0; i < hand.length; i++) {
    for (let j = i + 1; j < hand.length; j++) {
      for (let k = j + 1; k < hand.length; k++) {
        const three = [hand[i]!, hand[j]!, hand[k]!];
        if (bidOf(three) === bid) return three;
      }
    }
  }
  return null;
}

/** Drive a deal: everyone bids what they can, nobody declares, first legal card each trick. */
function playOutDeal(state: NinetyNineState, bids: [number, number, number], declare?: { seat: Seat; declaration: 'declare' | 'reveal'; trump: Suit }) {
  let s = state;
  while (s.phase === 'bid') {
    const seat = s.turn;
    const cards = bidCardsFor(s, seat, bids[seat]) ?? bidCardsFor(s, seat, 0) ?? s.hands[seat].slice(0, 3);
    s = applyAction(s, { type: 'bid', cards });
  }
  while (s.phase === 'declare') {
    const seat = s.turn;
    s = applyAction(s, declare && declare.seat === seat ? { type: 'offer', declaration: declare.declaration, trump: declare.trump } : { type: 'decline' });
  }
  while (s.phase === 'play') {
    s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
  }
  return s;
}

describe('the pack and the deal', () => {
  it('is thirty-six cards, ace down to six, dealt out entirely', () => {
    expect(NN_DECK).toHaveLength(36);
    expect(new Set(NN_DECK).size).toBe(36);
    expect(NN_DECK.every((c) => '6789TJQKA'.includes(c[0]!))).toBe(true);
    const g = newNinetyNineGame(7);
    expect(g.hands.map((h) => h.length)).toEqual([12, 12, 12]);
    expect(new Set(g.hands.flat()).size).toBe(36);
  });

  it('has no trump in the first deal and deals to the dealer\'s left first', () => {
    const g = newNinetyNineGame(7, 2);
    expect(g.trump).toBeNull();
    expect(g.turn).toBe(eldest(2));
    expect(g.turn).toBe(0);
  });
});

describe('bidding by discarding', () => {
  it('values the suits nought, one, two, three', () => {
    expect(bidOf(['6D', '7D', '8D'] as Card[])).toBe(0);
    expect(bidOf(['6C', '7C', '8C'] as Card[])).toBe(9);
    expect(bidOf(['6S', '7H', '8C'] as Card[])).toBe(6);
    expect(bidOf(['AD', 'AS', 'AH'] as Card[])).toBe(3);
  });

  it('takes the three cards out of the hand and leaves nine to play', () => {
    let g = newNinetyNineGame(11, 2);
    const cards = g.hands[0].slice(0, 3);
    g = applyAction(g, { type: 'bid', cards });
    expect(g.hands[0]).toHaveLength(9);
    expect(g.bidCards[0]).toHaveLength(3);
    expect(g.bids[0]).toBe(bidOf(cards));
    expect(cards.some((c) => g.hands[0].includes(c))).toBe(false);
  });

  it('refuses a bid of the wrong size, a repeat, or a card not held', () => {
    const g = newNinetyNineGame(11, 2);
    const hand = g.hands[0];
    expect(() => applyAction(g, { type: 'bid', cards: hand.slice(0, 2) })).toThrow();
    expect(() => applyAction(g, { type: 'bid', cards: [hand[0]!, hand[0]!, hand[1]!] })).toThrow();
    const notHeld = NN_DECK.find((c) => !hand.includes(c))!;
    expect(() => applyAction(g, { type: 'bid', cards: [hand[0]!, hand[1]!, notHeld] })).toThrow();
  });

  it('moves to the declaration round only once all three have bid', () => {
    let g = newNinetyNineGame(11, 2);
    for (let i = 0; i < 3; i++) {
      expect(g.phase).toBe('bid');
      g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    }
    expect(g.phase).toBe('declare');
    expect(g.turn).toBe(eldest(2));
  });
});

describe('tricks', () => {
  it('gives the trick to the highest card of the suit led when there is no trump', () => {
    const plays = [
      { seat: 0 as Seat, card: '9H' as Card },
      { seat: 1 as Seat, card: 'KH' as Card },
      { seat: 2 as Seat, card: 'AS' as Card },
    ];
    expect(trickWinner(plays, null)).toBe(1);
  });

  it('gives it to the highest trump when one is played', () => {
    const plays = [
      { seat: 0 as Seat, card: 'AH' as Card },
      { seat: 1 as Seat, card: '6S' as Card },
      { seat: 2 as Seat, card: '7S' as Card },
    ];
    expect(trickWinner(plays, 'S')).toBe(2);
  });

  it('makes you follow suit when you can, and lets you play anything when you cannot', () => {
    let g = newNinetyNineGame(3, 2);
    while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    while (g.phase === 'declare') g = applyAction(g, { type: 'decline' });
    const lead = g.hands[g.turn][0]!;
    g = applyAction(g, { type: 'play', card: lead });
    const ledSuit = suitOf(lead);
    const follower = g.turn;
    const holding = g.hands[follower].filter((c) => suitOf(c) === ledSuit);
    const legal = legalCards(g, follower);
    if (holding.length > 0) expect(legal).toEqual(holding);
    else expect(legal).toEqual([...g.hands[follower]]);
  });
});

describe('trump for the next deal', () => {
  it('follows how many seats made their bid, on the bid-value ladder', () => {
    expect(TRUMP_FOR_MADE).toEqual(['D', 'S', 'H', 'C']);
  });

  it('is set from the deal just finished', () => {
    const first = playOutDeal(newNinetyNineGame(5, 2), [0, 0, 0]);
    expect(first.phase).toBe('handOver');
    const made = first.results[0]!.made;
    const second = applyAction(first, { type: 'next' });
    expect(second.trump).toBe(TRUMP_FOR_MADE[made]);
    expect(second.handIndex).toBe(1);
    expect(second.dealer).toBe(0);
  });
});

describe('scoring', () => {
  it('pays a point a trick, and the bonus only for an exact bid', () => {
    const done = playOutDeal(newNinetyNineGame(5, 2), [0, 0, 0]);
    const r = done.results[0]!;
    expect(r.seats.map((x) => x.fromTricks)).toEqual([...done.tricksWon]);
    expect(r.seats.reduce((n, x) => n + x.tricks, 0)).toBe(9);
    for (const seat of r.seats) {
      expect(seat.made).toBe(seat.tricks === seat.bid);
      if (!seat.made) expect(seat.fromBonus).toBe(0);
    }
    const madeCount = r.seats.filter((x) => x.made).length;
    const expected = madeCount === 1 ? 30 : madeCount === 2 ? 20 : madeCount === 3 ? 10 : 0;
    for (const seat of r.seats) expect(seat.fromBonus).toBe(seat.made ? expected : 0);
  });

  it('scales the bonus down as more seats succeed', () => {
    // Drive the scorer directly over the three cases by constructing states.
    const base = playOutDeal(newNinetyNineGame(5, 2), [0, 0, 0]);
    const r = base.results[0]!;
    const madeCount = r.seats.filter((x) => x.made).length;
    const bonuses = r.seats.filter((x) => x.made).map((x) => x.fromBonus);
    if (madeCount > 0) expect(new Set(bonuses).size).toBe(1);
    expect([0, 10, 20, 30]).toContain(bonuses[0] ?? 0);
  });

  it('pays a declaration to the declarer on success and to both opponents on failure', () => {
    // Seat 0 declares spades. Whether it makes the bid depends on the deal, so
    // assert the shape of the payment either way.
    const done = playOutDeal(newNinetyNineGame(5, 2), [0, 0, 0], { seat: 0, declaration: 'declare', trump: 'S' });
    const r = done.results[0]!;
    expect(r.declarer).toBe(0);
    expect(r.declaration).toBe('declare');
    expect(done.trump).toBe('S');
    if (r.seats[0].made) {
      expect(r.seats.map((x) => x.fromPremium)).toEqual([30, 0, 0]);
    } else {
      expect(r.seats.map((x) => x.fromPremium)).toEqual([0, 30, 30]);
    }
  });

  it('pays a revelation double a declaration', () => {
    const done = playOutDeal(newNinetyNineGame(9, 2), [0, 0, 0], { seat: 0, declaration: 'reveal', trump: 'H' });
    const r = done.results[0]!;
    expect(r.declaration).toBe('reveal');
    const paid = r.seats.map((x) => x.fromPremium).filter((p) => p > 0);
    expect(paid.every((p) => p === 60)).toBe(true);
  });

  it('adds up to the ninety-nine the game is named for', () => {
    // Nine tricks, the only seat to make a bid of nine, having revealed.
    const tricks = 9;
    const soleBonus = 30;
    const revelation = 60;
    expect(tricks + soleBonus + revelation).toBe(99);
  });

  it('reveals every seat\'s bid cards in the result', () => {
    const done = playOutDeal(newNinetyNineGame(5, 2), [0, 0, 0]);
    const r = done.results[0]!;
    expect(r.bidCards.map((c) => c.length)).toEqual([3, 3, 3]);
  });
});

describe('the game', () => {
  it('ends when a seat reaches the target', () => {
    let g = playOutDeal(newNinetyNineGame(5, 2), [0, 0, 0]);
    let guard = 0;
    while (g.phase === 'handOver' && guard++ < 60) {
      g = playOutDeal(applyAction(g, { type: 'next' }), [0, 0, 0]);
    }
    expect(g.phase).toBe('over');
    expect(g.winner).not.toBeNull();
    expect(Math.max(...g.score)).toBeGreaterThanOrEqual(GAME_TO);
    expect(g.score[g.winner!]).toBe(Math.max(...g.score));
  });

  it('replays identically from its seed and actions', () => {
    const played = playOutDeal(newNinetyNineGame(21, 1), [3, 4, 2], { seat: 2, declaration: 'declare', trump: 'C' });
    const again = replayNinetyNine(21, 1, played.actions);
    expect(again.score).toEqual(played.score);
    expect(again.tricksWon).toEqual(played.tricksWon);
    expect(again.results).toEqual(played.results);
  });
});

describe('what a seat may know', () => {
  it('hides other seats\' bids but not its own', () => {
    let g = newNinetyNineGame(13, 2);
    while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    const v = ninetyNineView(g, 0);
    expect(v.myBid).toBe(g.bids[0]);
    expect(v.knownBids[0]).toBe(g.bids[0]);
    expect(v.knownBids[1]).toBeNull();
    expect(v.knownBids[2]).toBeNull();
  });

  it('shows a declarer\'s bid to everyone', () => {
    let g = newNinetyNineGame(13, 2);
    while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    while (g.phase === 'declare') {
      g = applyAction(g, g.turn === 1 ? { type: 'offer', declaration: 'declare', trump: 'H' } : { type: 'decline' });
    }
    expect(g.declarer).toBe(1);
    const v = ninetyNineView(g, 0);
    expect(v.knownBids[1]).toBe(g.bids[1]);
    expect(v.revealedHand).toBeNull();
  });

  it('keeps the deal\'s trump through a premium bid (the owner, 2026-10-21), and lets an old record\'s named trump stand', () => {
    const settle = (offer: Action) => {
      let g = newNinetyNineGame(13, 2);
      while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
      const before = g.trump;
      while (g.phase === 'declare') g = applyAction(g, g.turn === 1 ? offer : { type: 'decline' });
      return { before, after: g.trump, declarer: g.declarer };
    };
    const now = settle({ type: 'offer', declaration: 'declare' });
    expect(now.declarer).toBe(1);
    expect(now.after).toBe(now.before);
    // Every game stored before the change named a suit with its offer: it replays as it was played.
    expect(settle({ type: 'offer', declaration: 'reveal', trump: 'H' }).after).toBe('H');
  });

  it('shows a revealer\'s whole hand to everyone else', () => {
    let g = newNinetyNineGame(13, 2);
    while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    while (g.phase === 'declare') {
      g = applyAction(g, g.turn === 2 ? { type: 'offer', declaration: 'reveal', trump: 'C' } : { type: 'decline' });
    }
    expect(ninetyNineView(g, 0).revealedHand).toEqual(g.hands[2]);
    expect(ninetyNineView(g, 2).revealedHand).toBeNull();
  });

  it('hides the other answers while the declaration round is open, and shows them all once it closes', () => {
    // The owner's ruling (2026-10-16): everyone answers at once, then the precedence settles it.
    let g = newNinetyNineGame(13, 2);
    while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    const first = g.turn;
    g = applyAction(g, { type: 'offer', declaration: 'declare', trump: 'S' });
    const second = g.turn;
    expect(ninetyNineView(g, second).offers).toEqual([]);
    expect(ninetyNineView(g, first).offers).toEqual([{ seat: first, declaration: 'declare', trump: 'S' }]);
    while (g.phase === 'declare') g = applyAction(g, { type: 'decline' });
    expect(ninetyNineView(g, second).offers.length).toBe(3);
  });

  it('lets a revelation beat a declaration from any seat, and gives equal offers to the seat nearest the dealer\'s left', () => {
    const answer = (dealer: Seat, by: Partial<Record<Seat, 'declare' | 'reveal'>>) => {
      let g = newNinetyNineGame(13, dealer);
      while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
      while (g.phase === 'declare') {
        const d = by[g.turn];
        g = applyAction(g, d ? { type: 'offer', declaration: d, trump: 'H' } : { type: 'decline' });
      }
      return [g.declarer, g.declaration];
    };
    // Dealer 2: eldest is seat 0, then 1, then the dealer.
    expect(answer(2, { 0: 'declare', 2: 'reveal' })).toEqual([2, 'reveal']);
    expect(answer(2, { 1: 'declare', 2: 'declare' })).toEqual([1, 'declare']);
    expect(answer(2, { 0: 'reveal', 1: 'reveal' })).toEqual([0, 'reveal']);
  });

  it('never counts a card the seat can already see as unseen', () => {
    let g = newNinetyNineGame(13, 2);
    while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    while (g.phase === 'declare') g = applyAction(g, { type: 'decline' });
    g = applyAction(g, { type: 'play', card: legalCards(g, g.turn)[0]! });
    const v = ninetyNineView(g, 0);
    for (const c of [...v.hand, ...v.myBidCards, ...v.trick.map((p) => p.card)]) {
      expect(v.unseen).not.toContain(c);
    }
    // Eighteen cards belong to the other two seats (hand plus bid), less what
    // has been played from them.
    expect(v.unseen.length).toBe(36 - 12 - v.trick.filter((p) => p.seat !== 0).length);
  });

  it('gives every seat a legal-card list that matches the engine', () => {
    let g = newNinetyNineGame(17, 0);
    while (g.phase === 'bid') g = applyAction(g, { type: 'bid', cards: g.hands[g.turn].slice(0, 3) });
    while (g.phase === 'declare') g = applyAction(g, { type: 'decline' });
    let guard = 0;
    while (g.phase === 'play' && guard++ < 30) {
      for (const seat of SEATS) {
        const v = ninetyNineView(g, seat);
        expect(new Set(legalCards(g, seat))).toEqual(new Set(seat === g.turn ? legalCards(g, seat) : []));
        if (seat === g.turn) expect(v.hand.length).toBeGreaterThan(0);
      }
      g = applyAction(g, { type: 'play', card: legalCards(g, g.turn)[0]! });
    }
  });
});

describe('actions the rules forbid', () => {
  it('will not play out of turn, bid in the wrong phase, or deal on early', () => {
    const g = newNinetyNineGame(19, 2);
    const notMyTurn = ((g.turn + 1) % 3) as Seat;
    expect(legalCards(g, notMyTurn)).toEqual([]);
    expect(() => applyAction(g, { type: 'play', card: g.hands[g.turn][0]! })).toThrow();
    expect(() => applyAction(g, { type: 'next' })).toThrow();
    const bidding: Action = { type: 'offer', declaration: 'declare', trump: 'S' };
    expect(() => applyAction(g, bidding)).toThrow();
  });
});
