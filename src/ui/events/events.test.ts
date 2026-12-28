// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The story every game tells (events/model.ts): it covers every action, it
 * never says more than the table showed (the auditor's limit), it tells the
 * same story built up a move at a time as all at once, and it is told from
 * your chair in a room.
 */
import { describe, expect, it } from 'vitest';
import { isCard, type Card } from '../../engine/cards';
import { callableSuits, canPass, legalCards as euchreLegal, type EuchreState } from '../../engine/euchre';
import { legalPlays, type GameState } from '../../engine/germanWhist';
import { legalCards as heartsLegal, type HeartsState } from '../../engine/hearts';
import { legalCards as nnLegal, type NinetyNineState } from '../../engine/ninetyNine';
import { legalBids as osBids, legalCards as osLegal, type OhShtState } from '../../engine/ohSht';
import { rotateHearts } from '../../engine/rotate';
import { legalCards as snLegal, type SchnapsenState } from '../../engine/schnapsen';
import { rotatedSpec, type GameSpec } from '../../engine/spec';
import { checkStory, playOut as play } from '../../testing/game';
import { euchreSpec, heartsSpec, ninetyNineSpec, ohShtSpec, schnapsenSpec, whistSpec } from '../games';
import { euchreEvents } from './euchre';
import { heartsEvents } from './hearts';
import { lineTwoChips, shortNames, storyOf, type EventModel, type LogEvent, type Part } from './model';
import { ninetyNineEvents } from './ninetyNine';
import { ohShtEvents } from './ohSht';
import { schnapsenEvents } from './schnapsen';
import { whistEvents } from './whist';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Step = (s: any) => any;
const steps: Record<string, Step> = {
  whist: (s: GameState) => ({ type: 'play', card: legalPlays(s, s.turn)[0]! }),
  euchre: (s: EuchreState) =>
    s.phase === 'handOver'
      ? { type: 'next' }
      : s.phase === 'play'
        ? { type: 'play', card: euchreLegal(s, s.turn)[0]! }
        : s.phase === 'discard'
          ? { type: 'discard', card: s.hands[s.turn][0]! }
          : canPass(s, s.turn)
            ? { type: 'pass' }
            : { type: 'call', suit: callableSuits(s)[0]!, alone: false },
  ninetyNine: (s: NinetyNineState) =>
    s.phase === 'handOver'
      ? { type: 'next' }
      : s.phase === 'bid'
        ? { type: 'bid', cards: s.hands[s.turn].slice(0, 3) }
        : s.phase === 'declare'
          ? s.turn === 1
            ? { type: 'offer', declaration: 'declare', trump: 'S' }
            : { type: 'decline' }
          : { type: 'play', card: nnLegal(s, s.turn)[0]! },
  hearts: (s: HeartsState) =>
    s.phase === 'handOver' ? { type: 'next' } : s.phase === 'pass' ? { type: 'pass', cards: s.hands[s.turn].slice(0, 3) } : { type: 'play', card: heartsLegal(s, s.turn)[0]! },
  schnapsen: (s: SchnapsenState) => (s.phase === 'handOver' ? { type: 'next' } : { type: 'play', card: snLegal(s, s.turn)[0]! }),
  ohSht: (s: OhShtState) => (s.phase === 'handOver' ? { type: 'next' } : s.phase === 'bid' ? { type: 'bid', bid: osBids(s, s.turn)[0]! } : { type: 'play', card: osLegal(s, s.turn)[0]! }),
};

const GAMES: [string, GameSpec<any, any>, EventModel<any, any>, Step][] = [
  ['German Whist', whistSpec, whistEvents, steps.whist!],
  ['Euchre', euchreSpec, euchreEvents, steps.euchre!],
  ['Ninety-Nine', ninetyNineSpec, ninetyNineEvents, steps.ninetyNine!],
  ['Hearts', heartsSpec, heartsEvents, steps.hearts!],
  ['Schnapsen', schnapsenSpec, schnapsenEvents, steps.schnapsen!],
  ['Oh Sh*t', ohShtSpec, ohShtEvents, steps.ohSht!],
];
/* eslint-enable @typescript-eslint/no-explicit-any */

const cardsIn = (parts: readonly Part[]): Card[] => parts.flatMap((p) => (typeof p === 'object' && 'card' in p ? [p.card] : []));
const chips = (events: readonly LogEvent[]) => events.flatMap((e) => (e.kind === 'chip' ? [e.chip] : e.kind === 'scored' ? e.chips : []));

for (const [name, spec, model, step] of GAMES) checkStory({ name, spec, model, step });

describe('the auditor’s limit: nothing the table didn’t show', () => {
  it('Hearts: another seat’s pass is never told: everyone passes at once', () => {
    const story = storyOf({ ...heartsSpec }, heartsEvents, play(heartsSpec, steps.hearts!, 30).pop());
    expect(chips(story.events).filter((c) => c.tone === 'hidden')).toEqual([]);
    // Yours out and yours in, both yours alone to know.
    const mine = chips(story.events).filter((c) => c.tone === 'mine');
    expect(mine.length).toBe(2);
    for (const c of mine) expect(cardsIn(c.parts).length).toBe(3);
  });

  it('Ninety-Nine: a sealed bid says nothing until it is declared or scored', () => {
    const story = storyOf({ ...ninetyNineSpec }, ninetyNineEvents, play(ninetyNineSpec, steps.ninetyNine!, 6).pop());
    const bids = chips(story.events).filter((c) => c.parts.some((p) => typeof p === 'string' && /^bids?/.test(p)));
    expect(bids.length).toBe(3);
    for (const c of bids) {
      if (c.seat === 0) expect(c.tone).toBe('mine');
      else expect(c.parts).toEqual(['bids']);
    }
    // Seat 1 offered to declare (the driver), so its bid is shown once the round settles.
    expect(chips(story.events).some((c) => c.seat === 1 && c.tone === 'result' && c.parts.some((p) => typeof p === 'string' && /declares/.test(p)))).toBe(true);
  });

  it('German Whist: the card under the one on offer is the loser’s alone to see', () => {
    const story = storyOf({ ...whistSpec }, whistEvents, play(whistSpec, steps.whist!, 26).pop());
    for (const c of chips(story.events)) {
      if (c.seat === 1 && c.parts.includes('draws')) expect(cardsIn(c.parts)).toEqual([]);
      if (c.tone === 'mine') expect(c.seat).toBe(0);
    }
    for (const e of story.events) if (e.kind === 'trick' && e.winner === 0 && e.note) expect(e.note.join('')).not.toMatch(/you drew/);
  });

  it('Euchre: only the Dealer knows what they discarded', () => {
    const story = storyOf({ ...euchreSpec }, euchreEvents, play(euchreSpec, steps.euchre!, 600).pop());
    for (const c of chips(story.events)) {
      if (c.parts.includes('discards')) {
        expect(c.seat).not.toBe(0);
        expect(cardsIn(c.parts)).toEqual([]);
      }
    }
  });

  it('Oh Sh*t: every bid is said out loud, and a line once the Dealer has bid says how the bids add up', () => {
    const states = play(ohShtSpec, steps.ohSht!, 5);
    const story = storyOf({ ...ohShtSpec }, ohShtEvents, states[states.length - 1]);
    const bids = chips(story.events).filter((c) => c.parts.some((p) => typeof p === 'string' && /^bids?$/.test(p)));
    expect(bids.map((c) => c.seat)).toEqual([0, 1, 2, 3, 4]);
    for (const c of bids) expect(c.tone).toBeUndefined();
    expect(chips(story.events).some((c) => c.tone === 'quiet' && c.parts.some((p) => typeof p === 'string' && /bid for 1 trick/.test(p)))).toBe(true);
    // The heading names trump, but line 2's brief, said while the hand is dealt, does not: the card is turned after.
    const head = story.events.find((e) => e.kind === 'hand')!;
    expect(head.kind === 'hand' && head.parts.some((p) => typeof p === 'object' && 'suit' in p)).toBe(true);
    expect(head.kind === 'hand' && (head.brief ?? []).some((p) => typeof p === 'object' && 'suit' in p)).toBe(false);
  });

  it('Schnapsen: no trick says what it was worth', () => {
    const story = storyOf({ ...schnapsenSpec }, schnapsenEvents, play(schnapsenSpec, steps.schnapsen!, 200).pop());
    for (const e of story.events) if (e.kind === 'trick') expect(e.note ?? []).toEqual([]);
    for (const c of chips(story.events)) if (c.seat === 1 && c.parts.includes('draws')) expect(cardsIn(c.parts)).toEqual([]);
  });
});

describe('from your chair', () => {
  it('a room’s Hearts is told with you at seat 0: your pass is your seat’s cards', () => {
    const me = 2;
    const engine = rotatedSpec(heartsSpec, rotateHearts, me);
    const states = play(engine, steps.hearts!, 4);
    const story = storyOf(engine, heartsEvents, states[states.length - 1]);
    const yours = chips(story.events).find((c) => c.tone === 'mine' && c.seat === 0)!;
    // Seat 0 of the rotated game is table seat 2; its three left its hand.
    const sent = cardsIn(yours.parts);
    expect(sent.length).toBe(3);
    for (const c of sent) expect(states[states.length - 1].hands[0]).not.toContain(c);
  });
});

describe('line 2', () => {
  it('runs from your last action, a finished trick collapsed to one chip', () => {
    const states = play(heartsSpec, steps.hearts!, 60);
    const end = states[states.length - 1];
    const story = storyOf({ ...heartsSpec }, heartsEvents, end);
    const chips2 = lineTwoChips(story, story.count);
    const lastMine = story.mine[story.mine.length - 1]!;
    expect(lastMine).toBeGreaterThanOrEqual(0);
    expect(chips2.length).toBeGreaterThan(0);
    // No card appears twice: a finished trick's plays are not also chips of their own.
    const seen = chips2.flatMap((c) => cardsIn(c.parts)).filter(isCard);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('shows nothing past what the table has shown', () => {
    const states = play(heartsSpec, steps.hearts!, 40);
    const story = storyOf({ ...heartsSpec }, heartsEvents, states[states.length - 1]);
    const held = lineTwoChips(story, story.count - 1);
    const all = lineTwoChips(story, story.count);
    expect(held).not.toEqual(all);
  });
});

describe('names', () => {
  it('shortens to three letters, unless two would shorten alike', () => {
    expect(shortNames(['You', 'Lori', 'Leslie', 'Brenda'])).toEqual(['You', 'Lor', 'Les', 'Bre']);
    expect(shortNames(['You', 'Christine', 'Chris', 'Gary'])).toEqual(['You', 'Christine', 'Chris', 'Gar']);
    expect(shortNames(['You', 'Theresa', 'Julie', 'Jim'])).toEqual(['You', 'Ther', 'Jul', 'Jim']);
  });
});
