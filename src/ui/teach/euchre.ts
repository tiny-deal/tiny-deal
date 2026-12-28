// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre's cues (plan 22, turn 2). A DRAFT in Claude's words from docs/rules-euchre.md, for the owner to rewrite and
 * sign off. Most specific first: the first that fires is the one shown.
 */
import { cardName, makeCard, SUIT_SYMBOL, suitOf, type Suit } from '../../engine/cards';
import { effectiveSuit, sameColour, type EuchreView } from '../../engine/euchre';
import type { Cue } from './cue';

export interface EuchreSeen {
  /** Your seat's view (seat 0; your partner is seat 2). */
  view: EuchreView;
  /** You may act now: bid, discard or play. */
  yourTurn: boolean;
}

const up = (s: EuchreSeen) => SUIT_SYMBOL[suitOf(s.view.upcard)];
const playing = (s: EuchreSeen) => s.yourTurn && s.view.phase === 'play' && s.view.trump !== null;
const led = (s: EuchreSeen): Suit | null => (s.view.trick.length > 0 && s.view.trump ? effectiveSuit(s.view.trick[0]!.card, s.view.trump) : null);
const holds = (s: EuchreSeen, suit: Suit) => s.view.hand.some((c) => effectiveSuit(c, s.view.trump) === suit);
const left = (s: EuchreSeen) => makeCard(11, sameColour(s.view.trump!));

export const EUCHRE_CUES: readonly Cue<EuchreSeen>[] = [
  {
    id: 'euchre.discard',
    level: 'teach',
    when: (s) => s.yourTurn && s.view.phase === 'discard',
    say: () => 'The upcard is in your hand now: discard any one card, face down.',
  },
  {
    id: 'euchre.pick-up',
    level: 'teach',
    when: (s) => s.yourTurn && s.view.phase === 'bid1' && s.view.dealer === 0,
    say: (s) => `Pick it up to make ${up(s)} trump: then your side must take 3 of the 5 tricks. Or pass.`,
  },
  {
    id: 'euchre.order-up',
    level: 'teach',
    when: (s) => s.yourTurn && s.view.phase === 'bid1',
    say: (s) => `Order it up to make ${up(s)} trump: then your side must take 3 of the 5 tricks. Or pass.`,
  },
  {
    id: 'euchre.stuck',
    level: 'remind',
    when: (s) => s.yourTurn && s.view.phase === 'bid2' && s.view.dealer === 0,
    say: (s) => `Everyone passed, so the Dealer must name trump: any suit but ${up(s)}.`,
  },
  {
    id: 'euchre.call',
    level: 'teach',
    when: (s) => s.yourTurn && s.view.phase === 'bid2',
    say: (s) => `Name any suit but ${up(s)} as trump (then your side must take 3 of 5), or pass.`,
  },
  {
    id: 'euchre.left-bower',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null && s.view.hand.includes(left(s)) && (led(s) === s.view.trump || led(s) === suitOf(left(s))),
    say: (s) => `Your ${cardName(left(s))} is a ${SUIT_SYMBOL[s.view.trump!]} this hand, the second-highest trump, not a ${SUIT_SYMBOL[suitOf(left(s))]}.`,
  },
  {
    id: 'euchre.void',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null && !holds(s, led(s)!),
    say: (s) => `No ${SUIT_SYMBOL[led(s)!]}: play anything. A ${SUIT_SYMBOL[s.view.trump!]} would take it.`,
  },
  {
    id: 'euchre.follow',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null,
    say: (s) => `Follow suit: play a ${SUIT_SYMBOL[led(s)!]}.`,
  },
  {
    id: 'euchre.lead',
    level: 'teach',
    when: (s) => playing(s) && s.view.trick.length === 0,
    say: (s) => `Lead any card. ${SUIT_SYMBOL[s.view.trump!]} is trump: its J is highest, then the other J of its colour.`,
  },
];
