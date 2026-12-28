// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * euchre-lab's network as a player (elnet.ts; docs/notebook.md, entry 135): the legal action with the highest
 * value, by the points head (the hand's expected point differential) or, given the win table, by its chance of
 * winning the match (`matchValues`, euchre-lab's ScoreAwareAgent). Given conventions (conventions.ts), where one
 * applies it plays the best action that keeps it.
 */
import type { Action, EuchreView } from '../../engine/euchre';
import type { Rng } from '../../engine/rng';
import type { Assessment } from '../types';
import type { EuchreAgent } from './agent';
import { conventionSpot, type Convention } from './conventions';
import { layDownBid } from './heuristic';
import { encode, legalActions, matchValues, rankActions, type ElNet, type WinTable } from './elnet';

export function elNetAgent(name: string, net: () => ElNet, table?: () => WinTable, conventions: readonly Convention[] = []): EuchreAgent {
  const assess = (view: EuchreView): Assessment<Action> => {
    if (view.phase === 'handOver' || view.phase === 'over') return { pick: { type: 'next' }, scores: null };
    const legal = legalActions(view);
    if (legal.length === 1) return { pick: legal[0]!.action, scores: null };
    const n = net();
    const f = n.features(encode(view));
    const ranked = rankActions(view, table ? matchValues(n, f, view, table()) : n.points(f));
    let pick = ranked[0]!.action;
    if (conventions.length) {
      const spot = conventionSpot(view, legal.map((l) => l.action));
      if (spot && conventions.includes(spot.convention)) pick = (ranked.find((r) => spot.keeps(r.action)) ?? ranked[0]!).action;
    }
    return { pick, scores: ranked.map((r) => ({ action: r.action, value: r.value })) };
  };
  return { name, assess, act: (view: EuchreView, _rng: Rng) => assess(view).pick };
}

/** `agent`, calling any lay-down loner it can prove first (the house rule: every AI level calls one, rules-euchre.md). */
export function withLayDown(agent: EuchreAgent): EuchreAgent {
  return {
    name: agent.name,
    act(view, rng) {
      if (view.phase === 'bid1' || view.phase === 'bid2') {
        const laying = layDownBid(view);
        if (laying) return laying;
      }
      return agent.act(view, rng);
    },
  };
}

/** The conventions the app's Hard keeps (the owner, 2026-10-14: follow the near-universal ones; notebook 136). */
export const HARD_CONVENTIONS: readonly Convention[] = ['partner-winner', 'lead-trump'];

/** The app's Hard from phase 2 (league `hard@2`): the network playing for the match, keeping the conventions, and
 *  calling any lay-down loner it can prove, as every AI level does. */
export function euchreHardTwo(net: () => ElNet, table: () => WinTable): EuchreAgent {
  return withLayDown(elNetAgent('hard', net, table, HARD_CONVENTIONS));
}
