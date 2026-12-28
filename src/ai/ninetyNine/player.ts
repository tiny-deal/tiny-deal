// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's player on the shared engine (docs/backlog.md, phase A; docs/plans/19-one-engine.md): each decision
 * put to the engine (engine/pimc.ts) as a problem, driven only by the knobs (knobs.ts).
 *
 * - **A card**: every legal card judged on the same imagined deals, each played out by the policy (or solved
 *   exactly at the very end), and the best mean played.
 * - **The bid**: all 220 set-asides halved over rounds of fresh imagined deals, each opponent dealt twelve and
 *   setting aside by the static count.
 * - **The declaration round**: for a revelation, then a declaration, each trump's imagined chance of making the bid
 *   and its expected worth; it offers under the trump worth most when that chance reaches the knob's odds.
 *
 * At the Hard preset it is Hard v2 (search.ts, HARD_OPTIONS), and spends the random stream as Hard v2 does: the
 * league holds the two to one fingerprint.
 */
import type { Card, Suit } from '../../engine/cards';
import { legalCardsFromView, offerOf, offerTrumps, PREMIUM, type Action, type NinetyNineView } from '../../engine/ninetyNine';
import { shuffle, type Rng } from '../../engine/rng';
import { best, choose, evaluate, halving, now, type Problem, type Verdict } from '../engine/pimc';
import type { Assessment } from '../types';
import { cardsLeft, copy, handPoints, makeDeal, play, playOut, relative, solve, staticSetAside, SUIT_INDEX, suitIdx, toCard, toIdx, type Deal, type PolicyOptions } from './fast';
import type { NinetyNineKnobs } from './knobs';
import type { OfferOdds, SearchAgent } from './search';
import { drawWorld, toDeal, TRIPLES, type World } from './worlds';

const points = new Float64Array(3);
const scratch = new Float64Array(3);

/** What a deal's points are worth to `me`, by the knobs' objective. */
function worthOf(p: Float64Array, me: number, k: NinetyNineKnobs): number {
  return k.objective === 'points' ? p[me]! : relative(p, scratch)[me]!;
}

/** A finished deal's worth to `me`. */
const worth = (d: Deal, me: number, k: NinetyNineKnobs): number => worthOf(handPoints(d, points), me, k);

/** The deal played on from here: exactly once few enough cards are left, by the policy otherwise. */
function finish(d: Deal, me: number, rng: Rng, k: NinetyNineKnobs, policy: PolicyOptions): number {
  if (k.exactEnd > 0 && cardsLeft(d, d.turn) <= k.exactEnd) return worthOf(solve(d, me), me, k);
  return worth(playOut(d, rng, policy), me, k);
}

/** The imagined deals for a decision, drawn before any is judged. */
const worldsFor = (view: NinetyNineView, rng: Rng, k: NinetyNineKnobs): World[] => Array.from({ length: k.deals }, () => drawWorld(view, rng, k.coherentBids));

/** Each legal card, judged on the same imagined deals. */
function rateCards(view: NinetyNineView, rng: Rng, k: NinetyNineKnobs, policy: PolicyOptions, deadline: number | null) {
  const legal = legalCardsFromView(view);
  // Each imagined deal is made ready to play once; each card plays on a copy of it.
  const deals = worldsFor(view, rng, k).map((w) => toDeal(view, w));
  const problem: Problem<Deal, Card> = {
    candidates: legal,
    deals,
    judge: (base, card, r) => {
      const d = copy(base);
      play(d, toIdx(card));
      return finish(d, view.seat, r, k, policy);
    },
  };
  return evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: MIN_DEALS } })!;
}

/** As declarer, under the deal's trump or, where premium bids call it, under each: the imagined chance of making the bid, and the deal's worth. */
function declarationOdds(view: NinetyNineView, rng: Rng, k: NinetyNineKnobs, policy: PolicyOptions, declaration: 'declare' | 'reveal', deadline: number | null): OfferOdds {
  const me = view.seat;
  const problem: Problem<World, Suit | null> = {
    candidates: offerTrumps(view),
    deals: worldsFor(view, rng, k),
    judge: (w, suit, r): Verdict => {
      const d = playOut(toDeal(view, w, suit, me, PREMIUM[declaration]), r, policy);
      return { value: worth(d, me, k), made: d.won[me] === d.bids[me] };
    },
  };
  // Unclocked, candidate by candidate, as Hard v2 did; on a clock, deal by deal.
  const opt = deadline === null ? { order: 'candidates' as const } : { clock: { deadline, minDeals: MIN_DEALS } };
  return evaluate(problem, rng, opt)!.map((x) => ({ suit: x.candidate, chance: x.made, value: x.value }));
}

/** An opponent dealt twelve from the unseen cards, setting three aside by the static count. */
interface BidDeal {
  hands: Card[][];
  bids: number[];
}

/** The bid: every set-aside of the twelve, halved over rounds of fresh imagined deals. */
function rankSetAsides(view: NinetyNineView, rng: Rng, k: NinetyNineKnobs, policy: PolicyOptions, firstRound?: { aside: Card[]; value: number; n: number }[], deadline: number | null = null) {
  const me = view.seat;
  const hand = view.hand;
  const trump = view.trump === null ? -1 : SUIT_INDEX[view.trump];
  const draw = (r: Rng): BidDeal => {
    const pool = shuffle(view.unseen, r);
    const hands: Card[][] = [[], [], []];
    const bids = [0, 0, 0];
    let i = 0;
    for (let s = 0; s < 3; s++) {
      if (s === me) continue;
      const twelve = pool.slice(i, i + 12).map(toIdx);
      i += 12;
      const aside = staticSetAside(twelve, trump);
      bids[s] = aside.reduce((n, c) => n + suitIdx(c), 0);
      hands[s] = twelve.filter((c) => !aside.includes(c)).map(toCard);
    }
    return { hands, bids };
  };
  const judge = (deal: BidDeal, [a, b, c]: readonly [number, number, number], r: Rng): number => {
    const hands = deal.hands.map((h, s) => (s === me ? hand.filter((_, x) => x !== a && x !== b && x !== c) : h));
    const bids = deal.bids.map((n, s) => (s === me ? suitIdx(toIdx(hand[a]!)) + suitIdx(toIdx(hand[b]!)) + suitIdx(toIdx(hand[c]!)) : n));
    const d = makeDeal(hands, { trump: view.trump, leader: view.leader, turn: view.leader, trick: [], won: [0, 0, 0], bids, declarer: -1, premium: 0 });
    return worth(playOut(d, r, policy), me, k);
  };
  const rounds = k.bidDeals.map((deals, i) => ({ deals, keep: k.bidKeep[i] ?? 1 }));
  const aside = ([a, b, c]: readonly [number, number, number]) => [hand[a]!, hand[b]!, hand[c]!];
  const ranked = halving(TRIPLES, rounds, draw, judge, rng, (round, rated) => {
    // The first round meets every set-aside: a record of it all, for a teacher's coverage of the poor ones too.
    if (firstRound && round === 0) for (const x of rated) firstRound.push({ aside: aside(x.candidate), value: x.value, n: x.n });
  }, deadline === null ? null : { deadline, minDeals: MIN_BID_DEALS });
  return ranked.map((x) => ({ aside: aside(x.candidate), value: x.value, n: x.n }));
}

/** On a clock, the fewest deals a card or a trump is judged on, and every set-aside in the bid. */
const MIN_DEALS = 24;
const MIN_BID_DEALS = 8;

/** Ninety-Nine on the engine, at the given knobs (a preset from knobs.ts, or the knob sheet's). */
export function ninetyNinePlayer(name: string, k: NinetyNineKnobs): SearchAgent {
  const policy: PolicyOptions = { jitter: k.jitter, spoil: k.spoil };
  const until = () => (k.thinkMs === null ? null : now() + k.thinkMs);
  const playCard = (card: Card): Action => ({ type: 'play', card });
  const assessPlay = (view: NinetyNineView, rng: Rng): Assessment<Action> => {
    const legal = legalCardsFromView(view);
    if (legal.length === 1) return { pick: playCard(legal[0]!), scores: null };
    const rated = rateCards(view, rng, k, policy, until());
    return { pick: playCard(choose(rated, rng, k.slips)), scores: rated.map((x) => ({ action: playCard(x.candidate), value: x.value })) };
  };
  const self: SearchAgent = {
    name,
    assessBid: (view, rng, firstRound) => rankSetAsides(view, rng, k, policy, firstRound, until()),
    assessOffer(view, rng) {
      // Both declarations share the decision's time, half each.
      const start = now();
      const half = (j: number) => (k.thinkMs === null ? null : start + (k.thinkMs * (j + 1)) / 2);
      let reveal: OfferOdds | null = null;
      let declare: OfferOdds | null = null;
      const bestOf = (odds: OfferOdds) => odds[best(odds.map((x, i) => ({ candidate: i, total: x.value, value: x.value, made: x.chance, shown: 0, n: 1 })))]!;
      if (k.revealAt <= 1) {
        reveal = declarationOdds(view, rng, k, policy, 'reveal', half(0));
        const top = bestOf(reveal);
        if (top.chance >= k.revealAt) return { reveal, declare, answer: offerOf(view, 'reveal', top.suit) };
      }
      if (k.declareAt <= 1) {
        declare = declarationOdds(view, rng, k, policy, 'declare', half(1));
        const top = bestOf(declare);
        if (top.chance >= k.declareAt) return { reveal, declare, answer: offerOf(view, 'declare', top.suit) };
      }
      return { reveal, declare, answer: { type: 'decline' } };
    },
    assess(view, rng) {
      return view.phase === 'play' ? assessPlay(view, rng) : { pick: self.act(view, rng), scores: null };
    },
    act(view, rng): Action {
      switch (view.phase) {
        case 'bid': {
          const ranked = rankSetAsides(view, rng, k, policy, undefined, until());
          if (!(k.slips > 0)) return { type: 'bid', cards: ranked[0]!.aside };
          // A slip among the set-asides still in at the end, by how much worse each looked.
          const rated = ranked.map((x, i) => ({ candidate: i, total: x.value * x.n, value: x.value, made: 0, shown: 0, n: x.n }));
          return { type: 'bid', cards: ranked[choose(rated, rng, k.slips)]!.aside };
        }
        case 'declare':
          // Offers are answered at once: nobody's answer is seen before its own is given.
          return self.assessOffer(view, rng).answer;
        case 'play':
          return assessPlay(view, rng).pick;
        default:
          return { type: 'next' };
      }
    },
  };
  return self;
}
