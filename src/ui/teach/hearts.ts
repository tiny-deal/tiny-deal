// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' cues (plan 22, turn 2). A DRAFT in Claude's words from docs/rules-hearts.md, for the owner to rewrite and
 * sign off. Most specific first: the first that fires is the one shown.
 */
import { SUIT_SYMBOL, suitOf, type Suit } from '../../engine/cards';
import { OPENING_CARD, QUEEN_OF_SPADES, type HeartsView } from '../../engine/hearts';
import type { Cue } from './cue';

export interface HeartsSeen {
  /** Your seat's view (seat 0). */
  view: HeartsView;
  /** You may act now: choose your three, or play. */
  yourTurn: boolean;
}

const WHERE: Record<string, string> = { left: 'to your left', right: 'to your right', across: 'across the table' };
const led = (s: HeartsSeen): Suit | null => (s.view.trick.length > 0 ? suitOf(s.view.trick[0]!.card) : null);
const holds = (s: HeartsSeen, suit: Suit) => s.view.hand.some((c) => suitOf(c) === suit);
const playing = (s: HeartsSeen) => s.yourTurn && s.view.phase === 'play';
const firstTrick = (s: HeartsSeen) => s.view.tricks.length === 0;

export const HEARTS_CUES: readonly Cue<HeartsSeen>[] = [
  {
    id: 'hearts.pass',
    level: 'teach',
    when: (s) => s.yourTurn && s.view.phase === 'pass',
    say: (s) => `Pick three cards to pass ${WHERE[s.view.direction]}. Pass what could win you points.`,
  },
  {
    id: 'hearts.open',
    level: 'remind',
    when: (s) => playing(s) && firstTrick(s) && s.view.trick.length === 0 && s.view.hand.includes(OPENING_CARD),
    say: () => 'You hold the 2♣, so you lead it: every hand opens with it.',
  },
  {
    id: 'hearts.first-trick-void',
    level: 'remind',
    when: (s) => playing(s) && firstTrick(s) && led(s) !== null && !holds(s, led(s)!),
    say: (s) => `No ${SUIT_SYMBOL[led(s)!]}: throw off anything but a ♥ or the Q♠. No points on the first trick.`,
  },
  {
    id: 'hearts.void',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null && !holds(s, led(s)!),
    say: (s) => `No ${SUIT_SYMBOL[led(s)!]} left: throw off anything. A good time to lose a ♥ or the Q♠.`,
  },
  {
    id: 'hearts.follow',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null,
    say: (s) => `Follow suit: play a ${SUIT_SYMBOL[led(s)!]}. The highest ${SUIT_SYMBOL[led(s)!]} takes the trick.`,
  },
  {
    id: 'hearts.unbroken',
    level: 'remind',
    when: (s) => playing(s) && s.view.trick.length === 0 && !s.view.heartsBroken && s.view.hand.some((c) => suitOf(c) !== 'H'),
    say: () => 'Hearts aren’t broken yet: lead anything but a ♥.',
  },
  {
    id: 'hearts.lead',
    level: 'teach',
    when: (s) => playing(s) && s.view.trick.length === 0,
    say: (s) =>
      s.view.hand.includes(QUEEN_OF_SPADES)
        ? 'Lead any card. Low score wins: each ♥ you take is 1, the Q♠ you hold is 13.'
        : `Lead any card. Low score wins: each ♥ you take is 1, the Q♠ 13${s.view.rules.jack ? '; the J♦ takes 10 off' : ''}.`,
  },
];
