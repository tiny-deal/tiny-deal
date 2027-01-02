// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK } from '../../engine/cards';
import { forbiddenBid, handSizes, OH_SHT_NOW, replayOhSht, seatsAt, type Seat } from '../../engine/ohSht';
import { dealerAtStart } from '../../engine/spec';
import { OH_SHT_REFERENCE, OH_SHT_SCENES, ohShtReplay, ohShtScene } from './stage';

describe.each([4, 5, 6])('Oh Sh*t’s constructed scenes (the Max Clutter board), %i at the table', (n) => {
  const sizes = handSizes({ ...OH_SHT_NOW, seats: n });
  const last = sizes.length;
  const most = sizes[last - 1]!;
  /** Four hands of thirteen leave no card for your place in the trick, so yours comes out of your hand. */
  const mine = most * n === 52 ? most - 1 : most;
  const at = (name: string) => ohShtScene(name, n)!;
  it('builds every scene it names, and no other', () => {
    for (const name of OH_SHT_SCENES) expect(at(name)).not.toBeNull();
    expect(ohShtScene('nonsense')).toBeNull();
  });

  it('tells a true game: every scene’s history replays to its scores and results', () => {
    for (const name of OH_SHT_SCENES) {
      const { game } = at(name);
      const firstDealer = dealerAtStart(game.dealer, game.handIndex, n);
      const replayed = replayOhSht(game.seed, firstDealer as Seat, game.actions, { ...OH_SHT_NOW, seats: n });
      expect(replayed.score).toEqual(game.score);
      expect(replayed.results).toEqual(game.results);
      expect(replayed.bids).toEqual(game.bids);
    }
  });

  it('clutter: every hand full, all but one of its tricks in every strip, a card from each in the pile, yours on top', () => {
    const { game, shownTrick } = at('clutter');
    expect(game.handIndex).toBe(last - 1);
    expect(game.hands.map((h) => h.length)).toEqual(seatsAt(n).map((s) => (s === 0 ? mine : most)));
    expect(game.bids).toEqual(seatsAt(n).map(() => most));
    expect(shownTrick!.plays.map((p) => p.seat)).toEqual([...seatsAt(n).slice(1), 0]);
    for (const seat of seatsAt(n)) {
      const pile = game.tricks.filter((t) => t.winner === seat).flatMap((t) => t.plays.map((p) => p.card));
      expect(pile).toHaveLength((most - 1) * n);
      expect(new Set(pile).size).toBe((most - 1) * n);
      expect(pile.some((c) => shownTrick!.plays.some((p) => p.card === c))).toBe(false);
    }
  });

  it('clutter: no card shows face up twice (your hand, the pile and the turned card)', () => {
    const { game, shownTrick } = at('clutter');
    const faceUp = [...game.hands[0], ...shownTrick!.plays.map((p) => p.card), ...(game.trumpCard ? [game.trumpCard] : [])];
    expect(new Set(faceUp).size).toBe(faceUp.length);
    expect(faceUp.every((c) => FULL_DECK.includes(c))).toBe(true);
  });

  it('bid: you deal the last hand, last to bid, with 1 struck', () => {
    const { game, yourTurn } = at('bid');
    expect(game.handIndex).toBe(last - 1);
    expect(game.dealer).toBe(0);
    expect(game.turn).toBe(0);
    expect(yourTurn).toBe(true);
    expect(forbiddenBid(game)).toBe(1);
  });

  it('the hand’s end: the last but one over, and the next deal is yours', () => {
    const { game } = at('hand-end');
    expect(game.phase).toBe('handOver');
    expect(game.handIndex).toBe(last - 2);
    expect(at('hand-end').toDeal).toBeNull();
    expect(at('next-deal').toDeal).toBe(0);
  });

  it('a room’s scene names its people at the longest a room allows', () => {
    const { names, people } = ohShtScene('clutter-room')!;
    expect(people).toEqual([1, 2, 3, 4]);
    expect(Object.values(names!).every((n) => n.length === 24)).toBe(true);
  });
});

describe('the reference match (docs/plans/21-reference-matches.md)', () => {
  const ref = OH_SHT_REFERENCE;
  it('replays to its end, every step drawable', () => {
    for (let step = 0; step <= ref.steps; step++) ohShtReplay(step, false);
    expect(ohShtReplay(ref.steps, false).game.phase).toBe('over');
  });
  it('opens each decision of yours as you make it', () => {
    const at = (kind: string) => ohShtReplay(ref.kinds.find((k) => k.kind === kind)!.step, false);
    expect(at('Your bid').yourTurn).toBe(true);
    const stuck = at('Your bid as the stuck Dealer');
    expect(stuck.yourTurn && stuck.game.dealer === 0 && forbiddenBid(stuck.game) !== null).toBe(true);
    expect(at('You trump in').yourTurn).toBe(true);
    expect(at('You deal').toDeal).toBe(0);
  });
  it('is at its most crowded on the last hand, a whole trick in the middle and every seat with tricks', () => {
    const { game, shownTrick } = ohShtReplay(ref.crowded, false);
    expect(game.handIndex).toBe(7);
    expect(shownTrick?.plays.length).toBe(5);
    expect(game.tricksWon.every((n) => n > 0)).toBe(true);
  });
});
