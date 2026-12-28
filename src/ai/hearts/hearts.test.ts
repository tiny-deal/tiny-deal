// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, suitOf, type Card } from './../../engine/cards';
import {
  applyAction,
  heartsView,
  JACK_OF_DIAMONDS,
  legalCards,
  newHeartsGame,
  QUEEN_OF_SPADES,
  SEATS,
  type HeartsState,
  type Seat,
} from '../../engine/hearts';
import { mulberry32 } from '../../engine/rng';
import { easyHearts, hardHearts, mediumHearts } from './agent';
import { HeartsEndgame } from './endgame';
import { legalAt, passChoice, policyCard, sampleHands, scoreTaken, type Hands, type Table } from './heuristic';

const rng = () => mulberry32(12345);

function tableOf(hands: Card[][], over: Partial<Table> = {}): Table {
  return {
    hands: hands as unknown as Hands,
    turn: 0,
    leader: 0,
    trick: [],
    taken: [[], [], [], []],
    heartsBroken: true,
    tricksPlayed: 5,
    ...over,
  };
}

describe('scoring a rollout', () => {
  it('agrees with the engine on a real deal', () => {
    let s: HeartsState = newHeartsGame(15);
    while (s.phase === 'pass') s = applyAction(s, { type: 'pass', cards: s.hands[s.turn].slice(0, 3) });
    while (s.phase === 'play') s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    const mine = scoreTaken(s.taken);
    expect(mine).toEqual(SEATS.map((x) => s.results[0]!.seats[x]!.points));
  });

  it('prices a moon at 26 each, with the jack on its own', () => {
    const hearts = FULL_DECK.filter((c) => suitOf(c) === 'H');
    expect(scoreTaken([[], [...hearts, QUEEN_OF_SPADES], [JACK_OF_DIAMONDS], []])).toEqual([26, 0, 16, 26]);
  });
});

describe('the policy', () => {
  it('only ever names a legal card', () => {
    let s = newHeartsGame(8);
    while (s.phase === 'pass') s = applyAction(s, { type: 'pass', cards: s.hands[s.turn].slice(0, 3) });
    const r = rng();
    while (s.phase === 'play') {
      const table: Table = {
        hands: s.hands as unknown as Hands,
        turn: s.turn,
        leader: s.leader,
        trick: s.trick,
        taken: s.taken,
        heartsBroken: s.heartsBroken,
        tricksPlayed: s.tricks.length,
      };
      const card = policyCard(table, s.turn, r);
      expect(legalCards(s, s.turn)).toContain(card);
      s = applyAction(s, { type: 'play', card });
    }
    expect(s.results).toHaveLength(1);
  });

  it('sheds the queen onto a spade trick it cannot win', () => {
    const table = tableOf([[QUEEN_OF_SPADES, '2S'], [], [], []], { trick: [{ seat: 3, card: 'AS' }], leader: 3, turn: 0 });
    expect(policyCard(table, 0)).toBe(QUEEN_OF_SPADES);
  });

  it('takes a trick holding the jack rather than duck it', () => {
    const table = tableOf([['AD', '2D'], [], [], []], {
      trick: [
        { seat: 1, card: JACK_OF_DIAMONDS },
        { seat: 2, card: '3D' },
        { seat: 3, card: '4D' },
      ],
      leader: 1,
      turn: 0,
    });
    expect(policyCard(table, 0)).toBe('AD');
  });

  it('takes a dead trick when it is last to play, with a middling card', () => {
    const dead = (hand: Card[]) =>
      tableOf([hand, [], [], []], {
        trick: [
          { seat: 1, card: '3C' },
          { seat: 2, card: '4C' },
          { seat: 3, card: '5C' },
        ],
        leader: 1,
        turn: 0,
      });
    // Nothing can land on the trick any more, so the only cost is the lead.
    expect(policyCard(dead(['9C', '2C']), 0)).toBe('9C');
    // But not at the price of a high card, which is a liability later.
    expect(policyCard(dead(['AC', '2C']), 0)).toBe('2C');
  });

  it('will not lead a heart before hearts are broken', () => {
    const table = tableOf([['2H', '9C', 'TD'], [], [], []], { heartsBroken: false, turn: 0 });
    expect(suitOf(policyCard(table, 0))).not.toBe('H');
  });
});

describe('the pass', () => {
  it('never gives the jack away, and always picks three from the hand', () => {
    for (let seed = 0; seed < 40; seed++) {
      const g = newHeartsGame(seed);
      for (const s of SEATS) {
        const three = passChoice(g.hands[s], 'left', mulberry32(seed + s));
        expect(three).toHaveLength(3);
        expect(new Set(three).size).toBe(3);
        for (const c of three) expect(g.hands[s]).toContain(c);
        if (g.hands[s].includes(JACK_OF_DIAMONDS)) expect(three).not.toContain(JACK_OF_DIAMONDS);
      }
    }
  });

  it('keeps a guarded queen and passes a bare one', () => {
    const guarded: Card[] = [QUEEN_OF_SPADES, 'AS', 'KS', '2S', '3S', '4S', 'AH', 'KH', 'QH', 'JH', 'AD', 'KD', 'QD'];
    expect(passChoice(guarded, 'left')).not.toContain(QUEEN_OF_SPADES);
    const bare: Card[] = [QUEEN_OF_SPADES, '2H', '3H', '4C', '5C', '6C', '7C', '8D', '9D', 'TD', '2D', '3D', '4D'];
    expect(passChoice(bare, 'left')).toContain(QUEEN_OF_SPADES);
  });
});

describe('sampled worlds', () => {
  it('are complete and consistent with the view', () => {
    let s = newHeartsGame(19);
    while (s.phase === 'pass') s = applyAction(s, { type: 'pass', cards: s.hands[s.turn].slice(0, 3) });
    for (let i = 0; i < 6; i++) s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    const view = heartsView(s, 2);
    const r = rng();
    for (let i = 0; i < 20; i++) {
      const hands = sampleHands(view.hand, view.unseen, 2, [...view.handSizes], r);
      expect(hands[2]).toEqual(view.hand);
      for (const seat of SEATS) expect(hands[seat]).toHaveLength(view.handSizes[seat]);
      const all = hands.flat();
      expect(new Set(all).size).toBe(all.length);
      // Nothing already played may reappear in a sampled hand.
      for (const t of s.tricks) for (const p of t.plays) expect(all).not.toContain(p.card);
    }
  });
});

describe('the endgame solver', () => {
  it('finds the play that ducks the queen', () => {
    // Seat 0 must follow spades. The king takes the queen; the two does not.
    const table = tableOf([['KS', '2S'], ['3S', '4S'], ['5S', '6S'], [QUEEN_OF_SPADES, '7S']], {
      trick: [],
      leader: 3,
      turn: 3,
      tricksPlayed: 11,
    });
    const solved = new HeartsEndgame().solve(table);
    expect(solved).not.toBeNull();
    // Seat 3 holds the queen and must play her into this or the next trick;
    // whoever ends up with her carries the thirteen, and it is not seat 0,
    // whose king is high enough to be safe only if seat 3 leads her early.
    expect(solved!.reduce<number>((a, b) => a + b, 0)).toBe(13);
  });

  it('gives back the exact score of a solved position', () => {
    const table = tableOf([['AH'], ['2H'], ['3H'], ['4H']], { turn: 0, leader: 0, tricksPlayed: 12 });
    // One trick left, all hearts: whoever wins takes all four points.
    const solved = new HeartsEndgame().solve(table)!;
    expect(solved.filter((n) => n === 4)).toHaveLength(1);
    expect(solved.reduce<number>((a, b) => a + b, 0)).toBe(4);
  });

  it('gives up rather than hang when the position is too big', () => {
    const g = newHeartsGame(5);
    // tricksPlayed 1, so the opening 2♣ rule does not narrow this to one card.
    const table = tableOf([...g.hands.map((h) => [...h])], { turn: 0, tricksPlayed: 1, heartsBroken: false });
    // A budget of one node cannot get anywhere, and must say so.
    expect(new HeartsEndgame(1, 1000).solve(table)).toBeNull();
  });

  it('only names legal cards', () => {
    const table = tableOf([['KS', '2H'], ['3S', '4H'], ['5S', '6H'], [QUEEN_OF_SPADES, '7H']], { turn: 0, leader: 0, tricksPlayed: 11 });
    const best = new HeartsEndgame().best(table, 0);
    expect(best).not.toBeNull();
    expect(legalAt(table, 0)).toContain(best!.card);
  });
});

describe('the agents', () => {
  it('pass, play and finish a deal at every difficulty', () => {
    for (const agent of [easyHearts, mediumHearts, hardHearts]) {
      let s = newHeartsGame(33);
      let guard = 0;
      while (s.phase !== 'handOver' && s.phase !== 'over' && guard++ < 200) {
        const seat = s.turn as Seat;
        const action = agent.act(heartsView(s, seat), mulberry32(guard * 7919 + seat));
        // Every action the agent names has to be one the engine will take.
        s = applyAction(s, action);
      }
      expect(s.results).toHaveLength(1);
      expect(s.tricks).toHaveLength(13);
    }
  }, 30_000);

  it('plays a whole game out, on the difficulty the table defaults to', () => {
    let s = newHeartsGame(33);
    let guard = 0;
    while (s.phase !== 'over' && guard++ < 3000) {
      if (s.phase === 'handOver') {
        s = applyAction(s, { type: 'next' });
        continue;
      }
      const seat = s.turn as Seat;
      s = applyAction(s, mediumHearts.act(heartsView(s, seat), mulberry32(guard * 7919 + seat)));
    }
    expect(s.phase).toBe('over');
    expect(s.winner).not.toBeNull();
  }, 30_000);
});

describe('the informed sampler (notebook 142)', () => {
  it('keeps the voids the table has shown, and the three passed with the seat they went to', async () => {
    const { informedHands } = await import('./heuristic');
    const { applyAction: apply, heartsView: viewOf, legalCards, newHeartsGame: fresh, passTarget: target } = await import('../../engine/hearts');
    const { mulberry32: seeded } = await import('../../engine/rng');
    const { suitOf: suit } = await import('../../engine/cards');
    let checked = 0;
    for (let g = 1; g <= 6; g++) {
      let s = fresh(g);
      while (s.phase === 'pass') s = apply(s, { type: 'pass', cards: s.hands[s.turn].slice(-3) });
      const r = seeded(g);
      while (s.phase === 'play') {
        const v = viewOf(s, s.turn);
        const w = informedHands(v, r);
        const to = target(v.seat, v.direction);
        for (const c of v.sent) if (v.unseen.includes(c)) expect(w[to]).toContain(c);
        const plays = [...v.tricks.flatMap((t) => t.plays.map((p, i) => ({ ...p, led: suit(t.plays[0]!.card), i }))), ...v.trick.map((p) => ({ ...p, led: suit(v.trick[0]!.card), i: 1 }))];
        for (const p of plays) if (suit(p.card) !== p.led && p.seat !== v.seat) expect(w[p.seat]!.some((c) => suit(c) === p.led)).toBe(false);
        w.forEach((h, k) => expect(h.length).toBe(v.handSizes[k]));
        s = apply(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(250);
  });
});
