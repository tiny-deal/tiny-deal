// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK, SUITS } from '../../engine/cards';
import { legalPlaysFromView, newGame, playCard, viewFor, type GameState, type PlayerId } from '../../engine/germanWhist';
import { mulberry32 } from '../../engine/rng';
import { heuristicChoice } from '../heuristic';
import { cardAt, cardIndex, encode, INPUTS, LOCATIONS, SUIT_ORDERS, suitOrder } from './encode';
import { labelPosition, runs } from './labels';

/** A building position after `moves` cards, Medium's rules playing up to it. */
function at(seed: number, moves: number): GameState {
  let s = newGame(seed, (seed & 1) as PlayerId);
  for (let k = 0; k < moves && s.phase === 'build'; k++) s = playCard(s, heuristicChoice(viewFor(s, s.turn)));
  return s;
}

describe('the pilot network: encoding', () => {
  it('numbers the cards trump first, and back again, under every order of the plain suits', () => {
    for (const trump of SUITS)
      for (let p = 0; p < SUIT_ORDERS; p++) {
        const order = suitOrder(trump, p);
        expect(order[0]).toBe(trump);
        expect(new Set(order).size).toBe(4);
        const slots = FULL_DECK.map((c) => cardIndex(c, order));
        expect(new Set(slots).size).toBe(52);
        for (const c of FULL_DECK) expect(cardAt(cardIndex(c, order), order)).toBe(c);
      }
  });

  it('puts every card in exactly one place, as the seat knows it', () => {
    for (const seed of [1, 2, 3, 4, 5])
      for (const moves of [0, 1, 7, 12, 25]) {
        const s = at(seed, moves);
        for (const seat of [0, 1] as PlayerId[]) {
          const x = encode(viewFor(s, seat));
          expect(x.length).toBe(INPUTS);
          for (let c = 0; c < 52; c++) {
            const places = LOCATIONS.map((_, k) => x[c * LOCATIONS.length + k]!);
            expect(places.reduce((a, b) => a + b, 0)).toBe(1);
          }
        }
      }
  });

  it('sees only the view: positions that differ only in what is hidden encode alike', () => {
    // Swap one of the opponent's unseen cards with one face down in the stock: the seat cannot tell.
    const s = at(11, 6);
    const me = s.turn;
    const view = viewFor(s, me);
    const known = new Set(view.opponentKnown);
    const theirs = s.hands[1 - me]!.find((c) => !known.has(c))!;
    const deep = s.stock[s.stock.length - 1]!;
    const hands = [...s.hands] as [typeof s.hands[0], typeof s.hands[1]];
    hands[1 - me] = hands[1 - me]!.map((c) => (c === theirs ? deep : c));
    const swapped: GameState = { ...s, hands, stock: s.stock.map((c) => (c === deep ? theirs : c)) };
    expect(Array.from(encode(viewFor(swapped, me)))).toEqual(Array.from(encode(view)));
  });

  it('a different order of the plain suits moves the cards but not trump', () => {
    const view = viewFor(at(3, 9), 0);
    const a = encode(view, 0);
    const b = encode(view, 5);
    expect(Array.from(a.slice(0, 13 * LOCATIONS.length))).toEqual(Array.from(b.slice(0, 13 * LOCATIONS.length)));
    expect(a.reduce((x, y) => x + y, 0)).toBeCloseTo(b.reduce((x, y) => x + y, 0), 5);
  });
});

describe('the pilot network: labels', () => {
  it('groups touching cards into runs that cover every legal card once', () => {
    for (const seed of [1, 2, 3])
      for (const moves of [0, 10, 20]) {
        const view = viewFor(at(seed, moves), at(seed, moves).turn);
        const legal = legalPlaysFromView(view);
        const all = runs(view, legal).flat();
        expect(all.sort()).toEqual([...legal].sort());
      }
  });

  it('labels every legal card, and adds forcing counts in the last three building tricks', () => {
    const early = at(5, 4);
    const v = viewFor(early, early.turn);
    const l = labelPosition(v, mulberry32(1), { worlds: 4, budget: 400_000, reads: true });
    expect(Object.keys(l.shares).sort()).toEqual([...legalPlaysFromView(v)].sort());
    expect(l.forcing).toBeUndefined();
    const late = at(5, 21);
    const w = viewFor(late, late.turn);
    const m = labelPosition(w, mulberry32(1), { worlds: 4, budget: 400_000, reads: true });
    expect(m.forcing).toBeDefined();
    expect(Object.keys(m.forcing!.counts).sort()).toEqual([...legalPlaysFromView(w)].sort());
  }, 30_000);
});
