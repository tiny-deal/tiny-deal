// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { displayOrder, FULL_DECK, rankOf, suitOf, type Card } from './cards';
import {
  beats,
  faceUpCard,
  legalPlays,
  newGame,
  playCard,
  replay,
  trickWinner,
  viewFor,
  type GameState,
} from './germanWhist';
import { mulberry32 } from './rng';

function playRandomGame(seed: number): GameState {
  const rng = mulberry32(seed ^ 0xabcdef);
  let s = newGame(seed);
  while (s.phase !== 'over') {
    const legal = legalPlays(s, s.turn);
    s = playCard(s, legal[Math.floor(rng() * legal.length)]!);
  }
  return s;
}

describe('newGame', () => {
  it('deals 13/13/26 with trump from the top of the stock', () => {
    const s = newGame(42);
    expect(s.hands[0]).toHaveLength(13);
    expect(s.hands[1]).toHaveLength(13);
    expect(s.stock).toHaveLength(26);
    expect(s.trump).toBe(suitOf(s.stock[0]!));
    expect(faceUpCard(s)).toBe(s.stock[0]);
    const all = [...s.hands[0], ...s.hands[1], ...s.stock].sort();
    expect(all).toEqual([...FULL_DECK].sort());
  });

  it('is deterministic for a seed', () => {
    expect(newGame(7)).toEqual(newGame(7));
    expect(newGame(7).hands).not.toEqual(newGame(8).hands);
  });
});

describe('trickWinner', () => {
  it('higher card of led suit wins', () => {
    expect(trickWinner('9H', 'KH', 'S', 0)).toBe(1);
    expect(trickWinner('KH', '9H', 'S', 0)).toBe(0);
    expect(trickWinner('KH', '9H', 'S', 1)).toBe(1);
  });
  it('trump beats off-suit, off-suit non-trump loses', () => {
    expect(trickWinner('9H', '2S', 'S', 0)).toBe(1);
    expect(trickWinner('2H', 'AD', 'S', 0)).toBe(0);
  });
  it('beats() mirrors trickWinner', () => {
    expect(beats('2S', 'AH', 'S')).toBe(true);
    expect(beats('AD', '2H', 'S')).toBe(false);
  });
});

describe('legalPlays', () => {
  it('must follow suit when able', () => {
    const s0 = newGame(1);
    const lead = s0.hands[0][0]!;
    const s1 = playCard(s0, lead);
    const legal = legalPlays(s1, 1);
    const canFollow = s1.hands[1].some((c) => suitOf(c) === suitOf(lead));
    if (canFollow) {
      expect(legal.every((c) => suitOf(c) === suitOf(lead))).toBe(true);
    } else {
      expect(legal).toEqual([...s1.hands[1]]);
    }
  });
  it('is empty when it is not your turn', () => {
    const s = newGame(1);
    expect(legalPlays(s, 1)).toEqual([]);
  });
  it('rejects illegal plays', () => {
    const s = newGame(1);
    expect(() => playCard(s, s.hands[1][0]!)).toThrow();
  });
});

describe('build phase draws', () => {
  it('winner gets the face-up card, loser the face-down one, hands stay at 13', () => {
    const s0 = newGame(3);
    const faceUp = faceUpCard(s0)!;
    const faceDown = s0.stock[1]!;
    const lead = s0.hands[0][0]!;
    const s1 = playCard(s0, lead);
    const reply = legalPlays(s1, 1)[0]!;
    const s2 = playCard(s1, reply);
    const t = s2.tricks[0]!;
    expect(t.faceUp).toBe(faceUp);
    expect(t.faceDown).toBe(faceDown);
    expect(s2.hands[t.winner]).toContain(faceUp);
    expect(s2.hands[1 - t.winner]).toContain(faceDown);
    expect(s2.hands[0]).toHaveLength(13);
    expect(s2.hands[1]).toHaveLength(13);
    expect(s2.stock).toHaveLength(24);
    expect(s2.leader).toBe(t.winner);
    expect(s2.turn).toBe(t.winner);
    expect(s2.score).toEqual([0, 0]);
  });
});

describe('full games', () => {
  it('moves to scoring after 13 tricks, decides at 7, and plays out all 26 tricks', () => {
    for (let seed = 0; seed < 50; seed++) {
      const s = playRandomGame(seed);
      expect(s.phase).toBe('over');
      expect(s.winner).not.toBeNull();
      expect(s.tricks).toHaveLength(26);
      expect(s.hands[0]).toHaveLength(0);
      expect(s.hands[1]).toHaveLength(0);
      expect(s.score[0] + s.score[1]).toBe(13);
      expect(s.score[s.winner!]).toBeGreaterThanOrEqual(7);
      expect(s.score[1 - s.winner!]).toBeLessThan(7);
      const scoringTricks = s.tricks.length - 13;
      expect(s.score[0] + s.score[1]).toBe(scoringTricks);
      expect(s.tricks.slice(0, 13).every((t) => t.faceUp !== undefined)).toBe(true);
      expect(s.tricks.slice(13).every((t) => t.faceUp === undefined)).toBe(true);
    }
  });

  it('replay reproduces the state from seed + moves', () => {
    const s = playRandomGame(11);
    expect(replay(s.seed, s.firstLeader, s.moves)).toEqual(s);
  });
});

describe('viewFor', () => {
  it('never leaks the opponent hand or their face-down draws', () => {
    let s = newGame(5);
    const rng = mulberry32(99);
    for (let i = 0; i < 20; i++) {
      const legal = legalPlays(s, s.turn);
      s = playCard(s, legal[Math.floor(rng() * legal.length)]!);
    }
    const v = viewFor(s, 0);
    expect(v.hand).toEqual(s.hands[0]);
    // Everything the view claims about the opponent must be true...
    for (const c of v.opponentKnown) expect(s.hands[1]).toContain(c);
    // ...and the unseen set must be exactly the opponent's unknown cards plus the hidden stock.
    const oppUnknown = s.hands[1].filter((c) => !v.opponentKnown.includes(c));
    const hiddenStock = s.stock.slice(1);
    expect([...v.unseen].sort()).toEqual([...oppUnknown, ...hiddenStock].sort());
    // Face-down draws by the opponent are hidden; my own are shown.
    for (const t of v.tricks) {
      if (t.winner === 0) expect(t.faceDown).toBeUndefined();
      else expect(t.faceDown).toBeDefined();
    }
  });

  it('in the scoring phase, unseen + opponentKnown is exactly the opponent hand', () => {
    const rng = mulberry32(1234);
    let s = newGame(77);
    while (s.phase === 'build') {
      const legal = legalPlays(s, s.turn);
      s = playCard(s, legal[Math.floor(rng() * legal.length)]!);
    }
    const v = viewFor(s, 1);
    expect([...v.unseen, ...v.opponentKnown].sort()).toEqual([...s.hands[0]].sort());
  });
});

describe('displayOrder', () => {
  it('puts trump first and alternates colours', () => {
    const red = (s: string) => s === 'H' || s === 'D';
    for (const t of ['S', 'H', 'D', 'C'] as const) {
      const o = displayOrder(t);
      expect(o[0]).toBe(t);
      expect(new Set(o).size).toBe(4);
      for (let i = 1; i < 4; i++) expect(red(o[i]!)).not.toBe(red(o[i - 1]!));
    }
  });
});

describe('cards', () => {
  it('parses rank and suit', () => {
    const c: Card = 'TD';
    expect(rankOf(c)).toBe(10);
    expect(suitOf(c)).toBe('D');
    expect(rankOf('AS')).toBe(14);
  });
});
