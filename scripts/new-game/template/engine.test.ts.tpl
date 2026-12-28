import { describe, expect, it } from 'vitest';
import { rankOf, suitOf, type Card } from './cards';
import { applyAction, HAND_SIZE, legalCards, legalFrom, new__Name__Game, PACK, SEATS, TRUMP, winningPlay, type __Name__State } from './__name__';

/** Whoever is to move plays their first legal card, to the end of the hand. */
function playHand(s: __Name__State): __Name__State {
  while (s.phase === 'play') s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
  return s;
}

describe('__Label__: the deal', () => {
  it('deals the whole pack, the same for the same seed', () => {
    const s = new__Name__Game(7);
    expect(s.hands.map((h) => h.length)).toEqual(SEATS.map(() => HAND_SIZE));
    expect(new Set(s.hands.flat()).size).toBe(PACK.length);
    expect(new__Name__Game(7)).toEqual(s);
    expect(new__Name__Game(8).hands).not.toEqual(s.hands);
  });

  it('is led from the Dealer’s left, and passes to the left', () => {
    const s = new__Name__Game(7);
    expect(s.leader).toBe(0);
    const then = applyAction(playHand(s), { type: 'next' });
    expect(then.dealer).toBe(0);
    expect(then.turn).toBe(1);
  });
});

describe('__Label__: a trick', () => {
  it('must be followed, by anyone who can', () => {
    expect(legalFrom(['AS', 'KH', '9H'], 'H')).toEqual(['KH', '9H']);
    expect(legalFrom(['AS', 'KH'], 'D')).toEqual(['AS', 'KH']);
    expect(legalFrom(['AS', 'KH'], null)).toEqual(['AS', 'KH']);
  });

  it('goes to the highest trump, or the highest of the led suit; a throw-off never wins', () => {
    const plays = (...cards: Card[]) => cards.map((card, i) => ({ seat: SEATS[i]!, card }));
    expect(winningPlay(plays('TH', 'QH')).card).toBe('QH');
    expect(winningPlay(plays('TH', 'AD')).card).toBe('TH');
    if (TRUMP) expect(winningPlay(plays('AH', `9${TRUMP}`)).card).toBe(`9${TRUMP}`);
  });

  it('is led next by its winner', () => {
    let s = new__Name__Game(3);
    while (s.tricks.length === 0) s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    const { plays, winner } = s.tricks[0]!;
    const led = suitOf(plays[0]!.card);
    const best = [...plays].sort((a, b) => Number(suitOf(b.card) === TRUMP) - Number(suitOf(a.card) === TRUMP) || Number(suitOf(b.card) === led) - Number(suitOf(a.card) === led) || rankOf(b.card) - rankOf(a.card))[0]!;
    expect(winner).toBe(best.seat);
    expect(s.turn).toBe(winner);
  });
});

describe('__Label__: the score', () => {
  it('is a point a trick', () => {
    const s = playHand(new__Name__Game(11));
    const { seats } = s.results[0]!;
    expect(seats.reduce((n, r) => n + r.tricks, 0)).toBe(HAND_SIZE);
    expect(s.score).toEqual(seats.map((r) => r.points));
  });
});
