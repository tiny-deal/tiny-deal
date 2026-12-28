// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { FULL_DECK } from './cards';
import { compareRows } from './poker';
import { mulberry32 } from './rng';
import { applyAction, HANDS_TO_WIN, legalActions, newOceansGame, oceansView, OceansIllegalAction, replayOceans, type OceansState, type Seat } from './oceans';

/** Random play: deal with probability `p`, else concede where allowed. */
function playOut(seed: number, p = 0.6, cap = 2000): OceansState[] {
  const rng = mulberry32(seed);
  let s = newOceansGame(seed);
  const out = [s];
  while (s.phase !== 'over' && out.length < cap) {
    const legal = legalActions(s, s.turn);
    const type = legal.includes('flip') ? 'flip' : legal.includes('concede') && rng() > p ? 'concede' : 'deal';
    s = applyAction(s, { type });
    out.push(s);
  }
  return out;
}

const cardsOf = (s: OceansState, seat: Seat) => [...s.decks[seat], ...s.rows[seat], ...s.results.filter((r) => s.rows !== r.rows).flatMap((r) => r.rows[seat])];

describe('Ocean’s Eleven', () => {
  it('gives each seat its own whole pack, shuffled differently', () => {
    const s = applyAction(applyAction(newOceansGame(7), { type: 'flip' }), { type: 'flip' });
    for (const seat of [0, 1] as Seat[]) expect([...s.decks[seat], ...s.rows[seat]].sort()).toEqual([...FULL_DECK].sort());
    expect(s.decks[0]).not.toEqual(s.decks[1]);
  });

  it('opens with nothing turned up, and a card each once both are ready (more on a tie), the row behind to act', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const fresh = newOceansGame(seed);
      expect(fresh.rows).toEqual([[], []]);
      expect(fresh.phase).toBe('handOver');
      let s = applyAction(fresh, { type: 'flip' });
      expect(s.ready).toEqual([true, false]);
      expect(s.rows).toEqual([[], []]);
      s = applyAction(s, { type: 'flip' });
      while (s.phase === 'flip') s = applyAction(applyAction(s, { type: 'flip' }), { type: 'flip' });
      expect(s.rows[0].length).toBe(s.rows[1].length);
      expect(s.ready).toEqual([false, false]);
      if (s.phase === 'play') expect(compareRows(s.rows[s.turn], s.rows[(1 - s.turn) as Seat])).toBeLessThan(0);
    }
  });

  it('plays whole games: every card accounted for, never more than six hands, a winner or a draw', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const states = playOut(seed, (seed % 5) / 5);
      const last = states[states.length - 1]!;
      expect(last.phase).toBe('over');
      for (const s of states) {
        expect(Math.max(...s.score)).toBeLessThanOrEqual(HANDS_TO_WIN);
        for (const seat of [0, 1] as Seat[]) {
          const all = cardsOf(s, seat);
          expect(all.length).toBe(52);
          expect(new Set(all).size).toBe(52);
        }
      }
      if (last.winner !== null) expect(last.score[last.winner]).toBeGreaterThanOrEqual(last.score[1 - last.winner]!);
      else expect(last.score[0]).toBe(last.score[1]);
    }
  });

  it('replays from its seed and actions', () => {
    const states = playOut(31);
    const last = states[states.length - 1]!;
    expect(replayOceans(31, 1, last.actions)).toEqual(last);
  });

  it('lets only the seat behind act, and nobody concede to a seat on five', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (const s of playOut(seed)) {
        if (s.phase !== 'play') continue;
        expect(legalActions(s, (1 - s.turn) as Seat)).toEqual([]);
        const five = s.score[1 - s.turn] === HANDS_TO_WIN - 1;
        expect(legalActions(s, s.turn)).toEqual(five ? ['deal'] : ['deal', 'concede']);
        if (five) expect(() => applyAction(s, { type: 'concede' })).toThrow(OceansIllegalAction);
      }
    }
  });

  it('a seat out of cards gives up the hand, and the other wins each hand after with one card', () => {
    // Always deal: rows run long, decks run out.
    const states = playOut(5, 1);
    const outs = states[states.length - 1]!.results.filter((r) => r.end !== 'conceded');
    for (const s of states) if (s.phase === 'play') expect(s.decks[s.turn].length).toBeGreaterThan(0);
    const last = states[states.length - 1]!;
    const after = last.results.filter((r) => r.end === 'out' && (r.rows[0].length === 0 || r.rows[1].length === 0));
    for (const r of after) expect(r.rows[r.winner!].length).toBe(1);
    expect(outs.length + last.results.filter((r) => r.end === 'conceded').length).toBe(last.results.length);
  });

  it('equal rows wait for both to be ready, then turn a card each', () => {
    const s = newOceansGame(3);
    // 4 then 5 against 5 4: level.
    const tie: OceansState = { ...s, phase: 'play', turn: 0, score: [0, 0], decks: [['5S', 'KS'], ['9D', 'QD']], rows: [['4S'], ['5C', '4C']] };
    const t = applyAction(tie, { type: 'deal' });
    expect(t.phase).toBe('flip');
    expect(legalActions(t, 0)).toEqual(['flip']);
    expect(legalActions(t, 1)).toEqual([]);
    const one = applyAction(t, { type: 'flip' });
    expect(one.rows).toEqual(t.rows);
    expect(legalActions(one, 1)).toEqual(['flip']);
    const both = applyAction(one, { type: 'flip' });
    expect(both.rows).toEqual([['4S', '5S', 'KS'], ['5C', '4C', '9D']]);
    expect(both.phase).toBe('play');
  });

  it('once a deck is out, every hand left is decided in the same move, one card each from the other deck', () => {
    const s = newOceansGame(3);
    const set: OceansState = { ...s, phase: 'play', turn: 0, score: [1, 2], decks: [['3S'], ['AS', 'KS', 'QS', 'JS', 'TS']], rows: [['4S'], ['5S']] };
    const after = applyAction(set, { type: 'deal' });
    expect(after.phase).toBe('over');
    expect(after.winner).toBe(1);
    expect(after.score).toEqual([1, 6]);
    const quick = after.results.slice(1);
    expect(quick.length).toBe(3);
    for (const r of quick) expect(r).toMatchObject({ winner: 1, end: 'out', rows: [[], [expect.any(String)]] });
    expect(after.decks[1]).toEqual(['JS', 'TS']);
  });

  it('shows a seat what is left in each deck, but not its order', () => {
    const s = playOut(9)[20]!;
    const v = oceansView(s, 0);
    for (const seat of [0, 1] as Seat[]) expect([...v.left[seat]].sort()).toEqual([...s.decks[seat]].sort());
    expect(Object.keys(v)).not.toContain('decks');
  });

  it('keeps the rows on the table between hands, and clears them on the next', () => {
    const states = playOut(12);
    const i = states.findIndex((s) => s.phase === 'handOver' && s.results.length > 0);
    const at = states[i]!;
    expect(at.rows).toEqual(at.results[at.results.length - 1]!.rows);
    expect(at.turn).toBe(0);
    const half = applyAction(at, { type: 'flip' });
    expect(half.rows).toEqual(at.rows);
    expect(half.turn).toBe(1);
    expect(legalActions(half, 0)).toEqual([]);
    const next = applyAction(half, { type: 'flip' });
    expect(next.dealer).toBe(1 - at.dealer);
    expect(next.handIndex).toBe(at.handIndex + 1);
    expect(next.rows[0]).not.toEqual(at.rows[0]);
  });

  it('a seat behind with no card left gives the hand up; both out, the game ends on hands won', () => {
    const s = newOceansGame(3);
    const set: OceansState = { ...s, phase: 'play', turn: 0, score: [2, 3], decks: [['3S'], []], rows: [['4S'], ['5S']] };
    const after = applyAction(set, { type: 'deal' });
    expect(after.rows[0]).toEqual(['4S', '3S']);
    expect(after.results.at(-1)).toMatchObject({ winner: 1, end: 'out' });
    expect(after.phase).toBe('over');
    expect(after.winner).toBe(1);
    expect(after.score).toEqual([2, 4]);
  });

  it('equal rows with both decks empty: nobody wins the hand, and equal hands won is a draw', () => {
    const s = newOceansGame(3);
    const set: OceansState = { ...s, phase: 'play', turn: 0, score: [3, 3], decks: [['5H'], ['5D']], rows: [['4S'], ['4C']] };
    const after = applyAction(set, { type: 'deal' });
    // 4 5 v 4: ahead, so seat 1 deals its 5: equal again, and both are out.
    const done = applyAction(after, { type: 'deal' });
    expect(done.results.at(-1)).toMatchObject({ winner: null, end: 'bothOut' });
    expect(done.phase).toBe('over');
    expect(done.winner).toBeNull();
  });
});
