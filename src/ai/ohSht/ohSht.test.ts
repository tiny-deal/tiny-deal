// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t's AI: the policy and the count play legally and sensibly, and every level on the engine makes only legal
 * bids and plays, the Dealer included, over whole games.
 */
import { describe, expect, it } from 'vitest';
import { applyAction, legalBids, legalCards, newOhShtGame, ohShtView, type OhShtState, type Seat } from '../../engine/ohSht';
import { mulberry32 } from '../../engine/rng';
import { ohShtAgentFor } from './agent';
import { countBid, countTricks, legalIdx, playOut, policyCard, simFrom, toIdx } from './heuristic';
import { bidsFor, slip } from './player';

function game(level: Parameters<typeof ohShtAgentFor>[0], seed: number, hands = 10): OhShtState {
  const agent = ohShtAgentFor(level);
  const rng = mulberry32(seed);
  let s = newOhShtGame(seed, (seed % 5) as Seat);
  while (s.phase !== 'over' && s.results.length < hands) {
    if (s.phase === 'handOver') {
      s = applyAction(s, { type: 'next' });
      continue;
    }
    const a = agent.act(ohShtView(s, s.turn), rng);
    if (a.type === 'bid') expect(legalBids(s, s.turn)).toContain(a.bid);
    if (a.type === 'play') expect(legalCards(s, s.turn)).toContain(a.card);
    s = applyAction(s, a);
  }
  return s;
}

describe('the count', () => {
  it('counts aces and high trumps, and never more tricks than cards', () => {
    expect(countTricks(['AS', 'KS', 'AH'], 'S', 3)).toBeGreaterThan(2);
    expect(countTricks(['2H', '3D', '4C'], 'S', 3)).toBe(0);
    expect(countTricks(['AS', 'KS', 'QS', 'JS', 'TS'], 'S', 5)).toBeLessThanOrEqual(5);
  });

  it('moves the Dealer off the forbidden number', () => {
    // Four bids of 0 in a three-card hand: the Dealer may not bid 3.
    expect(countBid(['AS', 'KS', 'QS'], 'S', 3, [0, 0, 0, 0, null], 4, 4)).not.toBe(3);
  });
});

describe('the policy', () => {
  it('plays a legal card in every position of a whole hand', () => {
    let s = newOhShtGame(3, 4);
    while (s.phase === 'bid') s = applyAction(s, { type: 'bid', bid: legalBids(s, s.turn)[0]! });
    while (s.phase === 'play') {
      const v = ohShtView(s, s.turn);
      const sim = simFrom(v, s.hands, s.bids.map((b) => b ?? 0));
      const c = policyCard(sim);
      expect(legalIdx(sim.hands[s.turn]!, sim.trick)).toContain(c);
      s = applyAction(s, { type: 'play', card: legalCards(s, s.turn).find((x) => toIdx(x) === c)! });
    }
  });

  it('plays a hand to its end, every trick taken by someone', () => {
    // The last hand, ten cards each (Dealer 0 on hand 1 deals hand 10 from seat 4).
    let s = newOhShtGame(9, 0);
    while (s.handIndex < 9) s = applyAction(s, s.phase === 'handOver' ? { type: 'next' } : s.phase === 'bid' ? { type: 'bid', bid: legalBids(s, s.turn)[0]! } : { type: 'play', card: legalCards(s, s.turn)[0]! });
    const v = ohShtView(s, 0);
    const sim = simFrom(v, s.hands, [2, 2, 2, 2, 1]);
    sim.turn = 0;
    playOut(sim);
    expect(sim.won.reduce((a, b) => a + b, 0)).toBe(10);
  });
});

describe('the levels', () => {
  it('make only legal bids and plays over whole games', () => {
    for (const level of ['random', 'chart', 'easy', 'medium'] as const) expect(game(level, 11).phase).toBe('over');
    expect(game('hard', 12, 6).results.length).toBe(6);
  });

  it('imagine the seats still to bid bidding by the count, round to the Dealer', () => {
    const s = newOhShtGame(5, 4);
    const v = ohShtView(s, 0);
    const bids = bidsFor(v, s.hands, 3);
    expect(bids[0]).toBe(3);
    // The Dealer is stuck in the imagined bids too.
    expect(bids.reduce((a, b) => a + b, 0)).not.toBe(10);
  });
});

describe('slips', () => {
  const rated = (values: number[]) => values.map((value, candidate) => ({ candidate, total: value, value, made: 0, shown: 0, n: 1 }));

  it('keep the preferred candidate among those tied with the best, however many slips', () => {
    const rng = mulberry32(1);
    // Cards 0, 2 and 3 tie at the top and 2 is preferred: a slip may go to card 1, which looked worse, never to 0 or 3.
    for (let i = 0; i < 200; i++) expect([1, 2]).toContain(slip(rated([13, 0, 13, 13]), rng, 50, 2));
    // With nothing worse to slip to, the preference always stands.
    for (let i = 0; i < 50; i++) expect(slip(rated([13, 13, 13]), rng, 5, 1)).toBe(1);
  });

  it('go now and then to a card that looked worse, and never without slips', () => {
    const rng = mulberry32(2);
    const picks = Array.from({ length: 400 }, () => slip(rated([12, 11, 0]), rng, 3, 0));
    expect(picks.filter((p) => p === 1).length).toBeGreaterThan(50);
    expect(picks.filter((p) => p === 2).length).toBeLessThan(20);
    expect(Array.from({ length: 50 }, () => slip(rated([12, 11, 0]), rng, 0, 0)).every((p) => p === 0)).toBe(true);
  });
});
