// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's cues (plan 22, turn 1). A DRAFT in Claude's words from docs/rules-german-whist.md, for the owner to
 * rewrite and sign off. Most specific first: the first that fires is the one shown.
 */
import { SUIT_SYMBOL, suitOf } from '../../engine/cards';
import { HAND_SIZE, TRICKS_TO_WIN, type PlayerView } from '../../engine/germanWhist';
import type { Cue } from './cue';

export interface WhistSeen {
  /** Your seat's view (player 0). */
  view: PlayerView;
  /** You may play now. */
  yourTurn: boolean;
  /** The stock has run out and your build tricks wait to be turned over. */
  holdPile: boolean;
}

const building = (s: WhistSeen) => s.view.phase === 'build';
const led = (s: WhistSeen) => (s.view.trick.length === 1 ? suitOf(s.view.trick[0]!) : null);
const holds = (s: WhistSeen, suit: string) => s.view.hand.some((c) => suitOf(c) === suit);

export const WHIST_CUES: readonly Cue<WhistSeen>[] = [
  {
    id: 'gw.turn-over',
    level: 'teach',
    when: (s) => s.holdPile,
    say: () => 'The stock is gone. Turn your tricks over: from now on, every trick scores.',
  },
  {
    id: 'gw.first-lead',
    level: 'teach',
    when: (s) => s.yourTurn && building(s) && s.view.tricks.length === 0 && s.view.trick.length === 0,
    say: (s) => `${SUIT_SYMBOL[s.view.trump]} is trump all deal: the face-up card set it. Lead any card.`,
  },
  {
    id: 'gw.void',
    level: 'remind',
    when: (s) => s.yourTurn && led(s) !== null && !holds(s, led(s)!),
    say: (s) => `No ${SUIT_SYMBOL[led(s)!]} left: play anything. A ${SUIT_SYMBOL[s.view.trump]} would win it.`,
  },
  {
    id: 'gw.follow',
    level: 'remind',
    when: (s) => s.yourTurn && led(s) !== null,
    say: (s) => `Follow suit: play a ${SUIT_SYMBOL[led(s)!]}.`,
  },
  {
    id: 'gw.build-lead',
    level: 'teach',
    when: (s) => s.yourTurn && building(s) && s.view.trick.length === 0,
    say: () => 'Win this trick for the face-up card; lose it, take the hidden one. No points yet.',
  },
  {
    id: 'gw.score-lead',
    level: 'teach',
    when: (s) => s.yourTurn && !building(s) && s.view.trick.length === 0,
    say: () => `Every trick counts now: take ${TRICKS_TO_WIN} of ${HAND_SIZE} to win the deal.`,
  },
];
