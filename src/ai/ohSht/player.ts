// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t's player on the shared engine (docs/backlog.md, phase A; docs/plans/20-oh-sht.md): each decision put to
 * the engine (engine/pimc.ts) as a problem, driven only by the knobs (knobs.ts). A hand is worth the
 * engine's own `handPoints`, by the table's rules, so every judge gives the engine the deciding seat's points for the
 * hand, and a house rule about scoring changes how it bids with nothing said here.
 *
 * - **The bid**: every legal bid on the same imagined deals. In each, the seats still to bid bid by the count (the
 *   Dealer stuck), then the hand is played out by the policy in every seat, each playing to its own bid; a bid is
 *   worth its points where it was made. So it weighs both how likely a bid is and what it scores.
 * - **A card**: every legal card on the same imagined deals, each played out to the end of the hand by the policy.
 *
 * Among equals the policy's own card, and the count's own bid, are played: when nothing can save a bid, it still
 * plays like a person would.
 */
import type { Card } from '../../engine/cards';
import { eldest, handPoints, legalBidsFromView, legalCardsFromView, voidsFromTricks, type Action, type OhShtView, type Seat } from '../../engine/ohSht';
import type { Rng } from '../../engine/rng';
import { best, choose, evaluate, now, type Problem, type Rated } from '../engine/pimc';
import type { Assessment } from '../types';
import { countBid, imagineHands, ownTricks, playIdx, playOut, policyCard, simFrom, toCard, toIdx } from './heuristic';
import type { OhShtKnobs } from './knobs';

export interface OhShtAgent {
  readonly name: string;
  act(view: OhShtView, rng: Rng): Action;
  assess(view: OhShtView, rng: Rng): Assessment<Action>;
}

/**
 * A slip, Oh Sh*t's way. Judgements here are a few round numbers (by the Standard scoring, 0 or 10 plus a bid), so candidates often tie exactly, and the
 * engine's `choose` would draw among the tied at random, which throws away the policy's (or the count's) choice
 * among them. So a slip goes only to a candidate that looked worse; among those tied with the best, the preferred one
 * stands. At 0 slips it is `best`, and draws nothing.
 */
export function slip<C>(rated: readonly Rated<C>[], rng: Rng, slips: number, prefer: C): C {
  const pick = best(rated, { prefer });
  if (!(slips > 0) || rated.length < 2) return pick;
  let top = -Infinity;
  for (const r of rated) if (r.value > top) top = r.value;
  return choose(rated.filter((r) => r.candidate === pick || r.value < top), rng, slips, { prefer });
}

/** On a clock, the fewest deals a card or a bid is judged on. */
const MIN_DEALS = 6;

/** `n` imagined deals of the other hands, each drawn when the engine reaches it. */
function* imagined(view: OhShtView, rng: Rng, n: number, reads: boolean): Generator<Card[][]> {
  const voids = voidsFromTricks(view.tricks, view.trick, view.rules.seats);
  for (let i = 0; i < n; i++) yield imagineHands(view, rng, reads, voids);
}

/**
 * Every seat's bid in an imagined deal where `me` bids `mine`: the bids made so far, and the count's for each seat
 * still to bid after `me`, in turn round to the Dealer, who is stuck.
 */
export function bidsFor(view: OhShtView, hands: readonly (readonly Card[])[], mine: number): number[] {
  const bids = [...view.bids] as (number | null)[];
  const me = view.seat;
  const n = view.rules.seats;
  bids[me] = mine;
  for (let s = (me + 1) % n; bids[s] === null; s = (s + 1) % n) {
    bids[s] = countBid(hands[s]!, view.trump, view.size, bids, s as Seat, view.dealer);
    if (s === view.dealer) break;
  }
  return bids.map((b) => b ?? 0);
}

/** The policy's own card, from the seat's hand alone (the policy is fair: no other hand matters to it). */
function policyChoice(view: OhShtView): Card {
  const hands: Card[][] = view.handSizes.map(() => []);
  hands[view.seat] = [...view.hand];
  return toCard(policyCard(simFrom(view, hands, view.bids.map((b) => b ?? 0))));
}

function assessBid(view: OhShtView, rng: Rng, k: OhShtKnobs, deadline: number | null): Assessment<Action> {
  const legal = legalBidsFromView(view);
  const bid = (n: number): Action => ({ type: 'bid', bid: n });
  const count = countBid(view.hand, view.trump, view.size, view.bids, view.seat, view.dealer, ownTricks);
  if (legal.length === 1) return { pick: bid(legal[0]!), scores: null };
  if (k.bidDeals <= 0) return { pick: bid(count), scores: null };
  const me = view.seat;
  const problem: Problem<Card[][], number> = {
    candidates: legal,
    deals: imagined(view, rng, k.bidDeals, k.reads),
    judge: (hands, n) => {
      const sim = simFrom(view, hands, bidsFor(view, hands, n));
      sim.turn = eldest(view.dealer, view.rules.seats);
      playOut(sim);
      return { value: handPoints(n, sim.won[me]!, view.size, view.rules), made: sim.won[me] === n };
    },
  };
  const rated = evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: MIN_DEALS } })!;
  return { pick: bid(slip(rated, rng, k.slips, count)), scores: rated.map((x) => ({ action: bid(x.candidate), value: x.value, odds: x.made })) };
}

function assessPlay(view: OhShtView, rng: Rng, k: OhShtKnobs, deadline: number | null): Assessment<Action> {
  const legal = legalCardsFromView(view);
  const play = (card: Card): Action => ({ type: 'play', card });
  if (legal.length === 1) return { pick: play(legal[0]!), scores: null };
  const mine = policyChoice(view);
  if (k.deals <= 0) return { pick: play(mine), scores: null };
  const me = view.seat;
  const bids = view.bids.map((b) => b ?? 0);
  const problem: Problem<Card[][], Card> = {
    candidates: legal,
    deals: imagined(view, rng, k.deals, k.reads),
    judge: (hands, card) => {
      const sim = simFrom(view, hands, bids);
      playIdx(sim, toIdx(card));
      playOut(sim);
      return handPoints(bids[me]!, sim.won[me]!, view.size, view.rules);
    },
  };
  const rated = evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: MIN_DEALS } })!;
  return { pick: play(slip(rated, rng, k.slips, mine)), scores: rated.map((x) => ({ action: play(x.candidate), value: x.value })) };
}

/** Oh Sh*t on the engine, at the given knobs (a preset from knobs.ts, or the knob sheet's). */
export function ohShtPlayer(name: string, k: OhShtKnobs): OhShtAgent {
  const until = () => (k.thinkMs === null ? null : now() + k.thinkMs);
  const self: OhShtAgent = {
    name,
    assess(view, rng) {
      if (view.phase === 'bid') return assessBid(view, rng, k, until());
      if (view.phase === 'play') return assessPlay(view, rng, k, until());
      return { pick: { type: 'next' }, scores: null };
    },
    act: (view, rng) => self.assess(view, rng).pick,
  };
  return self;
}
