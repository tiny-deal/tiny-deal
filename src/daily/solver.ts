// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The daily moonshot's solver (docs/daily.md; native/moon.h), as the page's AIs and the scripts use it. It sees every
 * card. It says for certain whether you can still take every heart and the Q♠ whatever the other three do, and picks
 * the answer that makes that hardest. The same position always gets the same answer: there is no clock in it.
 */
import { FULL_DECK, type Card } from '../engine/cards';
import type { HeartsState } from '../engine/hearts';

interface Exports {
  readonly memory: WebAssembly.Memory;
  readonly input: () => number;
  readonly output: () => number;
  readonly begin: () => void;
  readonly forced: () => number;
  readonly keep: () => void;
  readonly answer: () => number;
  readonly effort: () => number;
  readonly limit: (positions: number) => void;
}

/** The solver numbers the cards as the deck lists them: S H D C, each from the 2 up. */
const INDEX: ReadonlyMap<Card, number> = new Map(FULL_DECK.map((c, i) => [c, i]));

type Standing = Pick<HeartsState, 'hands' | 'trick' | 'leader' | 'heartsBroken' | 'tricks'>;

export interface MoonSolver {
  /** Before asking `forced` or `keeping` about another deal: what they remember is one deal's. */
  begin(): void;
  /** Whether the moon is yours from here, whatever they do. */
  forced(s: Standing): boolean;
  /** Of the cards the seat to play may play, those that leave the moon forced. */
  keeping(s: Standing): Card[];
  /** The other three's answer: a card that ends the moon, or else the one that makes it hardest. */
  answer(s: Standing): Card;
  /** How many positions the last question took. */
  effort(): number;
  /** Look at this many positions at most: past it, the moon is taken as lost. */
  limit(positions: number): void;
}

export function moonSolver(program: WebAssembly.Module): MoonSolver {
  const x = new WebAssembly.Instance(program).exports as unknown as Exports;
  const input = new Uint8Array(x.memory.buffer, x.input(), 59);
  const output = new Uint8Array(x.memory.buffer, x.output(), 52);
  const set = (s: Standing) => {
    input.fill(4, 0, 52);
    s.hands.forEach((hand, seat) => hand.forEach((c) => (input[INDEX.get(c)!] = seat)));
    s.trick.forEach((p, i) => (input[52 + i] = INDEX.get(p.card)!));
    input.set([s.trick.length, s.trick[0]?.seat ?? s.leader, s.heartsBroken ? 1 : 0, s.tricks.length === 0 ? 1 : 0], 55);
  };
  return {
    begin: () => x.begin(),
    forced: (s) => (set(s), x.forced() !== 0),
    keeping: (s) => (set(s), x.keep(), FULL_DECK.filter((_, i) => output[i] === 2)),
    answer: (s) => (set(s), FULL_DECK[x.answer()]!),
    effort: () => x.effort(),
    limit: (n) => x.limit(n),
  };
}
