// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hard's search with the network playing the playouts (docs/notebook.md, entry 142): for each card it could play,
 * imagine `worlds` deals consistent with what the table has shown (informedHands), play the hand out with the
 * network in every seat, and take the card that leaves it the fewest points on average. Hard's own ceiling is its
 * heuristic playouts (archive/ai-history.md: more deals did not help it); a better policy inside the same search is the
 * expert-iteration step, and its values are what the next network is distilled from.
 */
import type { Card } from '../../engine/cards';
import { applyAction, heartsView, legalCards, legalCardsFromView, type Action, type HeartsState, type HeartsView } from '../../engine/hearts';
import type { Rng } from '../../engine/rng';
import type { Assessment } from '../types';
import type { HeartsAgent } from './agent';
import { informedHands } from './heuristic';
import { CARD_INDEX, encode, hnetPass, type HNet } from './hnet';

/** A whole table consistent with `view`, the unseen cards dealt as `hands`; nobody else's pass is known. */
function stateFrom(view: HeartsView, hands: readonly (readonly Card[])[]): HeartsState {
  const mine = (x: readonly Card[]) => [0, 1, 2, 3].map((s) => (s === view.seat ? x : [])) as unknown as HeartsState['received'];
  return {
    seed: 0,
    handIndex: view.results.length,
    dealer: view.dealer,
    phase: 'play',
    direction: view.direction,
    hands: hands as unknown as HeartsState['hands'],
    passing: [null, null, null, null],
    received: mine(view.received),
    sent: mine(view.sent),
    leader: view.leader,
    turn: view.turn,
    trick: view.trick,
    tricks: view.tricks,
    taken: view.taken,
    heartsBroken: view.heartsBroken,
    score: view.score,
    results: view.results,
    actions: [],
    winner: null,
    rules: view.rules,
  };
}

/** The network's points-head choice for whoever is to play at `s`. */
function greedy(net: HNet, s: HeartsState): Card {
  const legal = legalCards(s, s.turn);
  if (legal.length === 1) return legal[0]!;
  const v = net.values(encode(heartsView(s, s.turn))).points;
  let pick = legal[0]!;
  for (const c of legal) if (v[CARD_INDEX.get(c)!]! > v[CARD_INDEX.get(pick)!]! + 1e-9) pick = c;
  return pick;
}

/**
 * What the hand from `s` costs the seat, every seat played by the network: its points, and, with `matchWeight`,
 * when the hand ends the match, the match itself: a win counts `matchWeight` points in its favour, a loss as many
 * against (a share for a tie), against the quarter an even table gives it.
 */
function playout(net: HNet, s: HeartsState, seat: number, matchWeight: number): number {
  let t = s;
  while (t.phase === 'play') t = applyAction(t, { type: 'play', card: greedy(net, t) });
  const points = t.results.at(-1)!.seats[seat]!.points;
  if (!matchWeight || t.phase !== 'over') return points;
  const best = Math.min(...t.score);
  const share = t.score[seat] === best ? 1 / t.score.filter((x) => x === best).length : 0;
  return points - matchWeight * (share - 0.25);
}

export interface HSearchOptions {
  worlds: number;
  /** Points a won match is worth to it, when a playout ends the match (0: it plays the hand, not the match). */
  matchWeight?: number;
  /**
   * Stop imagining further deals once the next, taking as long as the average so far, would end after this long
   * (the app: the beat, onBeat.ts); at least 2.
   */
  timeLimitMs?: number;
}

export function hsearchAgent(name: string, net: () => HNet, opt: HSearchOptions): HeartsAgent {
  const assess = (view: HeartsView, rng: Rng): Assessment<Action> => {
    const legal = legalCardsFromView(view);
    const play = (card: Card): Action => ({ type: 'play', card });
    if (legal.length === 1) return { pick: play(legal[0]!), scores: null };
    const n = net();
    const totals = legal.map(() => 0);
    const started = performance.now();
    const until = opt.timeLimitMs === undefined ? Infinity : started + opt.timeLimitMs;
    const inTime = (done: number) => {
      const t = performance.now();
      return t + (t - started) / done <= until;
    };
    let worlds = 0;
    for (; worlds < opt.worlds && (worlds < 2 || until === Infinity || inTime(worlds)); worlds++) {
      const world = stateFrom(view, informedHands(view, rng));
      legal.forEach((c, k) => (totals[k]! += playout(n, applyAction(world, play(c)), view.seat, opt.matchWeight ?? 0)));
    }
    let best = 0;
    totals.forEach((t, k) => {
      if (t < totals[best]! - 1e-9) best = k;
    });
    return { pick: play(legal[best]!), scores: legal.map((c, k) => ({ action: play(c), value: totals[k]! / worlds })) };
  };
  return {
    name,
    assess: (view, rng) => (view.phase === 'play' ? assess(view, rng) : { pick: { type: 'next' }, scores: null }),
    act(view, rng) {
      if (view.phase === 'pass') return { type: 'pass', cards: hnetPass(net(), view, { matchWeight: 0 }) };
      if (view.phase !== 'play') return { type: 'next' };
      return assess(view, rng).pick;
    },
  };
}
