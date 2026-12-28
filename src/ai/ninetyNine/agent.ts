// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine agents.
 *
 *  easy    picks a bid from a static count of its hand and plays by the
 *          need-versus-cards-left rule, with the odd slip.
 *  medium  simulates a handful of deals to choose its bid, and again before
 *          each card, keeping whichever play lands its contract most often.
 *  hard    Hard v3 in the app since 2026-10-16 (the league's hard@3): Hard v2
 *          with a value network judging a quarter of each imagined deal, run
 *          by the worker (src/ui/ninetyNine/ninetyNineWorker.ts), which plays
 *          Hard v2 until the network has loaded. Here, without the network,
 *          `hard` is Hard v2 (the league's hard@2): the search
 *          (search.ts), every set-aside weighed on hundreds of imagined deals
 *          that deal the opponents' set-asides too, every card on 256, and a
 *          declaration offered when the odds favour it. Hard v1, Medium's way
 *          with more simulations, is kept as hardNinetyNine (the league's
 *          hard@1).
 *
 * Declaring is valued plainly: a declaration is worth 30 if it comes off and
 * pays 30 to each opponent if it does not, so against either opponent it is
 * ±30 and the break-even is one half (docs/notebook.md, entry 166, corrects
 * the two in three this comment once gave). A revelation is ±60, but it also
 * hands the opponents your hand, so it wants more.
 */

import type { Card, Suit } from '../../engine/cards';
import { rankOf, suitOf } from '../../engine/cards';
import {
  BID_CARDS,
  bidOf,
  legalCardsFromView,
  offerOf,
  offerTrumps,
  PREMIUM,
  trickWinner,
  type Action,
  type NinetyNineView,
  type Seat,
} from '../../engine/ninetyNine';
import { mulberry32, shuffle, type Rng } from '../../engine/rng';
import { chooseBid, legalAt, policyCard, rollout, sampleHands, type Hands, type Table } from './heuristic';
import { DIFFICULTY_LABEL, type Assessment, type Level } from '../types';
import { randomNinetyNine, chartNinetyNine } from './chart';
import { HARD_OPTIONS, searchAgent } from './search';

export interface NinetyNineAgent {
  readonly name: string;
  act(view: NinetyNineView, rng: Rng): Action;
  /** Its pick and, for the levels that weigh their cards, each card's chance of landing its bid and its expected score this hand. */
  assess?(view: NinetyNineView, rng: Rng): Assessment<Action>;
}

export type NinetyNineDifficulty = Level;

export const NN_DIFFICULTY_LABEL: Record<NinetyNineDifficulty, string> = DIFFICULTY_LABEL;
export const NN_DIFFICULTY_BLURB: Record<NinetyNineDifficulty, string> = {
  easy: 'For learning the game. Bids and plays from a quick look at a handful of deals, never declares or reveals, and slips between close choices.',
  medium: 'For a decent casual player. Weighs every bid and card on a few dozen imagined deals, declares only on good odds, and takes nobody’s bid at its word.',
  hard: 'For a fun challenge. Imagines hundreds of ways the unseen cards and set-asides could lie and plays each out, weighs every way to bid, and declares when the odds favour it.',
  random: 'Plays at random, within the rules.',
  chart: 'Plays by a flow chart: win it cheap if it is worth winning, otherwise throw the lowest card.',
};

export interface Options {
  /** Deals imagined when choosing a bid. */
  bidSamples: number;
  /** Deals imagined per candidate card. */
  playSamples: number;
  /** Chance of hitting its contract needed before offering a declaration. */
  declareAt: number;
  revealAt: number;
  /** How often it plays a random legal card instead of its choice. */
  slip: number;
  /**
   * Coherent imagined deals (docs/notebook.md, entry 152's plan, step 3): the unseen cards are dealt to the
   * opponents' hands *and* their set-asides, and each opponent's bid is what its set-aside spells, rather than
   * every unknown bid taken as 3. While bidding, each imagined opponent sets aside by the static count.
   */
  coherent?: boolean;
}

/**
 * What an oracle is handed beyond its seat's view (src/league/ninetyNineOracles.ts): the true hands and bids. Only the
 * league's privileged agents ever carry it; the app's agents never see one.
 */
export interface NinetyNineSight {
  hands: Hands;
  bids: readonly number[];
}
type SightedView = NinetyNineView & { sight?: NinetyNineSight };

/** One imagined deal: the hands, and every seat's bid in it. */
interface World {
  hands: Hands;
  bids: number[];
}

/**
 * Deal the unseen cards. The plain way (Hard until phase 8) fills the opponents' hands and takes every unknown bid
 * as 3; the coherent way deals the remainder to the set-asides, and the bids follow from them.
 */
function imagine(view: SightedView, rng: Rng, sizes: readonly [number, number, number], coherent: boolean): World {
  const me = view.seat;
  if (view.sight) return { hands: view.sight.hands, bids: [...view.sight.bids] };
  const bids = ([0, 1, 2] as Seat[]).map((s) => (s === me ? (view.myBid ?? 0) : (view.knownBids[s] ?? 3)));
  if (!coherent) {
    const hands = view.revealedHand ? withRevealed(view, rng, sizes) : sampleHands(view.hand, view.unseen, me, sizes, rng);
    return { hands, bids };
  }
  const pool = shuffle(view.unseen, rng);
  const hands: Card[][] = [[], [], []];
  hands[me] = [...view.hand];
  let i = 0;
  const shown = view.revealedHand ? view.declarer : null;
  for (const s of [0, 1, 2] as Seat[]) {
    if (s === me) continue;
    if (s === shown) {
      hands[s] = [...view.revealedHand!];
      continue;
    }
    hands[s] = pool.slice(i, i + sizes[s]);
    i += sizes[s];
  }
  // What is left was set aside: three for each opponent whose bid is not public.
  for (const s of [0, 1, 2] as Seat[]) {
    if (s === me || view.knownBids[s] !== null) continue;
    bids[s] = bidOf(pool.slice(i, i + BID_CARDS));
    i += BID_CARDS;
  }
  return { hands: hands as unknown as Hands, bids };
}

const needsOf = (bids: readonly number[], won: readonly number[]) => [0, 1, 2].map((s) => bids[s]! - won[s]!) as [number, number, number];

/** What each seat is assumed to still need, when their bid is not known. */
function assumedNeeds(view: NinetyNineView): [number, number, number] {
  return [0, 1, 2].map((s) => {
    const seat = s as Seat;
    const known = view.knownBids[seat];
    const bid = known ?? 3; // an unknown bid is treated as middling
    return bid - view.tricksWon[seat];
  }) as [number, number, number];
}

/**
 * A table to simulate from. Before the first card is led the turn belongs to
 * whoever is being asked to declare, not to whoever will lead, so estimates
 * made in the declaration round have to start from eldest.
 */
function tableFromView(view: NinetyNineView, hands: Hands): Table {
  const playing = view.phase === 'play';
  return {
    hands,
    trump: view.trump,
    turn: playing ? view.turn : view.leader,
    leader: view.leader,
    trick: playing ? view.trick : [],
    won: [...view.tricksWon] as [number, number, number],
  };
}

/**
 * How often each legal card ends the deal on this seat's exact bid, and what
 * the hand would score for it: its tricks, the bonus for making it (shared
 * with whoever else made theirs, an unknown bid taken as middling), and a
 * declaration's premium.
 */
function rateCards(view: NinetyNineView, rng: Rng, samples: number, coherent = false): { hits: Map<Card, number>; points: Map<Card, number> } {
  const me = view.seat;
  const bid = view.myBid ?? 0;
  const legal = legalCardsFromView(view);
  const scores = new Map<Card, number>(legal.map((c) => [c, 0]));
  const points = new Map<Card, number>(legal.map((c) => [c, 0]));
  const plain = assumedNeeds(view);
  // The opponents' hands are however many cards they have left.
  const sizes = [...view.handSizes] as [number, number, number];

  for (let i = 0; i < samples; i++) {
    const { hands, bids } = imagine(view, rng, sizes, coherent);
    const needs = coherent || (view as SightedView).sight ? needsOf(bids, view.tricksWon) : plain;
    for (const card of legal) {
      // Play the candidate, then let the heuristic finish the deal.
      const { table, needs: after } = advance(tableFromView(view, hands), me, card, needs);
      const won = rollout(table, after, rng);
      if (won[me] === bid) scores.set(card, scores.get(card)! + 1);
      points.set(card, points.get(card)! + handScore(view, bids, won));
    }
  }
  return { hits: scores, points };
}

/** What this seat would score for the hand, had it ended with `won`. */
function handScore(view: NinetyNineView, bids: readonly number[], won: readonly number[]): number {
  const me = view.seat;
  const made = bids.map((b, s) => won[s] === b);
  const count = made.filter(Boolean).length;
  const bonus = count === 1 ? 30 : count === 2 ? 20 : count === 3 ? 10 : 0;
  let premium = 0;
  if (view.declarer !== null && view.declaration !== null) {
    const declarerMade = made[view.declarer]!;
    if (declarerMade ? me === view.declarer : me !== view.declarer) premium = PREMIUM[view.declaration];
  }
  return won[me]! + (made[me] ? bonus : 0) + premium;
}

/** A revealed hand is known exactly; only the third seat has to be guessed. */
function withRevealed(view: NinetyNineView, rng: Rng, sizes: readonly [number, number, number]): Hands {
  const me = view.seat;
  const shown = view.declarer!;
  const other = ([0, 1, 2] as Seat[]).find((s) => s !== me && s !== shown)!;
  const pool = view.unseen.filter((c) => !view.revealedHand!.includes(c));
  const hands: Card[][] = [[], [], []];
  hands[me] = [...view.hand];
  hands[shown] = [...view.revealedHand!];
  hands[other] = shuffle(pool, rng).slice(0, sizes[other]);
  return hands as unknown as Hands;
}

/**
 * Play one card. A completed trick is resolved here, not left for the rollout,
 * which expects to start from a seat that is about to play.
 */
function advance(table: Table, seat: Seat, card: Card, needs: readonly [number, number, number]) {
  const hands = table.hands.map((h, i) => (i === seat ? h.filter((c) => c !== card) : h)) as unknown as Hands;
  const trick = [...table.trick, { seat, card }];
  if (trick.length < 3) {
    return { table: { ...table, hands, trick, turn: ((seat + 1) % 3) as Seat }, needs: [...needs] as [number, number, number] };
  }
  const winner = trickWinner(trick, table.trump);
  const won = [...table.won] as [number, number, number];
  won[winner] += 1;
  const after = [...needs] as [number, number, number];
  after[winner] -= 1;
  return { table: { ...table, hands, trick: [], won, leader: winner, turn: winner }, needs: after };
}

/** The chance this seat hits its bid if it just plays on from here. */
function chanceOfMaking(view: NinetyNineView, rng: Rng, samples: number, coherent = false): number {
  if (samples <= 0) return 0.5;
  const me = view.seat;
  const bid = view.myBid ?? 0;
  const needs = assumedNeeds(view);
  const sizes = [...view.handSizes] as [number, number, number];
  let hits = 0;
  // This seat plays for its own contract; the others are assumed middling.
  const own = [...needs] as [number, number, number];
  own[me] = bid - view.tricksWon[me];
  const sighted = coherent || (view as SightedView).sight !== undefined;
  let i = 0;
  for (; i < samples; i++) {
    if (sighted) {
      const w = imagine(view, rng, sizes, coherent);
      const won = rollout(tableFromView(view, w.hands), needsOf(w.bids, view.tricksWon), rng);
      if (won[me] === bid) hits++;
      continue;
    }
    const hands = sampleHands(view.hand, view.unseen, me, sizes, rng);
    const won = rollout(tableFromView(view, hands), own, rng);
    if (won[me] === bid) hits++;
  }
  return hits / samples;
}

/** A card's play, weighed: the pick, and each card's chance of landing the bid and expected score. */
function assessPlay(view: NinetyNineView, rng: Rng, opt: Options): Assessment<Action> {
  const legal = legalCardsFromView(view);
  const play = (card: Card): Action => ({ type: 'play', card });
  if (legal.length === 1) return { pick: play(legal[0]!), scores: null };
  if (rng() < opt.slip) return { pick: play(legal[Math.floor(rng() * legal.length)]!), scores: null };
  if (opt.playSamples <= 0) {
    const need = (view.myBid ?? 0) - view.tricksWon[view.seat];
    const hands: Card[][] = [[], [], []];
    hands[view.seat] = [...view.hand];
    const table = tableFromView(view, hands as unknown as Hands);
    return { pick: play(policyCard({ ...table, hands: table.hands }, view.seat, need, rng)), scores: null };
  }
  const { hits, points } = rateCards(view, rng, opt.playSamples, opt.coherent);
  // Best odds of landing the contract; among equals, the lowest card.
  const ranked = [...hits.entries()].sort((a, b) => b[1] - a[1] || cheapness(a[0], view.trump) - cheapness(b[0], view.trump));
  return {
    pick: play(ranked[0]![0]),
    scores: legal.map((c) => ({ action: play(c), value: points.get(c)! / opt.playSamples, odds: hits.get(c)! / opt.playSamples })),
  };
}

function agent(name: string, opt: Options): NinetyNineAgent {
  const self: NinetyNineAgent = {
    name,
    assess(view, rng) {
      return view.phase === 'play' ? assessPlay(view, rng, opt) : { pick: self.act(view, rng), scores: null };
    },
    act(view, rng) {
      switch (view.phase) {
        case 'bid': {
          const choice = chooseBid(view.hand, view.trump, view.unseen, view.leader, view.seat, rng, { samples: opt.bidSamples, coherent: opt.coherent });
          return { type: 'bid', cards: choice.cards };
        }

        case 'declare': {
          // Only worth offering when the contract already looks safe, because a
          // failed declaration pays both opponents.
          // Where premium bids call trump, it weighs each suit, and offers under the safest.
          let chance = -1;
          let trump = view.trump;
          for (const suit of offerTrumps(view)) {
            const c = chanceOfMaking({ ...view, trump: suit }, rng, Math.min(opt.playSamples, 12), opt.coherent);
            if (c > chance) [chance, trump] = [c, suit];
          }
          const alreadyHigher = view.offers.some((o) => o.declaration === 'reveal');
          if (!alreadyHigher && chance >= opt.revealAt) {
            return offerOf(view, 'reveal', trump);
          }
          const taken = view.offers.some((o) => o.declaration !== null);
          if (!taken && chance >= opt.declareAt) {
            return offerOf(view, 'declare', trump);
          }
          return { type: 'decline' };
        }

        case 'play':
          return assessPlay(view, rng, opt).pick;

        default:
          return { type: 'next' };
      }
    },
  };
  return self;
}

/** Low cards, and non-trumps, are the cheap ones to let go. */
function cheapness(card: Card, trump: Suit | null): number {
  return rankOf(card) + (trump !== null && suitOf(card) === trump ? 20 : 0);
}

/*
 * A declaration pays 30 on success and 30 to *each* opponent on failure: ±30
 * against either opponent, so a better than even chance is worth offering. The simulated
 * chance runs optimistic — the rollout policy is simpler than a real
 * opponent — so the thresholds sit above the break-even to compensate, tuned
 * against the arena until declarations came off more often than not.
 */
/** A heuristic player at chosen odds, for tools (scripts/reference-match.mts picks a match where you declare and reveal). */
export const ninetyNineAt = (name: string, opt: Options): NinetyNineAgent => agent(name, opt);
export const easyNinetyNine = agent('easy', { bidSamples: 0, playSamples: 0, declareAt: 0.95, revealAt: 1.1, slip: 0.18 });
export const mediumNinetyNine = agent('medium', { bidSamples: 8, playSamples: 10, declareAt: 0.88, revealAt: 0.98, slip: 0 });
/** Hard until phase 8 (the league's hard@1), kept for the league, the arena and old records. */
export const hardNinetyNine = agent('hard', { bidSamples: 20, playSamples: 28, declareAt: 0.82, revealAt: 0.94, slip: 0 });
/** Hard since phase 8 (hard@2): the search (search.ts, HARD_OPTIONS). */
export const hardTwoNinetyNine: NinetyNineAgent = searchAgent('hard', HARD_OPTIONS);
/** Hard with coherent imagined deals, and nothing else changed (entry 152's prediction 5). */
export const hardCoherentNinetyNine = agent('hard+coherent', { bidSamples: 20, playSamples: 28, declareAt: 0.82, revealAt: 0.94, slip: 0, coherent: true });

export function ninetyNineAgentFor(level: NinetyNineDifficulty): NinetyNineAgent {
  switch (level) {
    case 'easy':
      return easyNinetyNine;
    case 'medium':
      return mediumNinetyNine;
    case 'hard':
      return hardTwoNinetyNine;
    case 'random':
      return randomNinetyNine;
    case 'chart':
      return chartNinetyNine;
  }
}

export const NN_ARENA_AGENTS: Record<string, NinetyNineAgent> = {
  easy: easyNinetyNine,
  medium: mediumNinetyNine,
  hard: hardNinetyNine,
  hard2: hardTwoNinetyNine,
  /** A baseline that bids by static count and never simulates. */
  counter: agent('counter', { bidSamples: 0, playSamples: 0, declareAt: 2, revealAt: 2, slip: 0 }),
};

/** A deterministic agent for tests and replays. */
export function seededAgent(level: NinetyNineDifficulty, seed: number): (view: NinetyNineView) => Action {
  const a = ninetyNineAgentFor(level);
  return (view) => a.act(view, mulberry32(seed));
}

export { legalAt };
