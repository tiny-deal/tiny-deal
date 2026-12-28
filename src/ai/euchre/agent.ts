// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre agents.
 *
 *  easy    heuristic bidding and play, with occasional random cards.
 *  medium  sampling: draw hidden deals consistent with what the seat knows,
 *          solve each double-dummy, and pick the card / bid with the best
 *          average outcome. Few samples.
 *  hard    the same with many samples.
 *
 * Bids are valued in expected points for the bidder's side under best play
 * by everyone, compared with a threshold that stands in for "what happens if
 * I pass" (tuned in the arena).
 */
import { suitOf, type Card, type Suit } from '../../engine/cards';
import {
  callableSuits,
  legalCardsFromView,
  next,
  partnerOf,
  teamOf,
  type Action,
  type EuchreView,
  type Seat,
} from '../../engine/euchre';
import type { Rng } from '../../engine/rng';
import { DIFFICULTY_LABEL, type Assessment, type Level } from '../types';
import { chooseDiscard, discardFor, heuristicBid, heuristicPlay, layDownBid } from './heuristic';
import { randomEuchre, chartEuchre } from './chart';
import { sampleWorld } from './sampling';
import { EuchreSolver, orderKey, solveForTeam, type Hands, type Position } from './solver';

export interface EuchreAgent {
  readonly name: string;
  act(view: EuchreView, rng: Rng): Action;
  /** Its pick and, for the levels that weigh their moves, each one's expected points for its side this hand. */
  assess?(view: EuchreView, rng: Rng): Assessment<Action>;
}

export type EuchreDifficulty = Level;

export const EUCHRE_DIFFICULTY_LABEL: Record<EuchreDifficulty, string> = DIFFICULTY_LABEL;
export const EUCHRE_DIFFICULTY_BLURB: Record<EuchreDifficulty, string> = {
  easy: 'For learning the game. Weighs each call and card on a couple of imagined deals, forgets who is out of a suit, rarely goes alone, and slips between close choices.',
  medium: 'For a decent casual player. Weighs each call and card on a handful of imagined deals, each solved exactly, and remembers who is out of a suit.',
  hard: 'For a fun challenge, and every person’s partner to begin with. Imagines dozens of ways the unseen cards could lie and solves each exactly, for every way to call and every card.',
  random: 'Bids, goes alone and plays at random, within the rules.',
  chart: 'Names trump on three trumps, never alone; wins it cheap unless its partner has it.',
};

export const easyAgent: EuchreAgent = {
  name: 'easy',
  act(view, rng) {
    if (view.phase === 'bid1' || view.phase === 'bid2') return heuristicBid(view);
    if (view.phase === 'discard') return { type: 'discard', card: discardFor(view) };
    if (view.phase === 'play') {
      const legal = legalCardsFromView(view);
      if (rng() < 0.25) return { type: 'play', card: legal[Math.floor(rng() * legal.length)]! };
      return { type: 'play', card: heuristicPlay(view) };
    }
    return { type: 'next' };
  },
};

export interface SamplingOptions {
  playSamples: number;
  bidSamples: number;
  /** Expected points needed to bid rather than pass. */
  bidThreshold: number;
  /** Extra expected points going alone must offer over playing with partner. */
  aloneMargin: number;
}

/** Points for the maker's side given tricks made. */
export function pointsFor(made: number, alone: boolean): number {
  if (made >= 3) return made === 5 ? (alone ? 4 : 2) : 1;
  return -2;
}

/** Deal-level position after bidding: leader is left of the dealer (skipping a sitting-out seat). */
export function openingPosition(hands: Hands, trump: Suit, dealer: Seat, sittingOut: Seat | null): Position {
  let leader = next(dealer);
  if (leader === sittingOut) leader = next(leader);
  const h = hands.map((x, i) => (i === sittingOut ? [] : x)) as unknown as Hands;
  return { hands: h, trump, trick: [], turn: leader, sittingOut };
}

/**
 * Expected points for `view.seat`'s side if `trump` is named by them now,
 * averaged over sampled deals and solved double-dummy.
 */
function expectedPoints(view: EuchreView, trump: Suit, alone: boolean, pickUp: boolean, samples: number, rng: Rng): number {
  const me = view.seat;
  const team = teamOf(me);
  const sittingOut = alone ? partnerOf(me) : null;
  let total = 0;
  for (let i = 0; i < samples; i++) {
    const sampled = sampleWorld(view, rng).map((h) => [...h]) as [Card[], Card[], Card[], Card[]];
    if (pickUp && view.dealer !== sittingOut) {
      // The dealer picks up the upcard and sheds their weakest card.
      const d = view.dealer;
      const withUp = [...sampled[d]!, view.upcard];
      const discard = chooseDiscard(withUp, trump);
      sampled[d] = withUp.filter((c) => c !== discard);
    }
    const pos = openingPosition(sampled as unknown as Hands, trump, view.dealer, sittingOut);
    const made = solveForTeam(pos, team, new EuchreSolver()) ?? 2;
    total += pointsFor(made, alone);
  }
  return total / samples;
}

/**
 * What a hand's tricks come to for `team`, as points won less points given
 * away: the makers score 1, 2 or (alone) 4; euchred, the defenders score 2.
 */
export function netPoints(view: EuchreView, team: 0 | 1, ours: number): number {
  const makers = teamOf(view.maker!);
  if (makers === team) return pointsFor(ours, view.alone);
  const theirs = 5 - ours;
  return theirs >= 3 ? -pointsFor(theirs, view.alone) : 2;
}

export function samplingAgent(name: string, opt: SamplingOptions): EuchreAgent {
  const assess = (view: EuchreView, rng: Rng): Assessment<Action> => {
    const me = view.seat;
    if (view.phase === 'bid1' || view.phase === 'bid2') {
      const laying = layDownBid(view);
      if (laying) return { pick: laying, scores: null };
    }
    switch (view.phase) {
      case 'bid1': {
        const trump = suitOf(view.upcard);
        const withPartner = expectedPoints(view, trump, false, true, opt.bidSamples, rng);
        const alone = expectedPoints(view, trump, true, true, opt.bidSamples, rng);
        const scores = [
          { action: { type: 'orderUp', alone: false } as Action, value: withPartner },
          { action: { type: 'orderUp', alone: true } as Action, value: alone },
          { action: { type: 'pass' } as Action, value: null },
        ];
        if (Math.max(withPartner, alone) < opt.bidThreshold) return { pick: { type: 'pass' }, scores };
        return { pick: { type: 'orderUp', alone: alone > withPartner + opt.aloneMargin }, scores };
      }
      case 'bid2': {
        let bestSuit: Suit | null = null;
        let best = -Infinity;
        let bestAlone = false;
        const scores: { action: Action; value: number | null }[] = [];
        for (const s of callableSuits({ upcard: view.upcard } as never)) {
          const withPartner = expectedPoints(view, s, false, false, opt.bidSamples, rng);
          const alone = expectedPoints(view, s, true, false, opt.bidSamples, rng);
          scores.push({ action: { type: 'call', suit: s, alone: false }, value: withPartner }, { action: { type: 'call', suit: s, alone: true }, value: alone });
          const v = Math.max(withPartner, alone);
          if (v > best) {
            best = v;
            bestSuit = s;
            bestAlone = alone > withPartner + opt.aloneMargin;
          }
        }
        // The dealer is stuck: it may not pass the second round.
        if (me !== view.dealer) scores.push({ action: { type: 'pass' }, value: null });
        if (best < opt.bidThreshold && me !== view.dealer) return { pick: { type: 'pass' }, scores };
        return { pick: { type: 'call', suit: bestSuit!, alone: bestAlone }, scores };
      }
      case 'discard':
        return { pick: { type: 'discard', card: discardFor(view) }, scores: null };
      case 'play': {
        const legal = legalCardsFromView(view);
        if (legal.length === 1) return { pick: { type: 'play', card: legal[0]! }, scores: null };
        const trump = view.trump!;
        const team = teamOf(me);
        const totals = new Map<Card, number>(legal.map((c) => [c, 0]));
        // The same worlds, counted as the hand's points for this side (the lab's units).
        const points = new Map<Card, number>(legal.map((c) => [c, 0]));
        let worlds = 0;
        for (let i = 0; i < opt.playSamples; i++) {
          const hands = sampleWorld(view, rng);
          const solver = new EuchreSolver();
          const pos: Position = { hands, trump, trick: view.trick, turn: me, sittingOut: view.sittingOut };
          const left = Math.max(...hands.map((h, k) => (k === view.sittingOut ? 0 : h.length)));
          // Over budget (out of time), a world's values are partial: leave the whole world out.
          const values = legal.map((c) => solver.valueAfter(pos, c));
          if (values.some((v) => v === null)) continue;
          worlds++;
          legal.forEach((c, k) => {
            const v0 = values[k]!;
            const ours = team === 0 ? v0 : left - v0;
            totals.set(c, totals.get(c)! + ours);
            points.set(c, points.get(c)! + netPoints(view, team, view.handTricks[team] + ours));
          });
        }
        // Best average; among equals play the cheapest card.
        const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || orderKey(a[0], trump) - orderKey(b[0], trump));
        const scores = legal.map((c) => ({ action: { type: 'play', card: c } as Action, value: worlds === 0 ? null : points.get(c)! / worlds }));
        return { pick: { type: 'play', card: ranked[0]![0] }, scores };
      }
      case 'handOver':
        return { pick: { type: 'next' }, scores: null };
      default:
        throw new Error('no action in phase ' + view.phase);
    }
  };
  return { name, assess, act: (view, rng) => assess(view, rng).pick };
}

export function euchreAgentFor(level: EuchreDifficulty): EuchreAgent {
  switch (level) {
    case 'easy':
      return easyAgent;
    case 'medium':
      return samplingAgent('medium', { playSamples: 8, bidSamples: 8, bidThreshold: 0.15, aloneMargin: 0.3 });
    case 'hard':
      return samplingAgent('hard', { playSamples: 32, bidSamples: 24, bidThreshold: 0.15, aloneMargin: 0.3 });
    case 'random':
      return randomEuchre;
    case 'chart':
      return chartEuchre;
  }
}

export const EUCHRE_ARENA_AGENTS: Record<string, EuchreAgent> = {
  easy: easyAgent,
  medium: euchreAgentFor('medium'),
  hard: euchreAgentFor('hard'),
  chart: chartEuchre,
  random: randomEuchre,
  heuristic: { name: 'heuristic', act: (v) => (v.phase === 'play' ? { type: 'play', card: heuristicPlay(v) } : easyAgent.act(v, () => 1)) },
};
