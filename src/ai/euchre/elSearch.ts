// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * euchre-lab's network with decision-time search (docs/notebook.md, entry 136): at a card play where the network's
 * own two best options are close (by its match values), deal the hidden cards `worlds` ways consistent with what
 * this seat has seen (sampling.ts: hand sizes, voids, the upcard where it is known), play the hand out in each with
 * the network in every seat, and choose the card whose hand results are worth most for the match (the win table).
 * Everywhere else, and for bids, the network decides alone. An attempt to beat the network with search on top of it.
 */
import type { Card } from '../../engine/cards';
import { applyAction, EUCHRE_DECK, euchreView, type Action, type EuchreState, type EuchreView, type Seat } from '../../engine/euchre';
import type { Rng } from '../../engine/rng';
import type { EuchreAgent } from './agent';
import { encode, legalActions, matchUtility, matchValues, rankActions, type ElNet, type WinTable } from './elnet';
import { sampleWorld } from './sampling';

export interface SearchOptions {
  worlds: number;
  /** Search only when the network's two best match values are within this (match result units, −1 to +1). */
  gate: number;
}

/** A whole hand consistent with `v`: sampled hidden hands, and a kitty (with a plausible Dealer's discard) that keeps every seat's view right. */
function worldFrom(v: EuchreView, rng: Rng): EuchreState {
  const hands = sampleWorld(v, rng).map((h) => [...h]) as [Card[], Card[], Card[], Card[]];
  const placed = new Set<Card>([...hands.flat(), ...v.tricks.flatMap((t) => t.plays.map((p) => p.card)), ...v.trick.map((p) => p.card)]);
  const left = EUCHRE_DECK.filter((c) => !placed.has(c) && c !== v.upcard && c !== v.discard);
  const pickedUp = v.maker !== null && v.trump === v.upcard[1] && v.sittingOut !== v.dealer;
  const discard = v.discard ?? (pickedUp && !hands[v.dealer]!.includes(v.upcard) && !placed.has(v.upcard) ? v.upcard : left.shift()!);
  const kitty = pickedUp ? [...left.slice(0, 3), discard] : [v.upcard, ...left.slice(0, 3)];
  return {
    seed: 0, handIndex: 0, dealer: v.dealer, phase: v.phase, hands, kitty, upcard: v.upcard, upcardTurnedDown: v.upcardTurnedDown,
    trump: v.trump, maker: v.maker, alone: v.alone, sittingOut: v.sittingOut, dealerHoldsUpcard: hands[v.dealer]!.includes(v.upcard),
    bids: v.bids, leader: v.leader, turn: v.seat, trick: v.trick, tricks: v.tricks, handTricks: v.handTricks, score: v.score,
    results: [], winner: null, actions: [],
  };
}

/** The network's points-head choice at `s` for whoever is to move. */
function greedy(net: ElNet, s: EuchreState): Action {
  const v = euchreView(s, s.turn as Seat);
  const legal = legalActions(v);
  if (legal.length === 1) return legal[0]!.action;
  return rankActions(v, net.points(net.features(encode(v))))[0]!.action;
}

export function elSearchAgent(name: string, net: () => ElNet, table: () => WinTable, opt: SearchOptions): EuchreAgent {
  return {
    name,
    act(view, rng) {
      if (view.phase === 'handOver' || view.phase === 'over') return { type: 'next' };
      const legal = legalActions(view);
      if (legal.length === 1) return legal[0]!.action;
      const n = net();
      const t = table();
      const ranked = rankActions(view, matchValues(n, n.features(encode(view)), view, t));
      if (view.phase !== 'play' || ranked[0]!.value - ranked[1]!.value >= opt.gate) return ranked[0]!.action;
      const team = view.seat % 2;
      const totals = ranked.map(() => 0);
      for (let w = 0; w < opt.worlds; w++) {
        const world = worldFrom(view, rng);
        ranked.forEach((r, k) => {
          let s = applyAction(world, r.action);
          while (s.phase === 'play') s = applyAction(s, greedy(n, s));
          const pts = s.results.at(-1)!.points;
          totals[k]! += matchUtility(t, view, pts[team]! - pts[1 - team]!);
        });
      }
      let best = 0;
      totals.forEach((x, k) => {
        if (x > totals[best]! + 1e-9) best = k;
      });
      return ranked[best]!.action;
    },
  };
}
