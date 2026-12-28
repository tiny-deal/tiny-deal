// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, suitOf, type Card } from './cards';
import {
  applyAction,
  cardPoints,
  directionFor,
  heartsView,
  JACK_OF_DIAMONDS,
  JACK_VALUE,
  legalCards,
  legalCardsFromView,
  legalFrom,
  GAME_TO,
  newHeartsGame,
  next,
  OPENING_CARD,
  passTarget,
  pointsIn,
  QUEEN_OF_SPADES,
  replayHearts,
  SEATS,
  STANDARD_RULES,
  trickWinner,
  type HeartsState,
  type Seat,
} from './hearts';

/** Everyone passes their first three; then play the first legal card, always. */
function passAll(state: HeartsState): HeartsState {
  let s = state;
  while (s.phase === 'pass') s = applyAction(s, { type: 'pass', cards: s.hands[s.turn].slice(0, 3) });
  return s;
}

function playOutDeal(state: HeartsState): HeartsState {
  let s = passAll(state);
  while (s.phase === 'play') s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
  return s;
}

describe('the deal', () => {
  it('deals the whole pack, thirteen each, with no duplicates', () => {
    const g = newHeartsGame(7);
    const all = g.hands.flat();
    expect(all).toHaveLength(52);
    expect(new Set(all).size).toBe(52);
    for (const s of SEATS) expect(g.hands[s]).toHaveLength(13);
  });

  it('is deterministic from its seed', () => {
    expect(newHeartsGame(99).hands).toEqual(newHeartsGame(99).hands);
    expect(newHeartsGame(99).hands).not.toEqual(newHeartsGame(100).hands);
  });

  it('rotates the pass left, right, across, hold', () => {
    expect([0, 1, 2, 3, 4].map(directionFor)).toEqual(['left', 'right', 'across', 'hold', 'left']);
  });

  it('sends a pass to the right seat', () => {
    expect(passTarget(0, 'left')).toBe(1);
    expect(passTarget(0, 'right')).toBe(3);
    expect(passTarget(0, 'across')).toBe(2);
    expect(passTarget(2, 'hold')).toBe(2);
  });

  it('waits on the dealer’s left first for the pass, not always seat 0', () => {
    for (const dealer of [0, 1, 2, 3] as const) {
      const g = newHeartsGame(5, dealer);
      if (g.phase !== 'pass') continue; // this seed's first hand happens to hold
      expect(g.turn).toBe(next(dealer));
    }
  });

  it('skips the pass phase entirely on a hold hand', () => {
    let s = newHeartsGame(3);
    // Hands 0..2 pass; hand 3 holds.
    for (let i = 0; i < 3; i++) {
      s = playOutDeal(s);
      expect(s.phase === 'handOver' || s.phase === 'over').toBe(true);
      if (s.phase === 'over') return;
      s = applyAction(s, { type: 'next' });
    }
    expect(s.direction).toBe('hold');
    expect(s.phase).toBe('play');
  });
});

describe('the pass', () => {
  it('moves exactly three cards each way and keeps hands at thirteen', () => {
    const g = newHeartsGame(11);
    const chosen = SEATS.map((s) => g.hands[s].slice(0, 3));
    const after = passAll(g);
    for (const s of SEATS) {
      expect(after.hands[s]).toHaveLength(13);
      expect(after.received[s]).toHaveLength(3);
      // Left on hand 0: seat s received what seat s-1 chose.
      expect([...after.received[s]!].sort()).toEqual([...chosen[(s + 3) % 4]!].sort());
      for (const c of chosen[s]!) expect(after.hands[s]).not.toContain(c);
    }
    expect(after.hands.flat()).toHaveLength(52);
    expect(new Set(after.hands.flat()).size).toBe(52);
  });

  it('refuses a pass that is not three distinct cards from the hand', () => {
    const g = newHeartsGame(4);
    const mine = g.hands[0];
    expect(() => applyAction(g, { type: 'pass', cards: mine.slice(0, 2) })).toThrow();
    expect(() => applyAction(g, { type: 'pass', cards: [mine[0]!, mine[0]!, mine[1]!] })).toThrow();
    const notMine = FULL_DECK.find((c) => !mine.includes(c))!;
    expect(() => applyAction(g, { type: 'pass', cards: [mine[0]!, mine[1]!, notMine] })).toThrow();
  });

  it('gives the lead to whoever holds the 2♣ after the pass', () => {
    const after = passAll(newHeartsGame(21));
    expect(after.hands[after.turn]).toContain(OPENING_CARD);
    expect(after.leader).toBe(after.turn);
  });

  it('hides what other seats chose', () => {
    let g = newHeartsGame(6);
    g = applyAction(g, { type: 'pass', cards: g.hands[0].slice(0, 3) });
    const view = heartsView(g, 1);
    expect(view.myPass).toBeNull();
    expect(view.passed).toEqual([true, false, false, false]);
  });
});

describe('legal plays', () => {
  it('opens with the 2♣ and nothing else', () => {
    const s = passAll(newHeartsGame(15));
    expect(legalCards(s, s.turn)).toEqual([OPENING_CARD]);
  });

  it('makes you follow suit when you can', () => {
    const hand: Card[] = ['AS', '2S', 'KH', '3D'];
    expect(legalFrom(hand, { led: 'S', firstTrick: false, opening: false, heartsBroken: true })).toEqual(['AS', '2S']);
  });

  it('bars points from the first trick, but only as a discard', () => {
    const hand: Card[] = ['KH', QUEEN_OF_SPADES, '3D'];
    // Void in clubs on the first trick: only the diamond may go.
    expect(legalFrom(hand, { led: 'C', firstTrick: true, opening: false, heartsBroken: false })).toEqual(['3D']);
    // Holding the queen and hearts only: the ban lifts rather than deadlock.
    expect(legalFrom([QUEEN_OF_SPADES, 'KH'], { led: 'C', firstTrick: true, opening: false, heartsBroken: false })).toEqual([
      QUEEN_OF_SPADES,
      'KH',
    ]);
    // Following spades on the first trick, the queen is forced and legal.
    expect(legalFrom(hand, { led: 'S', firstTrick: true, opening: false, heartsBroken: false })).toEqual([QUEEN_OF_SPADES]);
  });

  it('bars leading a heart until hearts are broken', () => {
    const hand: Card[] = ['KH', '3D', '4C'];
    expect(legalFrom(hand, { led: null, firstTrick: false, opening: false, heartsBroken: false })).toEqual(['3D', '4C']);
    expect(legalFrom(hand, { led: null, firstTrick: false, opening: false, heartsBroken: true })).toEqual(hand);
    // A hand of nothing but hearts may lead one.
    expect(legalFrom(['KH', '2H'], { led: null, firstTrick: false, opening: false, heartsBroken: false })).toEqual(['KH', '2H']);
  });

  it('breaks hearts on the first heart played, and on nothing else', () => {
    let s = passAll(newHeartsGame(15));
    expect(s.heartsBroken).toBe(false);
    let played: Card[] = [];
    while (s.phase === 'play') {
      const card = legalCards(s, s.turn)[0]!;
      s = applyAction(s, { type: 'play', card });
      played = [...played, card];
      expect(s.heartsBroken).toBe(played.some((c) => suitOf(c) === 'H'));
    }
  });

  it('does not let the queen break hearts', () => {
    // Everything played so far is black, so hearts are still shut.
    const s = applyAction(
      {
        ...passAll(newHeartsGame(15)),
        hands: [[QUEEN_OF_SPADES, '2H'], ['3S'], ['4S'], ['5S']],
        tricks: [],
        trick: [{ seat: 1, card: 'KS' }],
        leader: 1,
        turn: 0,
        heartsBroken: false,
      },
      { type: 'play', card: QUEEN_OF_SPADES },
    );
    expect(s.heartsBroken).toBe(false);
  });

  it('refuses an illegal card', () => {
    const s = passAll(newHeartsGame(15));
    const wrong = s.hands[s.turn].find((c) => c !== OPENING_CARD)!;
    expect(() => applyAction(s, { type: 'play', card: wrong })).toThrow();
  });

  it('agrees with what the view can work out', () => {
    let s = passAll(newHeartsGame(31));
    for (let i = 0; i < 20 && s.phase === 'play'; i++) {
      expect(legalCardsFromView(heartsView(s, s.turn))).toEqual(legalCards(s, s.turn));
      s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    }
  });
});

describe('tricks', () => {
  it('is won by the highest card of the suit led — no trump', () => {
    const plays = [
      { seat: 0 as Seat, card: '5C' as Card },
      { seat: 1 as Seat, card: 'AH' as Card },
      { seat: 2 as Seat, card: 'KC' as Card },
      { seat: 3 as Seat, card: 'AD' as Card },
    ];
    expect(trickWinner(plays)).toBe(2);
  });

  it('gives the cards of a trick to its winner, and the lead with them', () => {
    let s = passAll(newHeartsGame(15));
    for (let i = 0; i < 4; i++) s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    const t = s.tricks[0]!;
    expect(s.taken[t.winner]).toHaveLength(4);
    expect(s.leader).toBe(t.winner);
    expect(s.turn).toBe(t.winner);
    expect(t.points).toBe(pointsIn(t.plays.map((p) => p.card)));
  });
});

describe('scoring', () => {
  it('values the cards: a heart 1, the queen 13, the jack −10', () => {
    expect(cardPoints('2H')).toBe(1);
    expect(cardPoints('AH')).toBe(1);
    expect(cardPoints(QUEEN_OF_SPADES)).toBe(13);
    expect(cardPoints(JACK_OF_DIAMONDS)).toBe(JACK_VALUE);
    expect(cardPoints('AS')).toBe(0);
    expect(pointsIn(FULL_DECK)).toBe(13 + 13 + JACK_VALUE);
  });

  it('adds up to 16 across a deal, since the jack pays 10 back', () => {
    const s = playOutDeal(newHeartsGame(15));
    const r = s.results[0]!;
    const total = SEATS.reduce<number>((n, x) => n + r.seats[x]!.points, 0);
    // No moon in this deal, so: 13 hearts + 13 queen − 10 jack.
    expect(r.shooter).toBeNull();
    expect(total).toBe(16);
    expect(s.score).toEqual(SEATS.map((x) => r.seats[x]!.points));
  });

  it('pays each opponent 26 when someone shoots the moon, jack apart', () => {
    // A fixture for the scorer alone: seat 1 has taken every heart and the
    // queen, seat 2 the jack, and one trick is left to trigger the scoring.
    const hearts = FULL_DECK.filter((c) => suitOf(c) === 'H');
    const base = playOutDeal(newHeartsGame(15));
    const rigged: HeartsState = {
      ...base,
      phase: 'play',
      score: [0, 0, 0, 0],
      results: [],
      tricks: base.tricks.slice(0, 12),
      taken: [[], [...hearts, QUEEN_OF_SPADES], [JACK_OF_DIAMONDS], []],
      hands: [['2S'], ['3S'], ['4S'], ['5S']],
      trick: [],
      leader: 0,
      turn: 0,
      heartsBroken: true,
    };
    let s = rigged;
    for (let i = 0; i < 4; i++) s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    const r = s.results[0]!;
    expect(r.shooter).toBe(1);
    expect(r.seats[1]!.points).toBe(0);
    expect(r.seats[0]!.points).toBe(26);
    expect(r.seats[3]!.points).toBe(26);
    // The jack is scored on its own, so its holder is ten better off.
    expect(r.seats[2]!.points).toBe(26 + JACK_VALUE);
  });
});

describe('the game', () => {
  it('runs to 50: it ends on the hand that takes anyone to 50, the lowest score winning', () => {
    expect(GAME_TO).toBe(50);
    for (const seed of [15, 2024, 7]) {
      let s = newHeartsGame(seed);
      const directions: string[] = [];
      while (s.phase !== 'over') {
        directions.push(s.direction);
        s = playOutDeal(s);
        // Every hand before the last left everyone under 50.
        if (s.phase === 'handOver') {
          expect(Math.max(...s.score)).toBeLessThan(GAME_TO);
          s = applyAction(s, { type: 'next' });
        }
      }
      expect(Math.max(...s.score)).toBeGreaterThanOrEqual(GAME_TO);
      // The passes keep turning: left, right, across, hold, left again.
      expect(directions.slice(0, 5)).toEqual(['left', 'right', 'across', 'hold', 'left'].slice(0, directions.length));
      expect(s.winner).not.toBeNull();
      expect(s.score[s.winner!]).toBe(Math.min(...s.score));
    }
  });

  it('replays exactly from its seed and actions', () => {
    let s = newHeartsGame(77);
    s = playOutDeal(s);
    s = applyAction(s, { type: 'next' });
    s = playOutDeal(s);
    const again = replayHearts(77, 3, s.actions);
    expect(again.score).toEqual(s.score);
    expect(again.hands).toEqual(s.hands);
    expect(again.results).toEqual(s.results);
  });
});

describe('the view', () => {
  it('shows a seat its own hand and no other', () => {
    const s = passAll(newHeartsGame(15));
    const v = heartsView(s, 2);
    expect(v.hand).toEqual(s.hands[2]);
    expect(v.handSizes).toEqual([13, 13, 13, 13]);
    // 52 minus your own 13 and nothing played yet.
    expect(v.unseen).toHaveLength(39);
  });

  it('counts a card as seen once it has been played or taken', () => {
    let s = passAll(newHeartsGame(15));
    for (let i = 0; i < 4; i++) s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    const v = heartsView(s, 2);
    // Your twelve remaining cards and the four just played: thirty-six left.
    expect(v.hand).toHaveLength(12);
    expect(v.unseen).toHaveLength(36);
    for (const t of s.tricks) for (const p of t.plays) expect(v.unseen).not.toContain(p.card);
  });
});

describe('the standard rules (no jack, to 100): the variant the outside players know', () => {
  it('the jack is just a card, and a game runs to 100', () => {
    expect(cardPoints(JACK_OF_DIAMONDS, STANDARD_RULES)).toBe(0);
    expect(pointsIn(FULL_DECK, STANDARD_RULES)).toBe(26);
    let s = newHeartsGame(9, 3, STANDARD_RULES);
    while (s.phase !== 'over') {
      s = playOutDeal(s);
      for (const r of s.results.at(-1)!.seats) expect(r.fromJack).toBe(0);
      if (s.phase === 'handOver') {
        expect(Math.max(...s.score)).toBeLessThan(100);
        s = applyAction(s, { type: 'next' });
        expect(s.rules).toBe(STANDARD_RULES);
      }
    }
    expect(Math.max(...s.score)).toBeGreaterThanOrEqual(100);
    expect(replayHearts(9, 3, s.actions, STANDARD_RULES).score).toEqual(s.score);
  });
});

describe('what a seat passed', () => {
  it('is kept once the pass resolves, for the passer only, and cleared on the next deal', () => {
    let s = newHeartsGame(4);
    const chosen = SEATS.map((x) => s.hands[x].slice(0, 3));
    s = passAll(s);
    for (const x of SEATS) {
      expect([...heartsView(s, x).sent].sort()).toEqual([...chosen[x]!].sort());
      expect(s.sent[x]).toEqual(heartsView(s, x).sent);
    }
    s = playOutDeal(s);
    s = applyAction(s, { type: 'next' });
    expect(s.sent.every((x) => x.length === 0)).toBe(true);
  });
});
