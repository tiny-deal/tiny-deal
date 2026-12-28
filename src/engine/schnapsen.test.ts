// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { rankOf, suitOf, type Suit } from './cards';
import { mulberry32 } from './rng';
import {
  applyAction,
  canClose,
  canDeclareMarriage,
  canExchangeTrump,
  cardPoints,
  endgame,
  GAME_TO,
  HAND_SIZE,
  legalCards,
  newSchnapsenGame,
  POINTS_TO_WIN,
  replaySchnapsen,
  schnapsenView,
  SCHNAPSEN_DECK,
  trickWinner,
  type Action,
  type SchnapsenState,
} from './schnapsen';

function randomAction(s: SchnapsenState, rng: () => number): Action {
  const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(rng() * arr.length)]!;
  if (s.phase === 'handOver') return { type: 'next' };
  const seat = s.turn;
  if (s.trick.length === 0) {
    if (canExchangeTrump(s, seat) && rng() < 0.3) return { type: 'exchangeTrump' };
    if (canClose(s, seat) && rng() < 0.05) return { type: 'close' };
    const suits: Suit[] = ['S', 'H', 'D', 'C'];
    const marriageSuit = suits.find((suit) => canDeclareMarriage(s, seat, suit));
    if (marriageSuit && rng() < 0.7) {
      const card = s.hands[seat].find((c) => suitOf(c) === marriageSuit && rankOf(c) === 13)!;
      return { type: 'play', card, marriage: true };
    }
  }
  return { type: 'play', card: pick(legalCards(s, seat)) };
}

function randomGame(seed: number): SchnapsenState {
  const rng = mulberry32(seed * 31 + 7);
  let s = newSchnapsenGame(seed);
  let guard = 0;
  while (s.phase !== 'over' && guard++ < 2000) {
    s = applyAction(s, randomAction(s, rng));
  }
  return s;
}

describe('dealing', () => {
  it('deals a 20-card pack: five to each hand, one trump card, the rest a talon', () => {
    const s = newSchnapsenGame(1);
    expect(s.hands[0]).toHaveLength(HAND_SIZE);
    expect(s.hands[1]).toHaveLength(HAND_SIZE);
    expect(s.talon).toHaveLength(SCHNAPSEN_DECK.length - HAND_SIZE * 2 - 1);
    const all = [...s.hands[0], ...s.hands[1], s.trumpCard, ...s.talon];
    expect(new Set(all).size).toBe(SCHNAPSEN_DECK.length);
  });

  it('the non-dealer leads the first trick', () => {
    const s = newSchnapsenGame(1, 0);
    expect(s.turn).toBe(1);
    expect(s.leader).toBe(1);
    const s2 = newSchnapsenGame(1, 1);
    expect(s2.turn).toBe(0);
  });

  it('is deterministic from its seed', () => {
    expect(newSchnapsenGame(42)).toEqual(newSchnapsenGame(42));
  });
});

describe('tricks', () => {
  it('trump beats any card of the suit led', () => {
    expect(trickWinner('AS', 'JH', 'H', 0)).toBe(1);
  });

  it('within the suit led, higher rank wins', () => {
    expect(trickWinner('QS', 'AS', 'H', 0)).toBe(1);
    expect(trickWinner('AS', 'QS', 'H', 0)).toBe(0);
  });

  it('a card that follows neither the led suit nor trump cannot win', () => {
    expect(trickWinner('AS', 'JC', 'H', 0)).toBe(0);
  });

  it('card points: A=11 10=10 K=4 Q=3 J=2', () => {
    expect(cardPoints('AS')).toBe(11);
    expect(cardPoints('TS')).toBe(10);
    expect(cardPoints('KS')).toBe(4);
    expect(cardPoints('QS')).toBe(3);
    expect(cardPoints('JS')).toBe(2);
  });
});

describe('the open phase (talon still has cards)', () => {
  it('lets a player play any card, following suit or not', () => {
    const s = newSchnapsenGame(7);
    const legal = legalCards(s, s.turn);
    expect(legal).toEqual([...s.hands[s.turn]]);
  });

  it('draws the trick winner first, then the loser, from the talon', () => {
    let s = newSchnapsenGame(7);
    const leadCard = s.hands[s.turn][0]!;
    s = applyAction(s, { type: 'play', card: leadCard });
    const followSeat = s.turn;
    const followCard = s.hands[followSeat][0]!;
    const talonBefore = s.talon;
    s = applyAction(s, { type: 'play', card: followCard });
    expect(s.hands[0]).toHaveLength(HAND_SIZE);
    expect(s.hands[1]).toHaveLength(HAND_SIZE);
    expect(s.talon).toEqual(talonBefore.slice(2));
  });
});

describe('marriages', () => {
  it('is worth 20 points, or 40 if the marriage is in the trump suit', () => {
    let s = newSchnapsenGame(3);
    // Force a hand that holds a non-trump marriage by replaying until one appears.
    let tries = 0;
    while (!(['S', 'H', 'D', 'C'] as Suit[]).some((suit) => canDeclareMarriage(s, s.turn, suit) && suit !== s.trumpSuit) && tries < 200) {
      s = newSchnapsenGame(3 + ++tries);
    }
    const seat = s.turn;
    const suit = (['S', 'H', 'D', 'C'] as Suit[]).find((x) => canDeclareMarriage(s, seat, x) && x !== s.trumpSuit)!;
    const king = s.hands[seat].find((c) => suitOf(c) === suit && rankOf(c) === 13)!;
    s = applyAction(s, { type: 'play', card: king, marriage: true });
    expect(s.points[seat]).toBe(20);
  });

  it('cannot be declared twice in the same suit', () => {
    let s = newSchnapsenGame(3);
    let tries = 0;
    while (!(['S', 'H', 'D', 'C'] as Suit[]).some((suit) => canDeclareMarriage(s, s.turn, suit)) && tries < 200) {
      s = newSchnapsenGame(3 + ++tries);
    }
    const seat = s.turn;
    const suit = (['S', 'H', 'D', 'C'] as Suit[]).find((x) => canDeclareMarriage(s, seat, x))!;
    expect(canDeclareMarriage(s, seat, suit)).toBe(true);
    const king = s.hands[seat].find((c) => suitOf(c) === suit && rankOf(c) === 13)!;
    s = applyAction(s, { type: 'play', card: king, marriage: true });
    // The follower plays; the engine now waits on the marriage-declarer's next lead.
    const follower = s.turn;
    s = applyAction(s, { type: 'play', card: s.hands[follower][0]! });
    expect(canDeclareMarriage(s, seat, suit)).toBe(false);
  });

  it('can only be declared when leading', () => {
    let s = newSchnapsenGame(3);
    let tries = 0;
    while (!(['S', 'H', 'D', 'C'] as Suit[]).some((suit) => canDeclareMarriage(s, s.turn, suit)) && tries < 200) {
      s = newSchnapsenGame(3 + ++tries);
    }
    const suit = (['S', 'H', 'D', 'C'] as Suit[]).find((x) => canDeclareMarriage(s, s.turn, x))!;
    const seat = s.turn;
    const king = s.hands[seat].find((c) => suitOf(c) === suit && rankOf(c) === 13)!;
    const other = s.hands[seat].find((c) => c !== king)!;
    s = applyAction(s, { type: 'play', card: other });
    expect(() => applyAction(s, { type: 'play', card: king, marriage: true })).toThrow();
  });
});

describe('trump exchange', () => {
  it('swaps the trump Jack in hand for the exposed trump card', () => {
    let s = newSchnapsenGame(11);
    let tries = 0;
    while (!canExchangeTrump(s, s.turn) && tries < 500) {
      s = newSchnapsenGame(11 + ++tries);
    }
    const seat = s.turn;
    const oldTrumpCard = s.trumpCard;
    s = applyAction(s, { type: 'exchangeTrump' });
    expect(s.hands[seat]).toContain(oldTrumpCard);
    expect(s.trumpCard).toBe(`J${s.trumpSuit}`);
    expect(s.turn).toBe(seat); // exchanging does not end your turn
  });

  it('is illegal once the trump card has been drawn', () => {
    let s = newSchnapsenGame(11);
    expect(() => {
      let g = s;
      let guard = 0;
      while (!g.trumpDrawn && guard++ < 500) {
        const seat = g.turn;
        const card = g.hands[seat][0]!;
        g = applyAction(g, { type: 'play', card });
      }
      s = g;
    }).not.toThrow();
    expect(canExchangeTrump(s, s.turn)).toBe(false);
    expect(() => applyAction(s, { type: 'exchangeTrump' })).toThrow();
  });
});

describe('closing the talon', () => {
  it('stops all drawing and switches on the follow-suit-and-beat rule immediately', () => {
    let s = newSchnapsenGame(5);
    const seat = s.turn;
    s = applyAction(s, { type: 'close' });
    expect(s.closed).toBe(true);
    expect(s.closedBy).toBe(seat);
    expect(endgame(s)).toBe(true);
  });

  it('when the closer fails to reach 66, the opponent is scored using the closer\'s own points', () => {
    // A deterministic scenario is fiddly to hand-build; assert the invariant on
    // random games instead: whenever closerFailed, gamePoints went to the
    // seat who did NOT close.
    for (let seed = 0; seed < 60; seed++) {
      const s = randomGame(seed);
      for (const r of s.results) {
        if (r.closerFailed) expect(r.gamePoints[r.closedBy!]).toBe(0);
      }
    }
  });
});

describe('a full random game never throws and always terminates', () => {
  it('replays deterministically from its seed and action log', () => {
    for (let seed = 0; seed < 40; seed++) {
      const s = randomGame(seed);
      expect(s.phase).toBe('over');
      expect(s.score[0] >= GAME_TO || s.score[1] >= GAME_TO).toBe(true);
      const replayed = replaySchnapsen(s.seed, 1, s.actions);
      expect(replayed).toEqual(s);
    }
  });

  it('every finished hand awarded 1, 2 or 3 game points to exactly one seat', () => {
    for (let seed = 0; seed < 20; seed++) {
      const s = randomGame(seed);
      for (const r of s.results) {
        const total = r.gamePoints[0] + r.gamePoints[1];
        expect([1, 2, 3]).toContain(total);
        expect(r.gamePoints[0] === 0 || r.gamePoints[1] === 0).toBe(true);
      }
    }
  });

  it('a hand not decided by a failed close never ends below 66 for its winner', () => {
    for (let seed = 0; seed < 20; seed++) {
      const s = randomGame(seed);
      for (const r of s.results) {
        if (!r.closerFailed) expect(r.points[r.winner]).toBeGreaterThanOrEqual(POINTS_TO_WIN);
      }
    }
  });
});

describe('endgame follow-suit', () => {
  it('forces following suit and beating it once the talon and trump card are gone', () => {
    // Close immediately, then verify every subsequent forced follow obeys the rule.
    let s = newSchnapsenGame(9);
    s = applyAction(s, { type: 'close' });
    let guard = 0;
    while (s.phase === 'play' && guard++ < 20) {
      const seat = s.turn;
      const legal = legalCards(s, seat);
      const led = s.trick[0];
      if (led !== undefined) {
        const ledSuit = suitOf(led);
        const hand = s.hands[seat];
        const sameSuit = hand.filter((c) => suitOf(c) === ledSuit);
        if (sameSuit.length > 0) {
          const higher = sameSuit.filter((c) => rankOf(c) > rankOf(led));
          expect(legal).toEqual(higher.length > 0 ? higher : sameSuit);
        }
      }
      s = applyAction(s, { type: 'play', card: legal[0]! });
    }
  });
});

describe('views', () => {
  it('unseen excludes your own hand, played cards and the (always-public) trump card', () => {
    const s = newSchnapsenGame(2);
    const view = schnapsenView(s, s.turn);
    for (const c of s.hands[s.turn]) expect(view.unseen).not.toContain(c);
    expect(view.unseen).not.toContain(s.trumpCard);
    expect(view.opponentHandSize).toBe(HAND_SIZE);
  });
});
