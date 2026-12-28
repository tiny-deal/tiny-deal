// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, sortCards, suitOf, type Card } from '../engine/cards';
import { legalPlaysFromView, newGame, playCard, viewFor, type GameState, type PlayerId, type PlayerView } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';
import { oracleView } from '../league/oracles';
import { heuristicChoice } from './heuristic';
import { COUNT, rateByCount } from './countSearch';
import { distinctCards, everyWorld, imagine, rateBuilding, samplingChoice, voidCaps } from './sampling';

/** A building position some tricks in, played by Medium's rules. */
function building(seed: number, moves: number): GameState {
  let s = newGame(seed, 0);
  for (let i = 0; i < moves; i++) s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
  return s;
}

describe('Hard v2: imagining the unseen', () => {
  it('imagines deals that agree with everything the seat knows, and account for every card once', () => {
    for (const moves of [0, 1, 7, 16, 25]) {
      const s = building(11 + moves, moves);
      expect(s.phase).toBe('build');
      const view = viewFor(s, s.turn);
      const rng = mulberry32(moves);
      for (let k = 0; k < 5; k++) {
        const w = imagine(view, rng)!;
        expect(w).not.toBeNull();
        expect(w.hands[view.player]).toEqual(sortCards(view.hand));
        for (const c of view.opponentKnown) expect(w.hands[1 - view.player]!).toContain(c);
        expect(w.hands[1 - view.player]!.length).toBe(view.opponentHandSize);
        expect(w.stock.length).toBe(view.stockCount);
        expect(w.stock[0]).toBe(view.faceUp);
        const everywhere = [...w.hands[0], ...w.hands[1], ...w.stock, ...w.moves].sort();
        expect(everywhere).toEqual([...FULL_DECK].sort());
      }
    }
  });

  it('imagines exactly the real deal from a view that sees everything', () => {
    const s = building(5, 12);
    const w = imagine(oracleView(s, s.turn, 'all'), mulberry32(1))!;
    expect(w.hands).toEqual(s.hands);
    expect(w.stock).toEqual(s.stock);
  });

  it('plays a legal card, the same one for the same seed', () => {
    const s = building(8, 6);
    const view = viewFor(s, s.turn);
    const opt = { worlds: 4, budget: 200_000 };
    const a = samplingChoice(view, mulberry32(9), opt);
    expect(legalPlaysFromView(view)).toContain(a);
    expect(samplingChoice(view, mulberry32(9), opt)).toBe(a);
  });
});

describe('Hard v2: reading voids', () => {
  it('caps a suit the opponent failed to follow, and the truth always fits the caps', () => {
    let capped = 0;
    for (let seed = 0; seed < 40; seed++) {
      let s = newGame(seed, 0);
      while (s.phase === 'build') {
        const view = viewFor(s, s.turn);
        const caps = voidCaps(view);
        const theirs = s.hands[1 - view.player]!;
        const unknown = theirs.filter((c) => !view.opponentKnown.includes(c));
        for (const [suit, cap] of Object.entries(caps)) {
          capped++;
          expect(unknown.filter((c) => suitOf(c) === suit).length).toBeLessThanOrEqual(cap!);
          // And every imagined hand fits them too.
          const w = imagine(view, mulberry32(seed), caps)!;
          const dealt = w.hands[1 - view.player]!.filter((c) => !view.opponentKnown.includes(c));
          expect(dealt.filter((c) => suitOf(c) === suit).length).toBeLessThanOrEqual(cap!);
        }
        s = playCard(s, heuristicChoice(view));
      }
    }
    expect(capped).toBeGreaterThan(20);
  });
});

describe('Hard v2: touching cards', () => {
  const view = (hand: Card[], played: Card[], trick: Card[] = []) => ({ hand, played: [...played, ...trick], trick }) as unknown as PlayerView;

  it('tries one card from each run of ours with nothing still out between', () => {
    // 9♣ 8♣ 7♣ touch; 4♣ is cut off from them by 6♣ and 5♣, still out.
    const v = view(['9C', '8C', '7C', '4C'], []);
    expect(distinctCards(v, ['9C', '8C', '7C', '4C'], '8C').sort()).toEqual(['4C', '8C']);
    // With 6♣ and 5♣ played, all four touch: one choice, the preferred card.
    expect(distinctCards(view(['9C', '8C', '7C', '4C'], ['6C', '5C']), ['9C', '8C', '7C', '4C'], '4C')).toEqual(['4C']);
  });

  it('keeps cards apart that a card on the table sits between', () => {
    // 8♣ is led: 9♣ wins it and 7♣ does not, so they are not interchangeable.
    expect(distinctCards(view(['9C', '7C'], [], ['8C']), ['9C', '7C'], '7C').sort()).toEqual(['7C', '9C']);
  });

  it('keeps the lowest of a run when the preferred card is elsewhere', () => {
    expect(distinctCards(view(['KH', 'QH', '2S'], []), ['KH', 'QH', '2S'], '2S').sort()).toEqual(['2S', 'QH']);
  });
});

describe('every world at the end of the building phase', () => {
  it('lists each deal the view allows exactly once, the true one among them', () => {
    for (let seed = 1; seed <= 12; seed++) {
      let s = newGame(seed, (seed & 1) as PlayerId);
      while (s.stock.length > 2) s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
      const view = viewFor(s, s.turn);
      const worlds = everyWorld(view, voidCaps(view), 64)!;
      // One face-down card: as many worlds as unseen cards (fewer if a void rules some out).
      expect(worlds.length).toBeGreaterThan(0);
      expect(worlds.length).toBeLessThanOrEqual(view.unseen.length);
      const keys = worlds.map((w) => `${w.hands[0].join('')}|${w.hands[1].join('')}|${w.stock.join('')}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(keys).toContain(`${s.hands[0].join('')}|${s.hands[1].join('')}|${s.stock.join('')}`);
    }
  });

  it('declines when there are too many to list', () => {
    let s = newGame(3, 0);
    while (s.stock.length > 8) s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
    expect(everyWorld(viewFor(s, s.turn), {}, 64)).toBeNull();
  });
});

describe('Hard v2: the time limit', () => {
  it('out of time, stops after the minimum worlds with every card tried equally often', () => {
    const s = newGame(9, 0);
    const view = viewFor(s, s.turn);
    const rated = rateBuilding(view, mulberry32(3), { worlds: 32, budget: 400_000, timeLimitMs: 0 });
    const tries = [...rated.values()].map((t) => t.tried);
    expect(new Set(tries)).toEqual(new Set([8]));
    expect(rated.size).toBe(legalPlaysFromView(view).length);
  });
});

describe('PIMC-SolveNow: the time limit (notebook 129)', () => {
  it('out of time, judges every card on the minimum deals, a mean on the same scale', () => {
    const s = building(21, 8);
    const view = viewFor(s, s.turn);
    const cands = distinctCards(view, legalPlaysFromView(view), heuristicChoice(view));
    const opt = { ...COUNT, solveNow: true, solveNowChance: true };
    const cut = rateByCount(view, mulberry32(4), { ...opt, timeLimitMs: 0 }, cands);
    // The first eight of the same 32 deals, judged without a clock and averaged by hand.
    const eight = rateByCount(view, mulberry32(4), { ...opt, worlds: 8 }, cands);
    expect([...cut.keys()]).toEqual(cands);
    for (const c of cands) expect(cut.get(c)).toBeCloseTo(eight.get(c)!, 10);
  });
});
