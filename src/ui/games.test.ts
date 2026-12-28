// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The seam every game now shares: its record, its restore and its persist.
 *
 * The property that matters most here is the **record round-trip** — replaying
 * a game's record must give back the game it came from. Storage has always
 * relied on it; multiplayer will rely on it for every action that crosses the
 * wire (see docs/multiplayer.md), so it is worth asserting per game rather
 * than trusting that four engines happen to agree.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { callableSuits, canPass, legalCards as euchreLegal, type EuchreState } from '../engine/euchre';
import { legalPlays, other, replay, replayActions, toActions, toMoves, type GameState } from '../engine/germanWhist';
import { legalCards as heartsLegal, type HeartsState } from '../engine/hearts';
import { legalCards as nnLegal, type NinetyNineState } from '../engine/ninetyNine';
import { rotateEuchre, rotateHearts, rotateNinetyNine, rotateWhist } from '../engine/rotate';
import { dealerAtStart, firstDealer, type GameSpec } from '../engine/spec';
import {
  euchreSpec,
  recordSoFar,
  heartsSpec,
  ninetyNineSpec,
  persistSession,
  replayable,
  restoreSession,
  seatedActions,
  whistLegacySave,
  whistSpec,
  STORES,
  type Store,
  type TableSpec,
} from './games';

/** The tests touch localStorage; vitest runs in node, which has none. */
beforeEach(() => {
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
      clear: () => mem.clear(),
    },
  });
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { search: '', pathname: '/', href: 'http://localhost/' },
  });
});

// ---------------------------------------------------------------------------
// One driver per game: play forward by always taking the first legal action.
// ---------------------------------------------------------------------------

const drive = {
  whist: (g: GameState, n: number) => {
    let s = g;
    for (let i = 0; i < n && s.phase !== 'over'; i++) {
      const card = legalPlays(s, s.turn)[0];
      if (!card) break;
      s = whistSpec.apply(s, { type: 'play', card });
    }
    return s;
  },
  euchre: (g: EuchreState, n: number) => {
    let s = g;
    for (let i = 0; i < n && s.phase !== 'over'; i++) {
      if (s.phase === 'handOver') s = euchreSpec.apply(s, { type: 'next' });
      else if (s.phase === 'play') s = euchreSpec.apply(s, { type: 'play', card: euchreLegal(s, s.turn)[0]! });
      else if (s.phase === 'discard') s = euchreSpec.apply(s, { type: 'discard', card: s.hands[s.turn][0]! });
      // Stick the dealer: everyone having passed twice, the dealer must call.
      else if (canPass(s, s.turn)) s = euchreSpec.apply(s, { type: 'pass' });
      else s = euchreSpec.apply(s, { type: 'call', suit: callableSuits(s)[0]!, alone: false });
    }
    return s;
  },
  ninetyNine: (g: NinetyNineState, n: number) => {
    let s = g;
    for (let i = 0; i < n && s.phase !== 'over'; i++) {
      if (s.phase === 'handOver') s = ninetyNineSpec.apply(s, { type: 'next' });
      else if (s.phase === 'bid') s = ninetyNineSpec.apply(s, { type: 'bid', cards: s.hands[s.turn].slice(0, 3) });
      else if (s.phase === 'declare') s = ninetyNineSpec.apply(s, { type: 'decline' });
      else s = ninetyNineSpec.apply(s, { type: 'play', card: nnLegal(s, s.turn)[0]! });
    }
    return s;
  },
  hearts: (g: HeartsState, n: number) => {
    let s = g;
    for (let i = 0; i < n && s.phase !== 'over'; i++) {
      if (s.phase === 'handOver') s = heartsSpec.apply(s, { type: 'next' });
      else if (s.phase === 'pass') s = heartsSpec.apply(s, { type: 'pass', cards: s.hands[s.turn].slice(0, 3) });
      else s = heartsSpec.apply(s, { type: 'play', card: heartsLegal(s, s.turn)[0]! });
    }
    return s;
  },
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = [name: string, spec: GameSpec<any, any>, play: (g: any, n: number) => any, seats: number, store: Store<any>];
const GAMES: Row[] = [
  ['German Whist', whistSpec, drive.whist, 2, STORES['german-whist']],
  ['Euchre', euchreSpec, drive.euchre, 4, STORES.euchre],
  ['Ninety-Nine', ninetyNineSpec, drive.ninetyNine, 3, STORES['ninety-nine']],
  ['Hearts', heartsSpec, drive.hearts, 4, STORES.hearts],
];
/* eslint-enable @typescript-eslint/no-explicit-any */

describe('every game agrees on its record', () => {
  it.each(GAMES)('%s replays to the state it recorded', (_name, spec, play) => {
    const start = spec.newGame(4242, firstDealer(spec.seats));
    for (const steps of [0, 1, 7, 30, 120]) {
      const played = play(start, steps);
      const record = spec.record(played);
      expect(spec.replay(record)).toEqual(played);
    }
  });

  it.each(GAMES)('%s records the dealer it started with, not the current one', (_name, spec, play) => {
    const opener = firstDealer(spec.seats);
    const start = spec.newGame(99, opener);
    // Far enough in to have turned the deal over at least once.
    for (const steps of [0, 60, 200]) {
      expect(spec.record(play(start, steps)).dealer).toBe(opener);
    }
  });

  it.each(GAMES)('%s has the right number of seats', (_name, spec, _play, seats) => {
    expect(spec.seats).toBe(seats);
  });
});

/* eslint-disable @typescript-eslint/no-explicit-any */
type Dealt = [name: string, spec: TableSpec<any, any>, play: (g: any, n: number) => any, rotate: (s: any, by: number) => any];
const DEALT: Dealt[] = [
  ['German Whist', whistSpec, drive.whist, rotateWhist],
  ['Euchre', euchreSpec, drive.euchre, rotateEuchre],
  ['Ninety-Nine', ninetyNineSpec, drive.ninetyNine, rotateNinetyNine],
  ['Hearts', heartsSpec, drive.hearts, rotateHearts],
];
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Play forward until `stop` holds, one step at a time. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function until(state: any, play: (g: any, n: number) => any, stop: (g: any) => boolean, limit = 2000) {
  let s = state;
  for (let i = 0; i < limit && !stop(s); i++) s = play(s, 1);
  return s;
}

describe('who deals, and who won', () => {
  it.each(DEALT.filter(([name]) => name !== 'German Whist'))('%s: between hands, the next dealer is the one the next hand is dealt by', (_name, spec, play) => {
    let s = spec.newGame(31, firstDealer(spec.seats));
    let hands = 0;
    for (let i = 0; i < 4000 && s.phase !== 'over'; i++) {
      if (s.phase === 'handOver') {
        const next = spec.nextDealer(s);
        expect(next).toBe((spec.dealer(s) + 1) % spec.seats);
        expect(spec.apply(s, { type: 'next' }).dealer).toBe(next);
        hands++;
      } else {
        expect(spec.nextDealer(s)).toBeNull();
      }
      s = play(s, 1);
    }
    expect(hands).toBeGreaterThan(0);
    expect(spec.nextDealer(s)).toBeNull();
  });

  it('German Whist deals once: there is never a next dealer', () => {
    let s = whistSpec.newGame(8, 1);
    expect(whistSpec.dealer(s)).toBe(1);
    for (let i = 0; i < 26; i++) {
      expect(whistSpec.nextDealer(s)).toBeNull();
      s = drive.whist(s, 1);
    }
    expect(whistSpec.dealer(s)).toBe(1);
  });

  it.each(DEALT)('%s: the dealer is the one the record would deal the hand from', (_name, spec, play) => {
    const s = spec.newGame(12, firstDealer(spec.seats));
    expect(spec.dealer(s)).toBe(spec.record(s).dealer);
    const later = play(s, 3000);
    expect(later.phase).toBe('over');
    // The last hand's dealer: the first, moved on once per hand after it.
    const hands = 'handIndex' in later ? (later.handIndex as number) : 0;
    expect(spec.dealer(later)).toBe((firstDealer(spec.seats) + hands) % spec.seats);
  });

  it.each(DEALT)('%s: nobody has won until the game is over', (_name, spec, play) => {
    const s = until(spec.newGame(5, firstDealer(spec.seats)), play, (g) => g.phase === 'over');
    expect(s.phase).toBe('over');
    const before = until(spec.newGame(5, firstDealer(spec.seats)), play, (g) => g.phase === 'over' || spec.record(g).actions.length > 20);
    expect(spec.winners(before)).toEqual([]);
    expect(spec.winners(s).length).toBeGreaterThan(0);
  });

  it('German Whist: the engine names a winner at seven, but the game is won when it is over', () => {
    const decided = until(whistSpec.newGame(77, 1), drive.whist, (g) => g.winner !== null);
    expect(decided.phase).not.toBe('over');
    expect(whistSpec.winners(decided)).toEqual([]);
    const over = drive.whist(decided, 100);
    expect(whistSpec.winners(over)).toEqual([over.winner]);
  });

  it('Euchre: a team wins, so both its seats do', () => {
    const over = drive.euchre(euchreSpec.newGame(3, 3), 5000);
    expect(euchreSpec.winners({ ...over, winner: 0 })).toEqual([0, 2]);
    expect(euchreSpec.winners({ ...over, winner: 1 })).toEqual([1, 3]);
  });

  it('Ninety-Nine: the winner, alone', () => {
    const over = drive.ninetyNine(ninetyNineSpec.newGame(9, 2), 5000);
    expect(ninetyNineSpec.winners(over)).toEqual([over.winner]);
  });

  it('Hearts: the lowest score wins, and a tie is shared', () => {
    const over = drive.hearts(heartsSpec.newGame(7, 3), 5000);
    expect(heartsSpec.winners(over)).toContain(over.winner);
    expect(heartsSpec.winners({ ...over, score: [40, 101, 40, 70] })).toEqual([0, 2]);
    expect(heartsSpec.winners({ ...over, score: [40, 101, 39, 70] })).toEqual([2]);
    expect(heartsSpec.winners({ ...over, phase: 'handOver', score: [40, 101, 39, 70] })).toEqual([]);
  });

  it.each(DEALT)('%s: from any chair, turning the seats back gives the real table’s answer', (_name, spec, play, rotate) => {
    const n = spec.seats;
    const real = [spec.newGame(21, firstDealer(n))];
    let s = real[0];
    for (let i = 0; i < 4000 && s.phase !== 'over'; i++) {
      s = play(s, 1);
      if (s.phase === 'handOver' || s.phase === 'over') real.push(s);
    }
    for (const state of real) {
      for (let me = 0; me < n; me++) {
        const mine = rotate(state, me);
        const back = (local: number) => (local + me) % n;
        expect(back(spec.dealer(mine))).toBe(spec.dealer(state));
        const next = spec.nextDealer(mine);
        expect(next === null ? null : back(next)).toBe(spec.nextDealer(state));
        expect(spec.winners(mine).map(back).sort()).toEqual([...spec.winners(state)].sort());
      }
    }
  });
});

describe('seatedActions', () => {
  it.each(GAMES)('%s: pairs a finished game’s actions with the seat that made each one', (_name, spec, play, seats) => {
    const start = spec.newGame(4242, firstDealer(spec.seats));
    const played = play(start, 3000);
    const record = spec.record(played);
    const pairs = seatedActions(spec, record);
    expect(pairs).toHaveLength(record.actions.length);
    expect(pairs.map((p) => p.action)).toEqual([...record.actions]);
    expect(pairs.every((p) => p.seat >= 0 && p.seat < seats)).toBe(true);
  });
});

describe('recordSoFar', () => {
  it.each(DEALT)('%s: undefined mid-hand', (_name, spec, play) => {
    const start = spec.newGame(4242, firstDealer(spec.seats));
    expect(recordSoFar(spec, start, 'medium')).toBeUndefined();
    const midway = play(start, 3);
    if (midway.phase !== 'over' && midway.phase !== 'handOver') expect(recordSoFar(spec, midway, 'medium')).toBeUndefined();
  });

  it.each(DEALT)('%s: the game so far, between hands (records.md rule 6)', (_name, spec, play) => {
    const between = until(spec.newGame(4242, firstDealer(spec.seats)), play, (g) => g.phase === 'handOver' || g.phase === 'over');
    const rec = recordSoFar(spec, between, 'medium');
    expect(rec).toBeDefined();
    expect(rec!.actions.length).toBeGreaterThan(0);
  });

  it.each(DEALT)('%s: a real record, once it is', (_name, spec, play) => {
    const over = until(spec.newGame(4242, firstDealer(spec.seats)), play, (g) => g.phase === 'over');
    const rec = recordSoFar(spec, over, 'hard');
    expect(rec).toBeDefined();
    expect(rec!.difficulty).toBe('hard');
    expect(rec!.seats).toBe(spec.seats);
    expect(rec!.actions.length).toBeGreaterThan(0);
  });

  it('never throws: a broken record survives to report nothing, not a crash', () => {
    const broken: TableSpec<{ phase: string; turn: number }, unknown> = {
      seats: 2,
      newGame: () => {
        throw new Error('boom');
      },
      apply: (s) => s,
      replay: () => {
        throw new Error('boom');
      },
      record: () => ({ seed: 1, dealer: 0, actions: [] }),
      dealer: () => 0,
      nextDealer: () => null,
      winners: () => [],
      scores: () => [0, 0],
    };
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(recordSoFar(broken, { phase: 'over', turn: 0 }, 'medium')).toBeUndefined();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('dealing rotation', () => {
  it('puts the first deal on the seat to your right', () => {
    expect(firstDealer(2)).toBe(1);
    expect(firstDealer(3)).toBe(2);
    expect(firstDealer(4)).toBe(3);
  });

  it('walks the dealer back however many hands have been played', () => {
    // What the three hand-written initialDealer() helpers used to do.
    for (const seats of [3, 4]) {
      for (let start = 0; start < seats; start++) {
        for (let hand = 0; hand < 9; hand++) {
          const now = (start + hand) % seats;
          expect(dealerAtStart(now, hand, seats)).toBe(start);
        }
      }
    }
  });
});

describe('German Whist as an action list', () => {
  it('wraps and unwraps its moves', () => {
    const moves = legalPlays(whistSpec.newGame(3, 1), 0).slice(0, 1);
    expect(toMoves(toActions(moves))).toEqual(moves);
    expect(toActions(['AS'])).toEqual([{ type: 'play', card: 'AS' }]);
  });

  it('replays the same way through actions as through bare moves', () => {
    const played = drive.whist(whistSpec.newGame(77, 1), 15);
    expect(replayActions(77, 0, toActions(played.moves))).toEqual(replay(77, 0, played.moves));
    expect(replay(77, 0, played.moves)).toEqual(played);
  });

  it('records the dealer, though the engine stores the leader', () => {
    const g = whistSpec.newGame(5, 1);
    expect(g.firstLeader).toBe(other(1));
    expect(whistSpec.record(g).dealer).toBe(1);
  });
});

describe('restoring a session', () => {
  it.each(GAMES)('%s: a fresh game when nothing is stored', (_name, spec, _play, _seats, store) => {
    const s = restoreSession(spec, store);
    expect(s.difficulty).toBe('medium');
    expect(spec.record(s.game).actions).toHaveLength(0);
  });

  it('comes back to the game it saved', () => {
    const played = drive.hearts(heartsSpec.newGame(21, 3), 40);
    persistSession(heartsSpec, STORES.hearts, played, 'hard', [1, 2, 3, 4]);
    const back = restoreSession(heartsSpec, STORES.hearts);
    expect(back.game).toEqual(played);
    expect(back.difficulty).toBe('hard');
    expect(back.tally).toEqual([1, 2, 3, 4]);
  });

  it('starts fresh rather than guessing when a save no longer replays', () => {
    STORES.hearts.save({ seed: 1, dealer: 3, actions: [{ type: 'play', card: 'AS' }], difficulty: 'easy', tally: [0, 0, 0, 0] });
    const back = restoreSession(heartsSpec, STORES.hearts);
    expect(heartsSpec.record(back.game).actions).toHaveLength(0);
    expect(back.difficulty).toBe('medium');
  });

  it('prefers the deal named in the URL over anything saved', () => {
    const played = drive.hearts(heartsSpec.newGame(21, 3), 20);
    persistSession(heartsSpec, STORES.hearts, played, 'hard', [9, 9, 9, 9]);
    (globalThis as { location: { search: string } }).location.search = '?seed=1234';
    const back = restoreSession(heartsSpec, STORES.hearts);
    expect(heartsSpec.record(back.game).seed).toBe(1234);
    expect(back.tally).toEqual([0, 0, 0, 0]);
  });
});

describe('a save from before a rule change (replayable)', () => {
  it('keeps all of a save that still replays', () => {
    const played = drive.hearts(heartsSpec.newGame(21, 3), 40);
    const rec = heartsSpec.record(played);
    const kept = replayable(heartsSpec, rec)!;
    expect(kept.actions).toHaveLength(rec.actions.length);
    expect(kept.state).toEqual(played);
  });

  it('keeps the longest start that still replays, when a later move no longer does', () => {
    const played = drive.hearts(heartsSpec.newGame(21, 3), 40);
    const rec = heartsSpec.record(played);
    const broken = { ...rec, actions: [...rec.actions, { type: 'play', card: 'ZZ' } as never, ...rec.actions.slice(0, 3)] };
    const kept = replayable(heartsSpec, broken)!;
    expect(kept.actions).toEqual(rec.actions);
    expect(kept.state).toEqual(played);
  });
});

describe('the German Whist save that predates the shared shape', () => {
  it('is read once, so a game in progress survives', () => {
    const played = drive.whist(whistSpec.newGame(808, 1), 9);
    localStorage.setItem(
      'whimsy-whist:session:v1',
      JSON.stringify({ seed: 808, firstLeader: 0, moves: played.moves, difficulty: 'hard', tally: [3, 1] }),
    );
    const back = restoreSession(whistSpec, STORES['german-whist'], whistLegacySave);
    expect(back.game).toEqual(played);
  });

  it('is ignored when it is not the shape it claims', () => {
    localStorage.setItem('whimsy-whist:session:v1', JSON.stringify({ seed: 1, firstLeader: 0, moves: ['nope'] }));
    expect(whistLegacySave()).toBeNull();
    localStorage.setItem('whimsy-whist:session:v1', 'not json at all');
    expect(whistLegacySave()).toBeNull();
  });
});

describe('a room log that runs past the end of the game', () => {
  it('loads as the finished game, not as a crash on every reload (Hearts went to four hands mid-game)', async () => {
    const { gameFromLog } = await import('./useRoomLink');
    const over = drive.hearts(heartsSpec.newGame(7, 3), 5000);
    expect(over.phase).toBe('over');
    const rec = heartsSpec.record(over);
    // What a game begun under the old ten-hand rule leaves behind: more after the end.
    const log = [...rec.actions, { type: 'next' }, { type: 'pass', cards: [] }].map((action, index) => ({ index, seat: 0, action }));
    const back = gameFromLog(heartsSpec, rec.seed, rec.dealer, log);
    expect(back.phase).toBe('over');
    expect(back.score).toEqual(over.score);
  });
});
