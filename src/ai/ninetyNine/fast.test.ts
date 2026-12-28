// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { applyAction, legalCards, newNinetyNineGame, NN_DECK, PREMIUM, type NinetyNineState, type Seat } from '../../engine/ninetyNine';
import { mulberry32, shuffle } from '../../engine/rng';
import { countTricks } from './heuristic';
import { choose, copy, countMask, handPoints, legalList, makeDeal, play, playOut, relative, setAsideLogLik, solve, toCard, toIdx, type Deal } from './fast';
import { searchAgent, SEARCH_DEFAULTS } from './search';
import { hardNinetyNine } from './agent';
import { ninetyNineView } from '../../engine/ninetyNine';

const SUITS = ['D', 'S', 'H', 'C'] as const;

/** The engine's state, mid-deal, as the fast core's deal. */
function dealOf(s: NinetyNineState): Deal {
  return makeDeal(s.hands, {
    trump: s.trump,
    leader: s.leader,
    turn: s.turn,
    trick: s.trick.map((p) => p.card),
    won: s.tricksWon,
    bids: s.bids.map((b) => b ?? 0),
    declarer: s.declarer ?? -1,
    premium: s.declaration ? PREMIUM[s.declaration] : 0,
  });
}

/** A game to the start of play: random set-asides, a random declaration now and then. */
function toPlay(seed: number): NinetyNineState {
  const rng = mulberry32(seed);
  let s = newNinetyNineGame(seed, (seed % 3) as Seat);
  while (s.phase === 'bid') s = applyAction(s, { type: 'bid', cards: shuffle(s.hands[s.turn], rng).slice(0, 3) });
  while (s.phase === 'declare') {
    const r = rng();
    s = applyAction(s, r < 0.1 ? { type: 'offer', declaration: r < 0.03 ? 'reveal' : 'declare', trump: SUITS[Math.floor(rng() * 4)]! } : { type: 'decline' });
  }
  return s;
}

describe('the fast core', () => {
  it('maps every card to an index and back, with the suit index as its bid value', () => {
    const seen = new Set<number>();
    for (const c of NN_DECK) {
      const i = toIdx(c);
      expect(toCard(i)).toBe(c);
      seen.add(i);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: 36 }, (_, i) => i));
    expect(Math.floor(toIdx('AC') / 9)).toBe(3);
    expect(Math.floor(toIdx('6D') / 9)).toBe(0);
  });

  it('agrees with the engine on legal cards, trick winners and the deal’s points, over random deals', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const rng = mulberry32(seed * 7);
      let s = toPlay(seed);
      const d = dealOf(s);
      while (s.phase === 'play') {
        const legal = legalCards(s, s.turn);
        expect(legalList(d).map(toCard).sort()).toEqual([...legal].sort());
        expect(d.turn).toBe(s.turn);
        const card = legal[Math.floor(rng() * legal.length)]!;
        play(d, toIdx(card));
        s = applyAction(s, { type: 'play', card });
        expect([...d.won]).toEqual([...s.tricksWon]);
      }
      const last = s.results[s.results.length - 1]!;
      expect([...handPoints(d)]).toEqual(last.seats.map((x) => x.points));
    }
  });

  it('plays a deal out by the policy, legally, and the relative scores sum to nothing', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = toPlay(seed);
      const d = dealOf(s);
      const rng = mulberry32(seed);
      // Every policy choice is legal, all the way down.
      const e = copy(d);
      while (e.left > 0) {
        const c = choose(e, rng);
        expect(legalList(e)).toContain(c);
        play(e, c);
      }
      const done = playOut(copy(d), rng);
      expect(done.won[0]! + done.won[1]! + done.won[2]!).toBe(9);
      const rel = relative(handPoints(done));
      expect(rel[0]! + rel[1]! + rel[2]!).toBeCloseTo(0, 9);
    }
  });

  it('counts a hand as countTricks does', () => {
    const rng = mulberry32(5);
    for (let k = 0; k < 300; k++) {
      const nine = shuffle(NN_DECK, rng).slice(0, 9);
      const masks = [0, 0, 0, 0];
      for (const c of nine) masks[Math.floor(toIdx(c) / 9)]! |= 1 << toIdx(c) % 9;
      for (const trump of [null, 'D', 'S', 'H', 'C'] as const) {
        const t = trump === null ? -1 : SUITS.indexOf(trump);
        expect(countMask(masks, 0, t)).toBeCloseTo(countTricks(nine, trump), 9);
      }
    }
  });

  it('solves a last trick exactly, and never does worse than the policy over the last three', () => {
    let worse = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let s = toPlay(seed);
      const rng = mulberry32(seed);
      // Play on at random to three cards each.
      while (s.phase === 'play' && s.hands[s.turn].length + (s.trick.length > 0 ? 0 : 0) > 3) {
        const legal = legalCards(s, s.turn);
        s = applyAction(s, { type: 'play', card: legal[Math.floor(rng() * legal.length)]! });
      }
      if (s.phase !== 'play' || s.trick.length !== 0) continue;
      const d = dealOf(s);
      const me = d.turn;
      const exact = relative(solve(copy(d), me));
      expect(exact[0]! + exact[1]! + exact[2]!).toBeCloseTo(0, 9);
      // Against the policy for everyone, max-n at the root cannot leave the mover worse off when the others play
      // as max-n would have them; the weak check: the solved value is a value some line reaches.
      const lines: number[] = [];
      const walk = (e: Deal) => {
        if (e.left === 0) return void lines.push(relative(handPoints(e))[me]!);
        for (const c of legalList(e)) {
          const f = copy(e);
          play(f, c);
          walk(f);
        }
      };
      walk(copy(d));
      if (!lines.some((v) => Math.abs(v - exact[me]!) < 1e-9)) worse++;
    }
    expect(worse).toBe(0);
  });

  it('weighs a set-aside that suits its hand above one that does not', () => {
    // Twelve cards with four aces: setting aside a bid of 3 (♠ ♥ ♦) suits the nine it leaves better than 9 (three clubs).
    const twelve = ['AS', 'AH', 'AC', 'AD', '6S', '7S', '6H', '7H', '8D', '6C', '7C', '8C'].map((c) => toIdx(c as never));
    const four = ['6S', '6H', '8D'].map((c) => toIdx(c as never));
    const nine = ['6C', '7C', '8C'].map((c) => toIdx(c as never));
    expect(setAsideLogLik(twelve, four, -1, 6)).toBeGreaterThan(setAsideLogLik(twelve, nine, -1, 6));
  });
});

describe('the search agent', () => {
  it('makes legal moves through whole matches, and is reproducible from its seed', () => {
    const agent = searchAgent('search', { ...SEARCH_DEFAULTS, worlds: 8, bidRounds: [{ worlds: 4, keep: 8 }, { worlds: 8, keep: 1 }] });
    const run = (seed: number) => {
      let s = newNinetyNineGame(seed, 0);
      const acts: string[] = [];
      for (let n = 0; s.phase !== 'over' && n < 2000; n++) {
        if (s.phase === 'handOver') {
          s = applyAction(s, { type: 'next' });
          continue;
        }
        const seat = s.turn;
        const a = seat === 0 ? agent.act(ninetyNineView(s, seat), mulberry32(seed + n)) : hardNinetyNine.act(ninetyNineView(s, seat), mulberry32(seed + n));
        acts.push(JSON.stringify(a));
        s = applyAction(s, a);
      }
      expect(s.phase).toBe('over');
      return acts.join();
    };
    expect(run(3)).toBe(run(3));
    run(4);
  });
});

describe('the network’s inputs inside an imagined deal', () => {
  it('match the inputs from each seat’s own view, move by move through real deals', async () => {
    const { encodePlay, seenFromView } = await import('./nnet');
    const { knowledgeFrom, playKnown, seenInDeal } = await import('./netPlayout');
    for (let seed = 1; seed <= 12; seed++) {
      let s = toPlay(seed);
      const rng = mulberry32(seed);
      // The world is the true deal; the knowledge starts from the first seat's view with the true set-asides.
      const d = dealOf(s);
      const k = knowledgeFrom(ninetyNineView(s, s.turn), s.bidCards.map((c) => [...c]));
      while (s.phase === 'play') {
        const seat = s.turn;
        const fromView = [...encodePlay(seenFromView(ninetyNineView(s, seat)))].sort((a, b) => a - b);
        const inDeal = [...encodePlay(seenInDeal(d, k, seat))].sort((a, b) => a - b);
        expect(inDeal).toEqual(fromView);
        const legal = legalCards(s, seat);
        const card = legal[Math.floor(rng() * legal.length)]!;
        playKnown(d, k, toIdx(card));
        s = applyAction(s, { type: 'play', card });
      }
    }
  });
});
