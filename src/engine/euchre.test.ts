// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import type { Card } from './cards';
import {
  applyAction,
  callableSuits,
  canPass,
  effectiveSuit,
  euchreView,
  EUCHRE_DECK,
  legalCards,
  newEuchreGame,
  power,
  provenSweep,
  replayEuchre,
  trickWinner,
  type Action,
  type EuchreState,
  type Seat,
} from './euchre';
import { mulberry32 } from './rng';

/** Random legal play-through of a whole game. */
function randomGame(seed: number): EuchreState {
  const rng = mulberry32(seed * 31 + 7);
  let s = newEuchreGame(seed);
  let guard = 0;
  while (s.phase !== 'over' && guard++ < 5000) {
    s = applyAction(s, randomAction(s, rng));
  }
  return s;
}

function randomAction(s: EuchreState, rng: () => number): Action {
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rng() * arr.length)]!;
  switch (s.phase) {
    case 'bid1':
      return rng() < 0.7 ? { type: 'pass' } : { type: 'orderUp', alone: rng() < 0.2 };
    case 'discard':
      return { type: 'discard', card: pick([...s.hands[s.turn]]) };
    case 'bid2':
      if (canPass(s, s.turn) && rng() < 0.6) return { type: 'pass' };
      return { type: 'call', suit: pick(callableSuits(s)), alone: rng() < 0.2 };
    case 'play':
      return { type: 'play', card: pick(legalCards(s, s.turn)) };
    case 'handOver':
      return { type: 'next' };
    default:
      throw new Error('game over');
  }
}

describe('euchre cards', () => {
  it('has a 24-card deck', () => {
    expect(EUCHRE_DECK).toHaveLength(24);
  });
  it('treats the left bower as trump', () => {
    expect(effectiveSuit('JC', 'S')).toBe('S');
    expect(effectiveSuit('JS', 'S')).toBe('S');
    expect(effectiveSuit('JD', 'S')).toBe('D');
  });
  it('ranks right > left > ace of trump > off-suit', () => {
    expect(power('JS', 'H', 'S')).toBeGreaterThan(power('JC', 'H', 'S'));
    expect(power('JC', 'H', 'S')).toBeGreaterThan(power('AS', 'H', 'S'));
    expect(power('AS', 'H', 'S')).toBeGreaterThan(power('AH', 'H', 'S'));
    expect(power('AD', 'H', 'S')).toBe(0);
  });
  it('finds the trick winner', () => {
    const plays = [
      { seat: 0 as Seat, card: 'AH' as Card },
      { seat: 1 as Seat, card: '9S' as Card },
      { seat: 2 as Seat, card: 'KH' as Card },
      { seat: 3 as Seat, card: 'JC' as Card },
    ];
    expect(trickWinner(plays, 'S')).toBe(3); // left bower beats the 9 of trump
    expect(trickWinner(plays, 'D')).toBe(0); // no trumps played: ace of hearts led wins
  });
});

describe('euchre deal and bidding', () => {
  it('deals 5 each with a 4-card kitty and the upcard on top', () => {
    const s = newEuchreGame(1);
    for (const h of s.hands) expect(h).toHaveLength(5);
    expect(s.kitty).toHaveLength(4);
    expect(s.upcard).toBe(s.kitty[0]);
    expect(s.turn).toBe(0); // dealer 3, left of dealer leads the bidding
    expect(s.phase).toBe('bid1');
  });

  it('four passes turn the upcard down and start round two; the dealer cannot pass', () => {
    let s = newEuchreGame(2);
    for (let i = 0; i < 4; i++) s = applyAction(s, { type: 'pass' });
    expect(s.phase).toBe('bid2');
    expect(s.upcardTurnedDown).toBe(true);
    expect(callableSuits(s)).not.toContain(s.upcard[1]);
    for (let i = 0; i < 3; i++) s = applyAction(s, { type: 'pass' });
    expect(s.turn).toBe(s.dealer);
    expect(canPass(s, s.dealer)).toBe(false);
    expect(() => applyAction(s, { type: 'pass' })).toThrow();
    const suit = callableSuits(s)[0]!;
    s = applyAction(s, { type: 'call', suit, alone: false });
    expect(s.phase).toBe('play');
    expect(s.trump).toBe(suit);
    expect(s.maker).toBe(s.dealer);
  });

  it('ordering up makes the dealer pick up and discard', () => {
    let s = newEuchreGame(3);
    s = applyAction(s, { type: 'orderUp', alone: false });
    expect(s.phase).toBe('discard');
    expect(s.turn).toBe(s.dealer);
    expect(s.hands[s.dealer]).toHaveLength(6);
    expect(s.hands[s.dealer]).toContain(s.upcard);
    const discard = s.hands[s.dealer].find((c) => c !== s.upcard)!;
    s = applyAction(s, { type: 'discard', card: discard });
    expect(s.phase).toBe('play');
    expect(s.hands[s.dealer]).toHaveLength(5);
    expect(s.kitty).toContain(discard);
    expect(s.leader).toBe(0);
    expect(s.trump).toBe(s.upcard[1]);
  });

  it('going alone sits the partner out and plays three-handed', () => {
    let s = newEuchreGame(4);
    s = applyAction(s, { type: 'orderUp', alone: true }); // seat 0 alone; partner 2 sits out
    expect(s.sittingOut).toBe(2);
    s = applyAction(s, { type: 'discard', card: s.hands[3][0]! });
    expect(s.leader).toBe(0);
    s = applyAction(s, { type: 'play', card: legalCards(s, 0)[0]! });
    expect(s.turn).toBe(1);
    s = applyAction(s, { type: 'play', card: legalCards(s, 1)[0]! });
    expect(s.turn).toBe(3); // skips seat 2
    s = applyAction(s, { type: 'play', card: legalCards(s, 3)[0]! });
    expect(s.tricks).toHaveLength(1);
  });
});

describe('euchre play and scoring', () => {
  it('must follow the effective suit', () => {
    let s = newEuchreGame(5);
    s = applyAction(s, { type: 'orderUp', alone: false });
    s = applyAction(s, { type: 'discard', card: s.hands[3].find((c) => c !== s.upcard)! });
    const lead = legalCards(s, 0)[0]!;
    s = applyAction(s, { type: 'play', card: lead });
    const led = effectiveSuit(lead, s.trump!);
    const legal = legalCards(s, 1);
    const canFollow = s.hands[1].some((c) => effectiveSuit(c, s.trump!) === led);
    if (canFollow) expect(legal.every((c) => effectiveSuit(c, s.trump!) === led)).toBe(true);
    else expect(legal).toEqual([...s.hands[1]]);
  });

  it('plays whole games to 10 with consistent scoring', () => {
    for (let seed = 0; seed < 30; seed++) {
      const s = randomGame(seed);
      expect(s.phase).toBe('over');
      expect(s.winner).not.toBeNull();
      expect(Math.max(...s.score)).toBeGreaterThanOrEqual(10);
      let t0 = 0;
      let t1 = 0;
      for (const r of s.results) {
        expect(r.tricks[0] + r.tricks[1]).toBe(5);
        const makerTeam = r.maker % 2;
        const made = r.tricks[makerTeam]!;
        if (made >= 3) {
          expect(r.euchred).toBe(false);
          expect(r.points[makerTeam]).toBe(made === 5 ? (r.alone ? 4 : 2) : 1);
          expect(r.points[1 - makerTeam]).toBe(0);
        } else {
          expect(r.euchred).toBe(true);
          expect(r.points[1 - makerTeam]).toBe(2);
        }
        t0 += r.points[0];
        t1 += r.points[1];
      }
      expect([t0, t1]).toEqual([...s.score]);
      expect(replayEuchre(s.seed, 3, s.actions)).toEqual(s);
    }
  });

  it('views hide other hands and the discard, and track voids', () => {
    const s = randomGame(11);
    // Walk back to a mid-play state by replaying a prefix.
    let mid = newEuchreGame(11);
    for (const a of s.actions) {
      mid = applyAction(mid, a);
      if (mid.phase === 'play' && mid.tricks.length === 2) break;
    }
    if (mid.phase !== 'play') return;
    const v = euchreView(mid, 0);
    expect(v.hand).toEqual(mid.hands[0]);
    for (const seat of [1, 2, 3] as const) {
      for (const c of mid.hands[seat]) {
        // Everything in another hand is unseen, except the picked-up upcard.
        if (c === mid.upcard && v.dealerHoldsUpcard) continue;
        expect(v.unseen).toContain(c);
      }
    }
    for (const c of mid.hands[0]) expect(v.unseen).not.toContain(c);
    expect(v.handSizes).toEqual(mid.hands.map((h) => h.length));
  });
});

describe('the lay-down loner', () => {
  const c = (...cards: string[]) => cards as Card[];
  const unseenFrom = (hand: readonly Card[], out: readonly Card[] = []) => EUCHRE_DECK.filter((x) => !hand.includes(x) && !out.includes(x));

  it('the five best trumps sweep from any seat', () => {
    const hand = c('JS', 'JC', 'AS', 'KS', 'QS');
    for (const position of [0, 1, 2] as const) expect(provenSweep(hand, unseenFrom(hand), 'S', position)).toBe(true);
  });

  it('three boss trumps draw the three still out, and an off ace is then the best of its suit', () => {
    const hand = c('JH', 'JD', 'AH', 'TH', 'AS');
    expect(provenSweep(hand, unseenFrom(hand), 'H', 0)).toBe(true);
  });

  it('a king is not a lay-down while the ace may be out, but is once the caller knows where the ace is', () => {
    const hand = c('JH', 'JD', 'AH', 'KH', 'KS');
    expect(provenSweep(hand, unseenFrom(hand), 'H', 0)).toBe(false);
    expect(provenSweep(hand, unseenFrom(hand, c('AS')), 'H', 0)).toBe(true);
  });

  it('a hand that sweeps on lead can lose a trick it does not lead', () => {
    // On lead it draws trumps, then cashes its ace. Second to a club lead it
    // must follow with the ace, and the last opponent may trump it.
    const hand = c('JH', 'JD', 'AH', 'QH', 'AC');
    expect(provenSweep(hand, unseenFrom(hand), 'H', 0)).toBe(true);
    expect(provenSweep(hand, unseenFrom(hand), 'H', 1)).toBe(false);
  });

  it('ends the hand at the call: four points, no card played, every hand as dealt', () => {
    // Seed 3195: the Dealer (3) turns K♥; their left (0) holds A♠ A♥ J♥ 10♥ J♦.
    let s = newEuchreGame(3195);
    expect(s.hands[0]).toEqual(c('AS', 'AH', 'JH', 'TH', 'JD'));
    s = applyAction(s, { type: 'orderUp', alone: true });
    s = applyAction(s, { type: 'discard', card: s.hands[3][0]! });
    const r = s.results[s.results.length - 1]!;
    expect(s.phase).toBe('handOver');
    expect(r).toMatchObject({ maker: 0, alone: true, laidDown: true, tricks: [5, 0], points: [4, 0] });
    expect(s.score).toEqual([4, 0]);
    expect(s.tricks).toEqual([]);
    expect(s.hands.map((h) => h.length)).toEqual([5, 5, 5, 5]);
  });

  it('is only ever a loner: the same hand with its partner plays out', () => {
    let s = newEuchreGame(3195);
    s = applyAction(s, { type: 'orderUp', alone: false });
    s = applyAction(s, { type: 'discard', card: s.hands[3][0]! });
    expect(s.phase).toBe('play');
  });
});
