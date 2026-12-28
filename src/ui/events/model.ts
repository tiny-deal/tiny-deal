// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What happened at the table, as events (docs/design.md → the log and line 2).
 *
 * A game is its seed, its first dealer and its actions (src/engine/spec.ts),
 * so its story is told by replaying them: each action, with the state before
 * and after it, is described as the events a player at seat 0 (you: every
 * table is held from your chair) could see. The log shows all of them, hand
 * by hand; line 2 shows the ones since you last acted.
 *
 * The auditor's limit (the owner, 2026-10-05: *"only for things the player
 * actually knows about"*): an event never says more than the table showed.
 * Your own private moves are marked `mine`; another seat's private move is
 * only a placeholder (`hidden`: *Lori passed*).
 *
 * This is a side feature bolted onto the game, so it must never be able to
 * take the game down (CLAUDE.md rule 9): a replay or a description that
 * throws is logged and the story stops there.
 */
import type { Card, Suit } from '../../engine/cards';
import { isRulesEntry } from '../../engine/houseRules';
import type { GameSpec } from '../../engine/spec';

/** A piece of an event's text: words, a card, a suit, or a seat's name. */
export type Part = string | { card: Card } | { suit: Suit } | { seat: number };

/**
 * How a chip reads: `mine` is something only you know (your pass, your bid,
 * your draw), set in italics; `hidden` is someone else's private move, shown
 * only as having happened; `result` is what a hand came to.
 */
export type Tone = 'mine' | 'hidden' | 'quiet' | 'result';

/** One thing that happened: who, and what. */
export interface Chip {
  seat?: number;
  parts: readonly Part[];
  tone?: Tone;
}

export interface TrickPlay {
  seat: number;
  card: Card;
}

/** `at` is the index of the action that made the event; a game's opening events are at −1. */
export type LogEvent =
  /** A hand begins: the log's section rule. `brief` is what line 2 may say while it is dealt: nothing the deal turns up. */
  | { kind: 'hand'; at: number; hand: number; parts: readonly Part[]; brief?: readonly Part[] }
  /** A phase within a hand: the pass, the bidding, the play. Quieter than a hand. */
  | { kind: 'phase'; at: number; hand: number; name: string; line2?: boolean }
  /** A chip. `line2` only: news worth saying as it happens that the log's table already shows. */
  | { kind: 'chip'; at: number; hand: number; chip: Chip; line2Only?: boolean }
  /** A card played to a trick still in progress. */
  | { kind: 'play'; at: number; hand: number; trick: number; seat: number; card: Card }
  /** A finished trick, in play order. `note` is what it was worth, where a game says so (+14); `brief`, line 2's, where the chips after it say the rest. */
  | { kind: 'trick'; at: number; hand: number; trick: number; leader: number; plays: readonly TrickPlay[]; winner: number; note?: readonly Part[]; brief?: readonly Part[] }
  /** What a hand came to. */
  | { kind: 'scored'; at: number; hand: number; chips: readonly Chip[] };

/** How one game is told. Seats are the table's as held from your chair: you are 0. */
export interface EventModel<S, A> {
  readonly seats: number;
  /** The events before any action: the first hand's heading. */
  opening(state: S): LogEvent[];
  /** The seat that took this action (a deal is the Dealer's). */
  actor(before: S, action: A, after: S): number;
  describe(before: S, action: A, after: S, at: number): LogEvent[];
}

/** A game's story so far: its events, and the actions you took (their indexes). */
export interface Story {
  readonly events: readonly LogEvent[];
  readonly mine: readonly number[];
  /** How many actions it covers. */
  readonly count: number;
}

export const EMPTY_STORY: Story = { events: [], mine: [], count: 0 };

interface Cache {
  engine: unknown;
  seed: number;
  dealer: number;
  last: string;
  state: unknown;
  story: Story;
}
const caches = new WeakMap<object, Cache>();

/**
 * The story of `current`, told from the start. Kept per model and extended
 * action by action as the game goes, so the whole game is replayed once, not
 * on every render.
 */
export function storyOf<S, A>(engine: GameSpec<S, A>, model: EventModel<S, A>, current: S): Story {
  try {
    const rec = engine.record(current);
    let c = caches.get(model);
    const n = c?.story.count ?? 0;
    const continues =
      c !== undefined && c.engine === engine && c.seed === rec.seed && c.dealer === rec.dealer && n <= rec.actions.length && (n === 0 || JSON.stringify(rec.actions[n - 1]) === c.last);
    if (!continues) {
      const start = engine.newGame(rec.seed, rec.dealer);
      c = { engine, seed: rec.seed, dealer: rec.dealer, last: '', state: start, story: { events: model.opening(start), mine: [], count: 0 } };
      caches.set(model, c);
    }
    const cache = c!;
    if (cache.story.count === rec.actions.length) return cache.story;
    let state = cache.state as S;
    const events = [...cache.story.events];
    const mine = [...cache.story.mine];
    let count = cache.story.count;
    for (let i = count; i < rec.actions.length; i++) {
      const action = rec.actions[i]!;
      const after = engine.apply(state, action);
      // House rules re-deal the untouched game (houseRules.ts): its opening is told again, by them.
      if (isRulesEntry(action)) {
        events.splice(0, events.length, ...model.opening(after));
        state = after;
        count = i + 1;
        continue;
      }
      if (model.actor(state, action, after) === 0) mine.push(i);
      events.push(...model.describe(state, action, after, i));
      state = after;
      count = i + 1;
    }
    cache.state = state;
    cache.last = JSON.stringify(rec.actions[count - 1]);
    cache.story = { events, mine, count };
    return cache.story;
  } catch (e) {
    console.error('tiny-deal: the log could not tell this game', e);
    return caches.get(model)?.story ?? EMPTY_STORY;
  }
}

/**
 * Line 2's events (docs/design.md): everything since your last action, your
 * action included, among the first `shown` actions (the table shows an
 * action only once its card has flown). Before you have acted, the whole
 * game so far.
 */
export function sinceYouActed(story: Story, shown: number): LogEvent[] {
  let from = -Infinity;
  for (let i = story.mine.length - 1; i >= 0; i--) {
    if (story.mine[i]! < shown) {
      from = story.mine[i]!;
      break;
    }
  }
  return story.events.filter((e) => e.at >= from && e.at < shown);
}

/**
 * The events as line 2 says them: one chip each, a finished trick collapsed
 * to its cards and who took it, a trick still in progress one chip a card.
 */
export function lineTwoChips(story: Story, shown: number): Chip[] {
  const window = sinceYouActed(story, shown);
  const finished = new Set(story.events.filter((e) => e.kind === 'trick' && e.at < shown).map((e) => (e.kind === 'trick' ? `${e.hand}:${e.trick}` : '')));
  const chips: Chip[] = [];
  for (const e of window) {
    switch (e.kind) {
      case 'hand':
        chips.push({ parts: e.parts, tone: 'quiet' });
        break;
      case 'phase':
        if (e.line2) chips.push({ parts: [e.name], tone: 'quiet' });
        break;
      case 'chip':
        chips.push(e.chip);
        break;
      case 'play':
        if (!finished.has(`${e.hand}:${e.trick}`)) chips.push({ seat: e.seat, parts: [{ card: e.card }] });
        break;
      case 'trick':
        {
          const note = e.brief ?? e.note ?? [];
          chips.push({ parts: [...e.plays.flatMap((p, i) => (i === 0 ? [{ card: p.card }] : [' ', { card: p.card }])), ' → ', { seat: e.winner }, ...(note.length ? [' ', ...note] : [])] });
        }
        break;
      case 'scored':
        chips.push(...e.chips);
        break;
    }
  }
  return chips;
}

/** A hand's points the way the scoreboard says them: +3, −10, +0. */
export function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '+0';
}

/**
 * Names as the log and line 2 write them: the first three letters (*Lor*),
 * *You* as is, and a name in full where two would shorten alike.
 */
export function shortNames(names: readonly string[]): string[] {
  // Three letters that spell a word read as the word (*Theresa* is not *The*): take a fourth.
  const cut = (n: string) => (n === 'You' ? n : WORDS.has(n.slice(0, 3).toLowerCase()) ? n.slice(0, 4) : n.slice(0, 3));
  return names.map((n, i) => (names.some((m, j) => j !== i && cut(m) === cut(n)) ? n : cut(n)));
}

const WORDS = new Set(['the', 'and', 'her', 'his', 'him', 'she', 'not', 'but', 'all', 'are', 'was', 'can', 'for', 'had', 'has', 'hey', 'one', 'our', 'out', 'who', 'won', 'you']);

/** A verb in the person its seat takes: *You take*, *Lori takes*. */
export function verb(seat: number, you: string, them: string): string {
  return seat === 0 ? you : them;
}
