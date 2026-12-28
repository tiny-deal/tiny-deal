// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every game, by every house rule it declares (src/engine/houseRules.ts; ADR 0008), played at random to the end: the
 * record round-trips, every chair replays the same game, the server's replay accepts it, a save resumes, and the AI
 * at every level answers with a legal action. A game that gains a rule is covered here with nothing to add but, for a
 * new game, how it is played at random (`PLAY`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { levelOnBeat } from '../ai/onBeat';
import { bestFive, categoryOf, compareRows, FLUSH, isWild, PAIR, QUADS } from '../engine/poker';
import { callableSuits, canPass, euchreView, legalCards as euchreLegal, type EuchreState } from '../engine/euchre';
import { legalPlays, viewFor as whistView, type GameState } from '../engine/germanWhist';
import { HEARTS_HOUSE, heartsView, legalCards as heartsLegal, type HeartsState } from '../engine/hearts';
import { defaultOf, entryOf, entryToDeal, isRulesEntry, knowsRules, rulesInWords, settingsOf, UnknownRules, variants, withHouseRules, type HouseRules, type RuleSettings } from '../engine/houseRules';
import { legalCards as nnLegal, ninetyNineView, type NinetyNineState } from '../engine/ninetyNine';
import { legalActions as oceansLegal, oceansView, type OceansState } from '../engine/oceans';
import { legalBids, legalCards as ohShtLegal, ohShtView, type OhShtState } from '../engine/ohSht';
import { SUITS } from '../engine/cards';
import { mulberry32, shuffle, type Rng } from '../engine/rng';
import { rotateEuchre, rotateHearts, rotateNinetyNine, rotateOceans, rotateOhSht, rotateSchnapsen, rotateWhist } from '../engine/rotate';
import { legalCards as schnapsenLegal, schnapsenView, type SchnapsenState } from '../engine/schnapsen';
import { rotatedSpec, specAt, type GameSpec } from '../engine/spec';
import { HOUSE, specOfLog } from '../engine/specs';
import { GAME_KEYS, type GameKey } from '../rooms/protocol';
import { memoryRecordsStore, writeRecord } from '../rooms/records';
import { gameFolder } from '../gameFiles';
import { givesWay, rulesAsked } from './dealRules';
import { recordSoFar, replayable, seatedActions, SPECS } from './games';
import { gameFromLog } from './useRoomLink';

/* eslint-disable @typescript-eslint/no-explicit-any */
const any = <T>(xs: readonly T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)]!;

interface Player {
  /** A random legal action. */
  move(s: any, rng: Rng): any;
  rotate(s: any, by: number): any;
  /** The app's AI at a level, unclocked: its action from the view of the seat to move. */
  ai(s: any, level: 'easy' | 'medium' | 'hard', rng: Rng): any;
}

/** The games from before `npm run new-game`. One it made plays its own rules in its own test (checkTrickGame, src/testing/game.ts). */
const PLAY: Partial<Record<GameKey, Player>> = {
  'german-whist': {
    move: (s: GameState, rng) => ({ type: 'play', card: any(legalPlays(s, s.turn), rng) }),
    rotate: rotateWhist,
    ai: (s: GameState, level, rng) => ({ type: 'play', card: levelOnBeat.germanWhist(level, 40).chooseCard(whistView(s, s.turn), rng) }),
  },
  euchre: {
    move: (s: EuchreState, rng) =>
      s.phase === 'handOver'
        ? { type: 'next' }
        : s.phase === 'play'
          ? { type: 'play', card: any(euchreLegal(s, s.turn), rng) }
          : s.phase === 'discard'
            ? { type: 'discard', card: any(s.hands[s.turn], rng) }
            : canPass(s, s.turn)
              ? { type: 'pass' }
              : { type: 'call', suit: any(callableSuits(s), rng), alone: false },
    rotate: rotateEuchre,
    ai: (s: EuchreState, level, rng) => levelOnBeat.euchre(level, 40).act(euchreView(s, s.turn), rng),
  },
  'ninety-nine': {
    move: (s: NinetyNineState, rng) =>
      s.phase === 'handOver'
        ? { type: 'next' }
        : s.phase === 'bid'
          ? { type: 'bid', cards: shuffle(s.hands[s.turn], rng).slice(0, 3) }
          : s.phase === 'declare'
            ? any([{ type: 'decline' }, ...(['declare', 'reveal'] as const).map((declaration) => ({ type: 'offer', declaration, ...(s.rules.premium === 'calls' ? { trump: any(SUITS, rng) } : {}) }))], rng)
            : { type: 'play', card: any(nnLegal(s, s.turn), rng) },
    rotate: rotateNinetyNine,
    ai: (s: NinetyNineState, level, rng) => levelOnBeat.ninetyNine(level, 40).act(ninetyNineView(s, s.turn), rng),
  },
  hearts: {
    move: (s: HeartsState, rng) =>
      s.phase === 'handOver' ? { type: 'next' } : s.phase === 'pass' ? { type: 'pass', cards: shuffle(s.hands[s.turn], rng).slice(0, 3) } : { type: 'play', card: any(heartsLegal(s, s.turn), rng) },
    rotate: rotateHearts,
    ai: (s: HeartsState, level, rng) => levelOnBeat.hearts(level, 40).act(heartsView(s, s.turn), rng),
  },
  schnapsen: {
    move: (s: SchnapsenState, rng) => (s.phase === 'handOver' ? { type: 'next' } : { type: 'play', card: any(schnapsenLegal(s, s.turn), rng) }),
    rotate: rotateSchnapsen,
    ai: (s: SchnapsenState, level, rng) => levelOnBeat.schnapsen(level, 40).act(schnapsenView(s, s.turn), rng),
  },
  'oh-sht': {
    move: (s: OhShtState, rng) => (s.phase === 'handOver' ? { type: 'next' } : s.phase === 'bid' ? { type: 'bid', bid: any(legalBids(s, s.turn), rng) } : { type: 'play', card: any(ohShtLegal(s, s.turn), rng) }),
    rotate: rotateOhSht,
    ai: (s: OhShtState, level, rng) => levelOnBeat.ohSht(level, 40).act(ohShtView(s, s.turn), rng),
  },
  'oceans-eleven': {
    move: (s: OceansState, rng) => {
      const legal = oceansLegal(s, s.turn);
      return { type: legal.includes('concede') && rng() < 0.3 ? 'concede' : legal[0]! };
    },
    rotate: rotateOceans,
    ai: (s: OceansState, level, rng) => levelOnBeat.oceans(level, 40).act(oceansView(s, s.turn), rng),
  },
};

const CASES = GAME_KEYS.filter((key) => PLAY[key]).flatMap((key) => variants(HOUSE[key]).map((chosen) => [key, JSON.stringify(chosen), chosen] as const));

/** A whole game at random by `chosen`, as its log would be: every state on the way, and the end. */
function playOut(key: GameKey, chosen: RuleSettings, seed: number): { states: any[]; last: any } {
  // Any seat may deal first, the last of a bigger table's too.
  const entry = HOUSE[key] ? entryToDeal(HOUSE[key], chosen) : null;
  const spec = specAt(SPECS[key], specOfLog(key, entry ? [entry] : []).seats);
  let s = spec.newGame(seed, seed % spec.seats);
  if (entry) s = spec.apply(s, entry);
  const rng = mulberry32(seed);
  const states = [s];
  for (let i = 0; i < 4000 && s.phase !== 'over'; i++) {
    s = spec.apply(s, PLAY[key]!.move(s, rng));
    states.push(s);
  }
  return { states, last: s };
}

const ids = { hash: (x: string) => `h${x}` } as any;

describe('every game, by every house rule it declares', () => {
  it('leaves no game out', () => {
    for (const key of GAME_KEYS.filter((k) => !PLAY[k])) {
      const name = gameFolder(key);
      expect(readFileSync(new URL(`./${name}/${name}.test.ts`, import.meta.url), 'utf8')).toContain('checkTrickGame(');
    }
  });

  it.each(CASES)('%s %s: a random game round-trips, from every chair, on the server too', async (key, _name, chosen) => {
    const spec = SPECS[key];
    const house = HOUSE[key];
    for (const seed of [11, 12, 13, 29]) {
      const { states, last } = playOut(key, chosen, seed);
      expect(last.phase).toBe('over');
      const entry = house ? entryToDeal(house, chosen) : null;
      // `spec` reads any log; `there` is the one a table of this many holds its game by.
      const there = specOfLog(key, entry ? [entry] : []);
      expect(there.record(there.newGame(seed, seed % there.seats))).toEqual({ seed, dealer: seed % there.seats, actions: [] });
      const record = spec.record(last);
      expect(there.record(last)).toEqual(record);
      // An entry only when something isn't as usual, once, in front; the engine never sees it.
      expect(record.actions.filter(isRulesEntry)).toEqual(entry ? [entry] : []);
      if (entry) {
        expect(record.actions[0]).toEqual(entry);
        expect(last.actions.some(isRulesEntry)).toBe(false);
        expect(last.rules).toMatchObject(settingsOf(house, entry));
      }
      expect(spec.replay(JSON.parse(JSON.stringify(record)))).toEqual(last);
      expect(replayable(spec, record)?.state).toEqual(last);

      for (let me = 0; me < there.seats; me++) {
        const mine: GameSpec<any, any> = rotatedSpec(there, PLAY[key]!.rotate, me);
        const seen = record.actions.reduce((s, a) => mine.apply(s, a), mine.newGame(record.seed, record.dealer));
        expect(seen).toEqual(PLAY[key]!.rotate(last, me));
        expect(mine.record(seen)).toEqual(record);
      }

      const actions = seatedActions(spec, record);
      if (entry) expect(actions[0]).toEqual({ seat: record.dealer, action: entry });
      expect(gameFromLog(spec, record.seed, record.dealer, actions.map((a, index) => ({ index, ...a })))).toEqual(last);
      expect(recordSoFar(spec, last, 'medium')?.actions).toEqual(actions);
      const store = memoryRecordsStore();
      const seats = Array.from({ length: there.seats }, (_, i) => (i === 0 ? { kind: 'human' } : { kind: 'ai', difficulty: 'medium' }));
      const body = { id: `rules-${key}-${seed}`, game: key, seed: record.seed, dealer: record.dealer, seats, appVersion: 'test' };
      // As a real game is written: between hands, then whole.
      const between = states.find((s) => s.phase === 'handOver' && s.actions?.length > 0);
      if (between) await writeRecord(store, ids, 0, { ...body, actions: seatedActions(spec, spec.record(between)) });
      const wrote = await writeRecord(store, ids, 0, { ...body, actions });
      expect(wrote).toMatchObject({ complete: true, index: actions.length });
    }
  });

  it.each(CASES)('%s %s: the AI answers legally at every level', { timeout: 60_000 }, (key, _name, chosen) => {
    const { states } = playOut(key, chosen, 21);
    const live = states.filter((s) => s.phase !== 'handOver' && s.phase !== 'over');
    for (const level of ['easy', 'medium', 'hard'] as const)
      for (let i = 0; i < 6; i++) {
        const s = live[Math.floor((i / 6) * live.length)];
        const action = PLAY[key]!.ai(s, level, mulberry32(i));
        expect(() => SPECS[key].apply(s, action), `${level} at ${i}`).not.toThrow();
        expect(SPECS[key].apply(s, action)).toBeDefined();
      }
  });

  it('declares each rule whole: a default among at least two choices, plain values, a key of its own', () => {
    for (const house of Object.values(HOUSE)) {
      expect(new Set(house.rules.map((r) => r.key)).size).toBe(house.rules.length);
      for (const r of house.rules) {
        expect(r.key).not.toBe('version');
        expect(r.choices.length).toBeGreaterThan(1);
        for (const v of house.versions) expect(r.choices.filter((c) => c.value === defaultOf(r, v))).toHaveLength(1);
      }
    }
  });
});

describe('a log whose rules this build does not know', () => {
  const alien = [
    { type: 'rules', v: 9, set: {} },
    { type: 'rules', v: 1, set: { moonshine: true } },
    { type: 'rules', v: 1, set: { jack: 'sometimes' } },
    { type: 'rules', v: 1, set: { jack: true } },
    { type: 'rules', v: 1, set: {} },
    { type: 'rules', v: 1 },
    { type: 'rules', v: 1, set: { jack: false }, by: 'someone' },
  ];

  it.each(alien.map((e) => [JSON.stringify(e), e] as const))('%s is refused whole, never played as something else', async (_n, entry) => {
    const play = { type: 'pass', cards: [] };
    for (const key of GAME_KEYS) {
      expect(knowsRules(HOUSE[key], entry)).toBe(false);
      expect(replayable(SPECS[key], { seed: 1, dealer: 0, actions: [entry, play] })).toBeNull();
    }
    expect(() => SPECS.hearts.replay({ seed: 1, dealer: 0, actions: [entry] })).toThrow(UnknownRules);
    const seats = [{ kind: 'human' }, ...Array(3).fill({ kind: 'ai', difficulty: 'easy' })];
    await expect(writeRecord(memoryRecordsStore(), ids, 0, { id: 'alien-rules', game: 'hearts', seed: 1, dealer: 0, actions: [{ seat: 0, action: entry }], seats })).rejects.toMatchObject({ status: 400 });
  });

  it('takes rules only as the first word', () => {
    const entry = entryToDeal(HEARTS_HOUSE, { jack: false })!;
    const dealt = SPECS.hearts.apply(SPECS.hearts.newGame(1, 0), entry);
    expect(() => SPECS.hearts.apply(dealt, entry)).toThrow();
    const passed = SPECS.hearts.apply(SPECS.hearts.newGame(1, 0), { type: 'pass', cards: SPECS.hearts.newGame(1, 0).hands[1].slice(0, 3) });
    expect(() => SPECS.hearts.apply(passed, entry)).toThrow();
  });
});

describe('an unfinished game and an address that names rules', () => {
  const off = entryToDeal(HEARTS_HOUSE, { jack: false });
  const play = { type: 'pass', cards: [] };
  it('is resumed by its own rules, unless the address names others', () => {
    expect(givesWay([off, play], null, false)).toBe(false);
    expect(givesWay([play], off, false)).toBe(false);
    expect(givesWay([off, play], off, true)).toBe(false);
    expect(givesWay([play], off, true)).toBe(true);
    expect(givesWay([off, play], null, true)).toBe(true);
  });
  it('gives way when nothing of it was dealt', () => {
    expect(givesWay([], off, false)).toBe(true);
    expect(givesWay([], null, false)).toBe(false);
  });
});

describe('a rules version', () => {
  interface S { seed: number; dealer: number; actions: number[]; rules: RuleSettings; total: number }
  const base: GameSpec<S, number> = {
    seats: 2,
    newGame: (seed, dealer) => ({ seed, dealer, actions: [], rules: {}, total: 0 }),
    // Version 2 of this game counts double.
    apply: (s, a) => ({ ...s, actions: [...s.actions, a], total: s.total + a * (s.rules.version === 2 ? 2 : 1) }),
    replay: (r) => r.actions.reduce(base.apply, base.newGame(r.seed, r.dealer)),
    record: ({ seed, dealer, actions }) => ({ seed, dealer, actions }),
  };
  const house: HouseRules = { versions: [1, 2], rules: [] };
  const spec = withHouseRules(base, house, (seed, dealer, rules) => ({ ...base.newGame(seed, dealer), rules }), (s) => s.rules);

  it('deals new games by the newest, and still plays an old log by the old', () => {
    const entry = entryToDeal(house, {})!;
    expect(entry).toEqual({ type: 'rules', v: 2, set: {} });
    const now = spec.replay({ seed: 1, dealer: 0, actions: [entry as never, 3] });
    expect(now.total).toBe(6);
    expect(spec.record(now).actions).toEqual([entry, 3]);
    expect(spec.replay({ seed: 1, dealer: 0, actions: [3] }).total).toBe(3);
  });
});

describe('rules by address', () => {
  it('reads each rule by its key, each choice by its value or its label', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(rulesAsked(HEARTS_HOUSE.rules, 'jack:off,wild:none')).toEqual({ jack: false });
    expect(rulesAsked(HEARTS_HOUSE.rules, 'JACK:false')).toEqual({ jack: false });
    expect(rulesAsked(HOUSE['oceans-eleven']!.rules, 'jack:off,wild:none')).toEqual({ wild: 'none' });
    expect(warn).not.toHaveBeenCalled();
    expect(rulesAsked(HEARTS_HOUSE.rules, 'jack:maybe')).toEqual({});
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it('says them in words, and nothing for today’s', () => {
    expect(rulesInWords(HEARTS_HOUSE, entryOf(HEARTS_HOUSE, { jack: false }))).toEqual(['J♦ bonus: off']);
    expect(rulesInWords(HEARTS_HOUSE, { type: 'pass', cards: [] })).toEqual([]);
  });
});

describe('the two rules themselves', () => {
  it('Hearts with the J♦ off: it is a plain card, to the table and to the AI', () => {
    const { last } = playOut('hearts', { jack: false }, 5);
    for (const r of last.results) {
      expect(r.seats.every((x: any) => x.fromJack === 0)).toBe(true);
      expect([26, 78]).toContain(r.seats.reduce((n: number, x: any) => n + x.points, 0));
    }
  });

  it('Ninety-Nine’s premium bids: off, nobody is asked; calling trump, the bid that stands names it', () => {
    const settled = (s: any) => s.phase === 'play' && s.tricks.length === 0 && s.trick.length === 0;
    const off = playOut('ninety-nine', { premium: 'off' }, 5);
    expect(off.states.some((s) => s.phase === 'declare')).toBe(false);
    expect(off.last.results.every((r: any) => r.declarer === null && r.seats.every((x: any) => x.fromPremium === 0))).toBe(true);
    const calls = playOut('ninety-nine', { premium: 'calls' }, 5).states.filter(settled);
    expect(calls.some((s) => s.declarer !== null)).toBe(true);
    for (const s of calls) if (s.declarer !== null) expect(s.trump).toBe(s.offers.find((o: any) => o.seat === s.declarer).trump);
    const on = playOut('ninety-nine', {}, 5).states.filter(settled);
    for (const s of on) expect(s.trump).toBe(s.results.length === 0 ? null : (['D', 'S', 'H', 'C'] as const)[s.results.at(-1).made]);
  });

  it('Ocean’s Eleven with no wild cards: a two is a two, the lowest', () => {
    expect(isWild('2S', 'none')).toBe(false);
    expect(categoryOf(bestFive(['2S', '9H'])!.value)).toBe(PAIR);
    expect(compareRows(['2S'], ['3H'], 'none')).toBe(-1);
    expect(compareRows(['2S'], ['AH'])).toBe(0);
    expect(categoryOf(bestFive(['2S', '2H', '2D', '2C', '9H'], 'none')!.value)).toBe(QUADS);
    expect(categoryOf(bestFive(['2S', '4S', '6S', '8S', 'TS'], 'none')!.value)).toBe(FLUSH);
    // Every card is used once, the twos too.
    const row = ['2S', '3H', '2D', 'KC', '2C', 'AH', '5S'] as const;
    expect(bestFive(row, 'none')!.used.filter((c) => c[0] === '2')).toHaveLength(3);
  });
});
