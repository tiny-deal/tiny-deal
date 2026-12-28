// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre's player on the shared engine (docs/backlog.md, phase A; docs/plans/19-one-engine.md): each decision put to
 * the engine (engine/pimc.ts) as a problem, driven only by the knobs (knobs.ts).
 *
 * - **A call**: each way to call (the upcard's suit in the first round, each other suit in the second; alone or
 *   with its partner) weighed by its own imagined deals, each solved double-dummy for the points it makes. It calls
 *   the best when that is worth at least `callAt`, and goes alone when a loner beats playing with its partner by
 *   `lonerMargin`. A lay-down it can prove, it always calls alone, as every level does.
 * - **A card**: every legal card solved double-dummy on the same imagined deals, the most tricks for its side
 *   played, the cheapest among equals. A deal the solver cannot finish is left out whole.
 *
 * At the Hard preset it is the search Hard (agent.ts, the league's hard@1), and spends the random stream as it does:
 * the league holds the two to one fingerprint.
 */
import { suitOf, type Card, type Suit } from '../../engine/cards';
import { callableSuits, legalCardsFromView, partnerOf, teamOf, type Action, type EuchreView } from '../../engine/euchre';
import type { Rng } from '../../engine/rng';
import { choose, evaluate, now, type Problem } from '../engine/pimc';
import type { Assessment } from '../types';
import { netPoints, openingPosition, pointsFor, type EuchreAgent } from './agent';
import { chooseDiscard, discardFor, heuristicBid, layDownBid } from './heuristic';
import type { EuchreKnobs } from './knobs';
import { sampleWorld } from './sampling';
import { EuchreSolver, orderKey, solveForTeam, type Hands, type Position } from './solver';

/** `n` imagined deals, each drawn when the engine reaches it; with the suits shown out of kept, or forgotten. */
function* imagined(view: EuchreView, rng: Rng, n: number, reads: boolean): Generator<Hands> {
  const seen = reads ? view : { ...view, voids: view.voids.map(() => []) };
  for (let i = 0; i < n; i++) yield sampleWorld(seen, rng);
}

/** The points this seat's side expects if it calls `trump` now (alone or not), over its own imagined deals. */
function expectedPoints(view: EuchreView, trump: Suit, alone: boolean, pickUp: boolean, k: EuchreKnobs, rng: Rng, deadline: number | null = null): number {
  const team = teamOf(view.seat);
  const sittingOut = alone ? partnerOf(view.seat) : null;
  const problem: Problem<Hands, boolean> = {
    candidates: [alone],
    deals: imagined(view, rng, k.bidDeals, k.reads),
    judge: (hands) => {
      const sampled = hands.map((h) => [...h]) as [Card[], Card[], Card[], Card[]];
      if (pickUp && view.dealer !== sittingOut) {
        // The dealer picks up the upcard and sheds their weakest card.
        const withUp = [...sampled[view.dealer]!, view.upcard];
        const discard = chooseDiscard(withUp, trump);
        sampled[view.dealer] = withUp.filter((c) => c !== discard);
      }
      const pos = openingPosition(sampled as unknown as Hands, trump, view.dealer, sittingOut);
      return pointsFor(solveForTeam(pos, team, new EuchreSolver()) ?? 2, alone);
    },
  };
  return evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: MIN_BID_DEALS } })![0]!.value;
}

/** Every legal card on the same imagined deals: its side's tricks to decide by, and the hand's points to show. */
function rateCards(view: EuchreView, legal: readonly Card[], k: EuchreKnobs, rng: Rng, deadline: number | null = null) {
  const me = view.seat;
  const trump = view.trump!;
  const team = teamOf(me);
  // One solver a deal, asked about each card.
  let at: Hands | null = null;
  let solver = new EuchreSolver();
  let pos: Position | null = null;
  let left = 0;
  const problem: Problem<Hands, Card> = {
    candidates: legal,
    deals: imagined(view, rng, k.playDeals, k.reads),
    judge: (hands, card) => {
      if (hands !== at) {
        at = hands;
        solver = new EuchreSolver();
        pos = { hands, trump, trick: view.trick, turn: me, sittingOut: view.sittingOut };
        left = Math.max(...hands.map((h, s) => (s === view.sittingOut ? 0 : h.length)));
      }
      // Over budget (out of time), a deal's values are partial: the engine leaves the whole deal out.
      const v = solver.valueAfter(pos!, card);
      if (v === null) return null;
      const ours = team === 0 ? v : left - v;
      return { value: ours, shown: netPoints(view, team, view.handTricks[team] + ours) };
    },
  };
  const rated = evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: MIN_PLAY_DEALS } })!;
  return { rated, pick: choose(rated, rng, k.slips, { rank: (a, b) => orderKey(a, trump) - orderKey(b, trump) }) };
}

/** On a clock, the fewest deals a call and a card are judged on. */
const MIN_BID_DEALS = 6;
const MIN_PLAY_DEALS = 4;

/** Euchre on the engine, at the given knobs (a preset from knobs.ts, or the knob sheet's). */
export function euchrePlayer(name: string, k: EuchreKnobs): EuchreAgent {
  const assess = (view: EuchreView, rng: Rng): Assessment<Action> => {
    const me = view.seat;
    // On a clock, each way to call gets an even share of the time, in turn, so the last is not starved.
    const start = now();
    const share = (j: number, n: number) => (k.thinkMs === null ? null : start + (k.thinkMs * (j + 1)) / n);
    if (view.phase === 'bid1' || view.phase === 'bid2') {
      const laying = layDownBid(view);
      if (laying) return { pick: laying, scores: null };
      if (k.bidding === 'count') return { pick: heuristicBid(view), scores: null };
    }
    switch (view.phase) {
      case 'bid1': {
        const trump = suitOf(view.upcard);
        const withPartner = expectedPoints(view, trump, false, true, k, rng, share(0, 2));
        const alone = expectedPoints(view, trump, true, true, k, rng, share(1, 2));
        const scores = [
          { action: { type: 'orderUp', alone: false } as Action, value: withPartner },
          { action: { type: 'orderUp', alone: true } as Action, value: alone },
          { action: { type: 'pass' } as Action, value: null },
        ];
        if (Math.max(withPartner, alone) < k.callAt) return { pick: { type: 'pass' }, scores };
        return { pick: { type: 'orderUp', alone: alone > withPartner + k.lonerMargin }, scores };
      }
      case 'bid2': {
        let bestSuit: Suit | null = null;
        let top = -Infinity;
        let bestAlone = false;
        const scores: { action: Action; value: number | null }[] = [];
        const suits = callableSuits({ upcard: view.upcard } as never);
        for (const [j, s] of suits.entries()) {
          const withPartner = expectedPoints(view, s, false, false, k, rng, share(2 * j, 2 * suits.length));
          const alone = expectedPoints(view, s, true, false, k, rng, share(2 * j + 1, 2 * suits.length));
          scores.push({ action: { type: 'call', suit: s, alone: false }, value: withPartner }, { action: { type: 'call', suit: s, alone: true }, value: alone });
          const v = Math.max(withPartner, alone);
          if (v > top) {
            top = v;
            bestSuit = s;
            bestAlone = alone > withPartner + k.lonerMargin;
          }
        }
        // The dealer is stuck: it may not pass the second round.
        if (me !== view.dealer) scores.push({ action: { type: 'pass' }, value: null });
        if (top < k.callAt && me !== view.dealer) return { pick: { type: 'pass' }, scores };
        return { pick: { type: 'call', suit: bestSuit!, alone: bestAlone }, scores };
      }
      case 'discard':
        return { pick: { type: 'discard', card: discardFor(view) }, scores: null };
      case 'play': {
        const legal = legalCardsFromView(view);
        if (legal.length === 1) return { pick: { type: 'play', card: legal[0]! }, scores: null };
        const { rated, pick } = rateCards(view, legal, k, rng, share(0, 1));
        const scores = rated.map((x) => ({ action: { type: 'play', card: x.candidate } as Action, value: x.n === 0 ? null : x.shown }));
        return { pick: { type: 'play', card: pick }, scores };
      }
      case 'handOver':
        return { pick: { type: 'next' }, scores: null };
      default:
        throw new Error('no action in phase ' + view.phase);
    }
  };
  return { name, assess, act: (view, rng) => assess(view, rng).pick };
}
