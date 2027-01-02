// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t's cues (plan 22, turn 2). A DRAFT in Claude's words from docs/rules-oh-sht.md, for the owner to rewrite and
 * sign off. Most specific first: the first that fires is the one shown.
 */
import { SUIT_SYMBOL, suitOf, type Suit } from '../../engine/cards';
import { handPoints, legalBidsFromView, tricksAlwaysPay, type OhShtView } from '../../engine/ohSht';
import type { Cue } from './cue';

export interface OhShtSeen {
  /** Your seat's view (seat 0). */
  view: OhShtView;
  /** You may act now: bid or play. */
  yourTurn: boolean;
}

const bidding = (s: OhShtSeen) => s.yourTurn && s.view.phase === 'bid';
const playing = (s: OhShtSeen) => s.yourTurn && s.view.phase === 'play';
const led = (s: OhShtSeen): Suit | null => (s.view.trick.length > 0 ? suitOf(s.view.trick[0]!.card) : null);
const holds = (s: OhShtSeen, suit: Suit) => s.view.hand.some((c) => suitOf(c) === suit);
/** The bid the stuck Dealer may not say, if any. */
const barred = (s: OhShtSeen) => {
  const legal = legalBidsFromView(s.view);
  return Array.from({ length: s.view.size + 1 }, (_, b) => b).find((b) => !legal.includes(b)) ?? null;
};
/** What is trump, in a sentence. */
const trumpSaid = (s: OhShtSeen) => (s.view.trump ? `${SUIT_SYMBOL[s.view.trump]} is trump.` : 'No trump this hand.');
const mine = (s: OhShtSeen) => s.view.bids[0] ?? 0;
const need = (s: OhShtSeen) => mine(s) - s.view.tricksWon[0];

export const OH_SHT_CUES: readonly Cue<OhShtSeen>[] = [
  {
    id: 'os.stuck',
    level: 'remind',
    when: (s) => bidding(s) && s.view.dealer === 0 && barred(s) !== null,
    say: (s) => `As Dealer you bid last, and not ${barred(s)}: the bids may not add up to ${s.view.size}.`,
  },
  {
    id: 'os.bid.alternate',
    level: 'teach',
    when: (s) => bidding(s) && s.view.rules.scoring === 'glassman',
    say: (s) => `Bid 0 to ${s.view.size}. Each trick you take scores 1; exactly your bid, 10 more (${handPoints(0, 0, s.view.size, s.view.rules)} for 0).`,
  },
  {
    id: 'os.bid',
    level: 'teach',
    when: bidding,
    say: (s) => `Bid the tricks you’ll take, 0 to ${s.view.size}. Take exactly that: 10 points plus your bid.`,
  },
  {
    id: 'os.void',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null && !holds(s, led(s)!),
    say: (s) => `No ${SUIT_SYMBOL[led(s)!]}: play anything.${s.view.trump ? ` A ${SUIT_SYMBOL[s.view.trump]} would take it.` : ' With no trump, it can’t win.'}`,
  },
  {
    id: 'os.follow',
    level: 'remind',
    when: (s) => playing(s) && led(s) !== null,
    say: (s) => `Follow suit: play a ${SUIT_SYMBOL[led(s)!]}.`,
  },
  {
    id: 'os.lead.missed',
    level: 'teach',
    when: (s) => playing(s) && s.view.trick.length === 0 && tricksAlwaysPay(s.view.rules) && (need(s) < 0 || need(s) > s.view.hand.length),
    say: (s) => `You can’t make ${mine(s)} now. Every trick still scores 1: take all you can.`,
  },
  {
    id: 'os.lead',
    level: 'teach',
    when: (s) => playing(s) && s.view.trick.length === 0,
    say: (s) =>
      need(s) > 0
        ? `You bid ${mine(s)}: take exactly ${need(s)} more. ${trumpSaid(s)} Lead any card.`
        : `You have the ${mine(s)} you bid: take no more. ${trumpSaid(s)} Lead any card.`,
  },
];
