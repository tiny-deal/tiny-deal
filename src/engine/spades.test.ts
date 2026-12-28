// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, rankOf, suitOf, type Card } from './cards';
import { entryToDeal, rulesInWords, type RuleSettings } from './houseRules';
import { applyAction, HAND_SIZE, legalCards, legalFrom, newSpadesGame, SEATS, SPADES_HOUSE, SPADES_RULES, spadesSpec, teamResult, winningPlay, type Action, type SpadesState } from './spades';

/** Each seat bids its number, from the Dealer's left. */
const bidAll = (s: SpadesState, bids: readonly number[] = [3, 3, 3, 3]): SpadesState => {
  while (s.phase === 'bid') s = applyAction(s, { type: 'bid', bid: bids[s.turn]! });
  return s;
};
/** Whoever is to move plays their first legal card, to the end of the hand. */
function playHand(s: SpadesState): SpadesState {
  while (s.phase === 'play') s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
  return s;
}

describe('Spades: the deal', () => {
  it('deals the whole pack, the same for the same seed', () => {
    const s = newSpadesGame(7);
    expect(s.hands.map((h) => h.length)).toEqual([13, 13, 13, 13]);
    expect(new Set(s.hands.flat()).size).toBe(FULL_DECK.length);
    expect(newSpadesGame(7)).toEqual(s);
    expect(newSpadesGame(8).hands).not.toEqual(s.hands);
  });

  it('passes to the left, and the score and the bags go with it', () => {
    const s = playHand(bidAll(newSpadesGame(7)));
    const then = applyAction(s, { type: 'next' });
    expect(then.dealer).toBe(0);
    expect(then.turn).toBe(1);
    expect(then.phase).toBe('bid');
    expect(then.score).toEqual(s.score);
    expect(then.bags).toEqual(s.bags);
    expect(then.broken).toBe(false);
  });
});

describe('Spades: the bidding', () => {
  it('goes once round from the Dealer’s left, who then leads', () => {
    let s = newSpadesGame(7);
    expect(s.dealer).toBe(3);
    for (const seat of SEATS) {
      expect([s.phase, s.turn]).toEqual(['bid', seat]);
      s = applyAction(s, { type: 'bid', bid: seat });
    }
    expect(s.bids).toEqual([0, 1, 2, 3]);
    expect([s.phase, s.turn, s.leader]).toEqual(['play', 0, 0]);
  });

  it('takes 0 to 13 and nothing else, and no card before it is done', () => {
    const s = newSpadesGame(7);
    for (const bid of [0, 13]) expect(() => applyAction(s, { type: 'bid', bid })).not.toThrow();
    for (const bid of [-1, 14, 2.5]) expect(() => applyAction(s, { type: 'bid', bid })).toThrow();
    expect(() => applyAction(s, { type: 'play', card: s.hands[0][0]! })).toThrow();
    expect(() => applyAction(bidAll(s), { type: 'bid', bid: 3 })).toThrow();
  });
});

describe('Spades: a trick', () => {
  it('must be followed, by anyone who can', () => {
    expect(legalFrom(['AS', 'KH', '9H'], 'H', false)).toEqual(['KH', '9H']);
    expect(legalFrom(['AS', 'KH'], 'D', false)).toEqual(['AS', 'KH']);
  });

  it('is not led with a spade until they are broken, or are all that is held', () => {
    expect(legalFrom(['AS', 'KH'], null, false)).toEqual(['KH']);
    expect(legalFrom(['AS', 'KH'], null, true)).toEqual(['AS', 'KH']);
    expect(legalFrom(['AS', '2S'], null, false)).toEqual(['AS', '2S']);
  });

  it('breaks spades with the first one played, and not before', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      let s = bidAll(newSpadesGame(seed));
      while (s.phase === 'play') {
        const played = [...s.tricks.flatMap((t) => t.plays), ...s.trick].some((p) => suitOf(p.card) === 'S');
        expect(s.broken).toBe(played);
        s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
      }
    }
  });

  it('goes to the highest spade, or the highest of the led suit; a throw-off never wins', () => {
    const plays = (...cards: Card[]) => cards.map((card, i) => ({ seat: SEATS[i]!, card }));
    expect(winningPlay(plays('TH', 'QH')).card).toBe('QH');
    expect(winningPlay(plays('TH', 'AD')).card).toBe('TH');
    expect(winningPlay(plays('AH', '2S', '9S', 'KH')).card).toBe('9S');
  });

  it('is led next by its winner', () => {
    let s = bidAll(newSpadesGame(3));
    while (s.tricks.length === 0) s = applyAction(s, { type: 'play', card: legalCards(s, s.turn)[0]! });
    const { plays, winner } = s.tricks[0]!;
    const led = suitOf(plays[0]!.card);
    const order = (c: Card) => (suitOf(c) === 'S' ? 100 : suitOf(c) === led ? 0 : -100) + rankOf(c);
    expect(winner).toBe([...plays].sort((a, b) => order(b.card) - order(a.card))[0]!.seat);
    expect(s.turn).toBe(winner);
  });
});

describe('Spades: the score', () => {
  const points = (...a: Parameters<typeof teamResult>) => teamResult(...a).points;

  it('is 10 a trick bid when the partners make their bids together, and 1 a trick over', () => {
    expect(points([4, 3], [4, 3], 0)).toBe(70);
    expect(points([4, 3], [2, 5], 0)).toBe(70);
    expect(teamResult([4, 3], [6, 3], 0)).toMatchObject({ bid: 7, tricks: 9, made: true, bags: 2, points: 72 });
  });

  it('is 10 lost a trick bid when they do not', () => {
    expect(teamResult([4, 3], [4, 2], 0)).toMatchObject({ made: false, bags: 0, points: -70 });
  });

  it('is 100 for a nil, and 100 lost for a broken one, whatever the partner did', () => {
    expect(points([0, 5], [0, 5], 0)).toBe(150);
    expect(points([0, 5], [0, 4], 0)).toBe(50);
    expect(points([5, 0], [5, 1], 0)).toBe(50 + 1 - 100);
    expect(points([0, 0], [0, 0], 0)).toBe(200);
    expect(points([0, 0], [2, 0], 0)).toBe(2);
  });

  it('a broken nil’s tricks are bags, and never help the partner', () => {
    expect(teamResult([0, 5], [2, 4], 0)).toMatchObject({ tricks: 4, made: false, bags: 2, nil: -100, points: -50 - 100 + 2 });
  });

  it('is 100 lost for every tenth bag, and the rest go on to the next ten', () => {
    expect(teamResult([2, 2], [3, 3], 8)).toMatchObject({ bags: 2, penalty: 100, points: 42 - 100 });
    expect(teamResult([2, 2], [3, 3], 7)).toMatchObject({ penalty: 0, points: 42 });
    let s = newSpadesGame(5);
    s = { ...s, bags: [9, 9] };
    s = playHand(bidAll(s, [1, 1, 1, 1]));
    const { teams } = s.results[0]!;
    expect(teams[0].bags + teams[1].bags).toBe(HAND_SIZE - 4);
    for (const t of [0, 1] as const) {
      expect(s.bags[t]).toBe((9 + teams[t].bags) % 10);
      expect(teams[t].penalty).toBe(9 + teams[t].bags >= 10 ? 100 : 0);
    }
  });

  it('is the side’s, on both its seats', () => {
    const s = playHand(bidAll(newSpadesGame(11)));
    const [a, b] = s.score;
    expect(spadesSpec.scores(s)).toEqual([a, b, a, b]);
    expect(s.results[0]!.tricks.reduce((x, y) => x + y)).toBe(HAND_SIZE);
  });
});

describe('Spades: how far a game goes', () => {
  const opened = (chosen: RuleSettings) => entryToDeal(SPADES_HOUSE, chosen) as unknown as Action;

  it('is 300 for a new game, unless the table chose another', () => {
    for (const to of [150, 300, 500]) {
      const s = spadesSpec.apply(spadesSpec.newGame(7, 3), opened({ to }));
      expect(s.rules.to).toBe(to);
      expect(spadesSpec.replay(spadesSpec.record(s))).toEqual(s);
    }
    expect(spadesSpec.apply(spadesSpec.newGame(7, 3), opened({})).rules.to).toBe(300);
  });

  it('stays what it was for a game dealt before 300 was the usual', () => {
    // To 500, its log said nothing; to 300 or 200, it named the target under version 1.
    expect(spadesSpec.replay({ seed: 7, dealer: 3, actions: [{ type: 'bid', bid: 3 }] }).rules.to).toBe(500);
    for (const to of [200, 300]) expect(spadesSpec.replay({ seed: 7, dealer: 3, actions: [{ type: 'rules', v: 1, set: { to } } as unknown as Action] }).rules.to).toBe(to);
  });

  it('plays on to 200 where a table once chose it, though no table is offered it now', () => {
    const entry = { type: 'rules', v: 2, set: { to: 200 } };
    const s = spadesSpec.replay({ seed: 7, dealer: 3, actions: [entry as unknown as Action] });
    expect(s.rules.to).toBe(200);
    expect(spadesSpec.record(s).actions).toEqual([entry]);
    expect(rulesInWords(SPADES_HOUSE, entry)).toEqual(['Game to: 200']);
    expect(SPADES_HOUSE.rules[0]!.choices.map((c) => c.value)).toEqual([150, 300, 500]);
  });
});

describe('Spades: the end', () => {
  /** One hand of three each, from these scores. */
  const from = (score: readonly [number, number], bids?: readonly number[]) => playHand(bidAll({ ...newSpadesGame(11), score }, bids));
  const gained = playHand(bidAll(newSpadesGame(11))).score;

  it('is at 500, to the higher side when both are there', () => {
    expect(SPADES_RULES.to).toBe(500);
    const s = from([500 - gained[0], 700 - gained[1]]);
    expect(s.score).toEqual([500, 700]);
    expect([s.phase, s.winners]).toEqual(['over', [1, 3]]);
    expect(from([499 - gained[0], 0]).phase).toBe('handOver');
  });

  it('is not while they are level', () => {
    const s = from([510 - gained[0], 510 - gained[1]]);
    expect([s.phase, s.winners]).toEqual(['handOver', []]);
  });

  it('is also at 500 below nothing, to the other side', () => {
    const s = from([-500 - gained[0], -20 - gained[1]]);
    expect([s.phase, s.winners]).toEqual(['over', [1, 3]]);
  });
});
