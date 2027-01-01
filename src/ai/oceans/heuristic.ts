// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's rule of thumb: a stand-in (`standIn`) where the real player's worker can't answer, and the policy
 * the released levels played their imagined matches out by (ordersPlayer.ts). Only the seat that is behind decides anything, and only this: deal another card, or concede.
 *
 * Cards are the game's only currency. A seat has a pack to win six hands with, so it can afford about its cards
 * left over the hands left to play, a little more since not every hand is fought; and a card is worth turning only
 * while the chance it pulls the row ahead (by how far behind the row is, wild cards left helping) makes the expected
 * cost to catch up fit what it can afford. On five hands, a win is the game, so it spends freely.
 */
import { isWild, bestFive, categoryOf, type Wild } from '../../engine/poker';
import { HANDS_TO_WIN, bothOwe, mayConcede, other, type Action, type OceansState, type OceansView, type Seat } from '../../engine/oceans';
import type { Card } from '../../engine/cards';
import type { OceansAgent } from './player';

/** What the rule of thumb looks at, from the seat that is behind. */
export interface Spot {
  mine: readonly Card[];
  theirs: readonly Card[];
  /** Cards still in each deck. */
  myLeft: number;
  theirLeft: number;
  /** Wild cards still in my deck. */
  myWilds: number;
  myScore: number;
  theirScore: number;
  wild: Wild;
}

/** The chance one more card pulls a row ahead, by how many categories behind it is. */
const CATCH_UP = [0.45, 0.3, 0.18, 0.1, 0.05];

/** Deal another card? `spend` scales what a seat lets itself spend on a hand (1: the rule as it stands). */
export function wouldDeal(s: Spot, spend = 1): boolean {
  if (s.myLeft === 0) return false;
  const needMe = HANDS_TO_WIN - s.myScore;
  const needThem = HANDS_TO_WIN - s.theirScore;
  const handsLeft = Math.max(1, needMe + needThem - 1);
  const had = s.myLeft + s.mine.length;
  let allowance = (had / handsLeft) * 1.05 * spend;
  if (needMe === 1) allowance *= 2;
  const spent = s.mine.length;
  if (spent >= allowance) return false;
  const gap = categoryOf(bestFive(s.theirs, s.wild)!.value) - categoryOf(bestFive(s.mine, s.wild)!.value);
  // Barely behind, a card or two in: a person turns another, and so does this.
  if (gap <= 0 && spent <= 2) return true;
  const base = CATCH_UP[Math.min(Math.max(gap, 0), CATCH_UP.length - 1)]!;
  const p = Math.min(0.9, base * (1 + (s.myWilds / s.myLeft) * 4));
  return 1 / p <= allowance - spent + 1;
}

function spotOf(rows: readonly [readonly Card[], readonly Card[]], left: (seat: Seat) => readonly Card[], score: readonly [number, number], me: Seat, wild: Wild): Spot {
  const mine = left(me);
  return {
    mine: rows[me],
    theirs: rows[other(me)],
    myLeft: mine.length,
    theirLeft: left(other(me)).length,
    myWilds: mine.filter((c) => isWild(c, wild)).length,
    myScore: score[me],
    theirScore: score[other(me)],
    wild,
  };
}

/** The policy's move in a whole game state (an imagined match), for the seat whose turn it is. */
export function policyAction(s: OceansState, spend = 1): Action {
  if (bothOwe(s.phase)) return { type: 'flip' };
  if (!mayConcede(s)) return { type: 'deal' };
  return wouldDeal(spotOf(s.rows, (seat) => s.decks[seat], s.score, s.turn, s.rules.wild), spend) ? { type: 'deal' } : { type: 'concede' };
}

/** The policy's move from a seat's view. */
export function policyFromView(v: OceansView, spend = 1): Action {
  if (v.phase !== 'play') return { type: 'flip' };
  if (!mayConcede(v)) return { type: 'deal' };
  return wouldDeal(spotOf(v.rows, (seat) => v.left[seat], v.score, v.seat, v.rules.wild), spend) ? { type: 'deal' } : { type: 'concede' };
}

/** Plays by the rule of thumb alone, with nothing to load: for a worker that failed, and a pretend friend. */
export const standIn: OceansAgent = { name: 'rule', act: (view) => policyFromView(view) };
