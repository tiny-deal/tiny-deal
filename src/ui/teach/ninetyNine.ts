// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's cues (plan 22, turn 2). A DRAFT in Claude's words from docs/rules-ninety-nine.md, for the owner to
 * rewrite and sign off; the bid's line is the rules note that ends its log. Most specific first.
 */
import { SUIT_SYMBOL, suitOf, type Suit } from '../../engine/cards';
import type { NinetyNineView } from '../../engine/ninetyNine';
import type { Cue } from './cue';

export interface NinetyNineSeen {
  /** Your seat's view (seat 0). */
  view: NinetyNineView;
  /** You may act now: set three aside, answer the declaration round, or play. */
  yourTurn: boolean;
}

const playing = (s: NinetyNineSeen) => s.yourTurn && s.view.phase === 'play';
const led = (s: NinetyNineSeen): Suit | null => (s.view.trick.length > 0 ? suitOf(s.view.trick[0]!.card) : null);
const holds = (s: NinetyNineSeen, suit: Suit) => s.view.hand.some((c) => suitOf(c) === suit);
const need = (s: NinetyNineSeen) => (s.view.myBid ?? 0) - s.view.tricksWon[0];

export const NINETY_NINE_CUES: readonly Cue<NinetyNineSeen>[] = [
  {
    id: 'nn.bid',
    level: 'remind',
    when: (s) => s.yourTurn && s.view.phase === 'bid',
    say: () => 'Set three cards aside: their suits are your bid. ♦ counts 0, ♠ 1, ♥ 2, ♣ 3.',
  },
  {
    id: 'nn.declare-calls',
    level: 'teach',
    when: (s) => s.yourTurn && s.view.phase === 'declare' && s.view.rules.premium === 'calls',
    say: () => 'Declare your bid for 30 more if you make it, or reveal your hand too for 60, and call trump. Or pass.',
  },
  {
    id: 'nn.declare',
    level: 'teach',
    when: (s) => s.yourTurn && s.view.phase === 'declare',
    say: () => 'Declare your bid for 30 more if you make it; reveal your hand too for 60. Or pass.',
  },
  {
    id: 'nn.void',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null && !holds(s, led(s)!),
    say: (s) => `No ${SUIT_SYMBOL[led(s)!]}: play anything.${s.view.trump ? ` A ${SUIT_SYMBOL[s.view.trump]} would take it.` : ''}`,
  },
  {
    id: 'nn.follow',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null,
    say: (s) => `Follow suit: play a ${SUIT_SYMBOL[led(s)!]}.`,
  },
  {
    id: 'nn.no-trump',
    level: 'teach',
    when: (s) => playing(s) && s.view.trick.length === 0 && s.view.trump === null,
    say: (s) => `No trump this deal. You bid ${s.view.myBid}: take exactly ${need(s)} more. Lead any card.`,
  },
  {
    id: 'nn.lead',
    level: 'teach',
    when: (s) => playing(s) && s.view.trick.length === 0,
    say: (s) =>
      need(s) > 0
        ? `You bid ${s.view.myBid}: take exactly ${need(s)} more, no fewer, no more. Lead any card.`
        : `You have all ${s.view.myBid} you bid: take no more. Lead any card.`,
  },
];
