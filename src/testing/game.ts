// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The checks every game must pass, whatever its rules, once for all of them: its rotation, its record, its views, its
 * story and its AI. `checkTrickGame` is the whole set, and what a game made by `npm run new-game` calls from its one
 * test file; the older games call the parts they share. Only tests import this.
 */
import { describe, expect, it } from 'vitest';
import { isCard, type Card } from '../engine/cards';
import { entryToDeal, variants, type RuleSettings } from '../engine/houseRules';
import { mulberry32, type Rng } from '../engine/rng';
import { seatFrom } from '../engine/rotate';
import { firstDealer, rotatedSpec, specAt, type GameSpec } from '../engine/spec';
import { levelPlayer, randomPlayer, type GameAi } from '../ai/engine/gameAi';
import type { KnobValues } from '../ai/engine/knobs';
import { APP_LEVEL_KEYS, MAX_ACTIONS } from '../rooms/protocol';
import { storyOf, type EventModel } from '../ui/events/model';

/* eslint-disable @typescript-eslint/no-explicit-any */

/** A new game by `chosen` house rules, as its log would open it. */
export function dealt<S>(spec: GameSpec<S, any>, seed: number, chosen: RuleSettings = {}): S {
  const start = spec.newGame(seed, firstDealer(spec.seats));
  const entry = spec.house ? entryToDeal(spec.house, chosen) : null;
  return entry ? spec.apply(start, entry) : start;
}

/** Every state of a whole game, from `start` on. */
export function history<S>(start: S, step: (s: S, rng: Rng) => S | null, seed: number, cap = 400): S[] {
  const rng = mulberry32(seed);
  const out = [start];
  let s: S | null = start;
  while (out.length < cap && (s = step(s, rng)) !== null) out.push(s);
  return out;
}

/** Every state of a game played `n` actions in, each chosen by `step`. */
export function playOut(spec: GameSpec<any, any>, step: (s: any) => any, n: number, seed = 4242): any[] {
  const states = [spec.newGame(seed, firstDealer(spec.seats))];
  for (let i = 0; i < n; i++) {
    const s = states[states.length - 1];
    if (s.phase === 'over') break;
    states.push(spec.apply(s, step(s)));
  }
  return states;
}

// ---------------------------------------------------------------------------
// Rotation (src/engine/rotate.ts): a relabelling of the seats and nothing else
// ---------------------------------------------------------------------------

export interface RotationRow {
  name: string;
  /** How many sit; read off each state where a game seats a range. */
  seats: number | ((s: any) => number);
  rotate: (s: any, by: number) => any;
  states: any[];
  /** Every field of the state: one the engine grows fails here until its rotation says whether it carries a seat. */
  keys: string[];
  legal: (s: any, seat: any) => unknown;
  /** Per-seat facts that must follow the seat round the table. */
  seatFacts: (s: any, seat: number) => unknown;
}

export function checkRotation({ name, seats: at, rotate, states, keys, legal, seatFacts }: RotationRow): void {
  const seatsIn = (s: any) => (typeof at === 'number' ? at : at(s));
  describe(`${name} rotation`, () => {
    it('is played on whole games, over several hands', () => {
      expect(states.length).toBeGreaterThan(100);
    });

    it('names every field of the state', () => {
      for (const s of states) expect(Object.keys(s).sort()).toEqual([...keys].sort());
    });

    it('moves each seat, and everything it holds, round the table', () => {
      for (const s of states) {
        const seats = seatsIn(s);
        for (let by = 1; by < seats; by++) {
          const r = rotate(s, by);
          expect(Object.keys(r).sort()).toEqual(Object.keys(s).sort());
          for (let seat = 0; seat < seats; seat++) {
            const local = seatFrom(seat, by, seats);
            expect(seatFacts(r, local)).toEqual(seatFacts(s, seat));
            expect(legal(r, local)).toEqual(legal(s, seat));
          }
        }
      }
    });

    it('turns back to exactly the state it came from', () => {
      for (const s of states) {
        const seats = seatsIn(s);
        for (let by = 0; by < seats; by++) expect(rotate(rotate(s, by), seats - by)).toEqual(s);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// The story (src/ui/events/model.ts): it covers every action, told a move at a time or at once
// ---------------------------------------------------------------------------

export function checkStory({ name, spec, model, step }: { name: string; spec: GameSpec<any, any>; model: EventModel<any, any>; step: (s: any) => any }): void {
  describe(`${name} tells its story`, () => {
    it('every card played, every trick, every hand scored', () => {
      const states = playOut(spec, step, 2000);
      const end = states[states.length - 1];
      const story = storyOf(spec, model, end);
      expect(story.count).toBe(spec.record(end).actions.length);
      const plays = story.events.filter((e) => e.kind === 'play').length;
      const playActions = spec.record(end).actions.filter((a: { type: string }) => a.type === 'play').length;
      expect(plays).toBe(playActions);
      const tricks = story.events.filter((e) => e.kind === 'trick');
      expect(tricks.length).toBeGreaterThan(0);
      for (const t of tricks) if (t.kind === 'trick') expect(t.plays.length).toBeGreaterThanOrEqual(2);
      if ('results' in end) expect(story.events.filter((e) => e.kind === 'scored').length).toBe(end.results.length);
      expect(story.events.filter((e) => e.kind === 'hand').length).toBeGreaterThan(0);
    });

    it('told a move at a time, the same story as told at once', () => {
      const states = playOut(spec, step, 400);
      // A fresh engine each, so neither story is the other's cache.
      const stepwise = { ...spec };
      let last = storyOf(stepwise, model, states[0]);
      for (const s of states.slice(1)) last = storyOf(stepwise, model, s);
      const atOnce = storyOf({ ...spec }, model, states[states.length - 1]);
      expect(last.events).toEqual(atOnce.events);
      expect(last.mine).toEqual(atOnce.mine);
    });
  });
}

// ---------------------------------------------------------------------------
// The whole set, for a game with a GameAi
// ---------------------------------------------------------------------------

export interface TrickGameChecks<State, View, Action, K extends KnobValues> {
  name: string;
  ai: GameAi<State, View, Action, K>;
  rotate(state: State, by: number): State;
  events: EventModel<State, Action>;
  keys: string[];
  seatFacts(state: State, seat: number): unknown;
}

/** The cards named anywhere in a value. */
function cardsIn(value: unknown, out = new Set<Card>()): Set<Card> {
  if (typeof value === 'string') {
    if (isCard(value)) out.add(value);
  } else if (Array.isArray(value)) value.forEach((v) => cardsIn(v, out));
  else if (value !== null && typeof value === 'object') Object.values(value).forEach((v) => cardsIn(v, out));
  return out;
}

export function checkTrickGame<
  State extends { phase: string; turn: number; hands: readonly (readonly Card[])[] },
  View extends { unseen: readonly Card[] },
  Action extends { type: string },
  K extends KnobValues,
>({ name, ai, rotate, events, keys, seatFacts }: TrickGameChecks<State, View, Action, K>): void {
  const { spec } = ai;
  const next = { type: 'next' } as Action;
  const random = randomPlayer(ai);
  const move = (s: State, rng: Rng): Action => (s.phase === 'handOver' ? next : random.act(ai.view(s, s.turn), rng));
  // Each house rule is played too: the defaults on every seed, each other choice on one.
  const games = [...[1, 42, 2024, 777].map((seed) => [seed, {}] as const), ...variants(spec.house).slice(1).map((chosen, i) => [100 + i, chosen] as const)];
  const states = games.flatMap(([seed, chosen]) => history(dealt(spec, seed, chosen), (s: State, rng) => (s.phase === 'over' ? null : spec.apply(s, move(s, rng))), seed));

  checkRotation({ name, seats: (s: State) => s.hands.length, rotate, states, keys, legal: (s: State, seat) => (s.turn === seat ? ai.legal(ai.view(s, seat)) : []), seatFacts });
  checkStory({ name, spec, model: events, step: (s: State) => (s.phase === 'handOver' ? next : ai.legal(ai.view(s, s.turn))[0]!) });

  describe(`${name} holds the platform's promises`, () => {
    it('a record replays to the game it came from, and names the first Dealer', () => {
      for (const s of states.filter((_, i) => i % 7 === 0)) {
        const record = spec.record(s);
        expect(record.dealer).toBe(firstDealer(spec.seats));
        expect(spec.replay(record)).toEqual(s);
      }
    });

    it('played from any chair is the real table, across deals', () => {
      // A game deep in, and one at each size the game seats.
      const lasts = [states[Math.min(states.length - 1, 399)]!, ...new Map(states.map((s) => [s.hands.length, s])).values()];
      for (const last of lasts) {
        const table = specAt(spec, last.hands.length);
        const record = table.record(last);
        for (let me = 0; me < last.hands.length; me++) {
          const mine = rotatedSpec(table, rotate, me);
          const s = record.actions.reduce((g, a) => mine.apply(g, a), mine.newGame(record.seed, record.dealer));
          expect(s).toEqual(rotate(last, me));
          expect(mine.record(s)).toEqual(record);
        }
      }
    });

    it('refuses what is not legal, and accepts all that is', () => {
      for (const s of states.filter((x, i) => i % 11 === 0 && x.phase !== 'over')) {
        if (s.phase === 'handOver') continue;
        for (const a of ai.legal(ai.view(s, s.turn))) expect(() => spec.apply(s, a)).not.toThrow();
        expect(() => spec.apply(s, next)).toThrow();
      }
    });

    it('a view names no card another hand holds, but among the unseen', () => {
      for (const s of states.filter((_, i) => i % 5 === 0))
        for (let seat = 0; seat < s.hands.length; seat++) {
          const { unseen, ...rest } = ai.view(s, seat);
          const told = cardsIn(rest);
          for (const [other, hand] of s.hands.entries()) {
            if (other === seat) continue;
            for (const c of hand) expect([c, told.has(c), unseen.includes(c)]).toEqual([c, false, true]);
          }
        }
    });

    it('somebody wins, on the scores the scoreboard shows, in a game a record can hold', () => {
      const wholes = variants(spec.house).map((chosen) => history(dealt(spec, 42, chosen), (s: State, rng) => (s.phase === 'over' ? null : spec.apply(s, move(s, rng))), 42, MAX_ACTIONS));
      for (const whole of wholes) expect(whole[whole.length - 1]!.phase).toBe('over');
      for (const s of [...states, ...wholes.flat()].filter((x) => x.phase === 'over')) {
        const winners = spec.winners(s);
        expect(winners.length).toBeGreaterThan(0);
        expect(spec.scores(s)).toHaveLength(s.hands.length);
        expect(spec.nextDealer(s)).toBeNull();
        expect(spec.record(s).actions.length).toBeLessThan(MAX_ACTIONS);
      }
    });

    it.each(APP_LEVEL_KEYS)('%s plays a whole hand, legally, from every seat', (level) => {
      const player = levelPlayer(ai, level);
      const rng = mulberry32(5);
      for (const chosen of variants(spec.house)) {
        let s = dealt(spec, 5, chosen);
        while (s.phase !== 'handOver' && s.phase !== 'over') s = spec.apply(s, player.act(ai.view(s, s.turn), rng));
      }
    }, 60_000);
  });
}
