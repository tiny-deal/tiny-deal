// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Information-set Monte Carlo tree search for the building phase
 * (docs/notebook.md, entries 64 and 84), with the card count as its
 * evaluation: single-observer ISMCTS (Cowling, Powley and Whitehouse, 2012).
 *
 * PIMC (Hard v2, count) searches each imagined deal on its own and averages
 * the verdicts, so every deal's search may assume it knows the hidden cards.
 * Here one tree is grown for the whole decision. Each iteration imagines a
 * fresh deal that fits what the mover can see, walks the tree using only the
 * moves legal in that deal, adds one new node, scores it, and passes the
 * score back up. A node is a sequence of plays as the mover would see it:
 * the cards played, and after each building trick the card the mover drew
 * and the new face-up card. Deals that look alike to the mover share a
 * node, so the tree cannot plan a different card for each imagined deal.
 *
 * - Selection: UCB1 with availability counts (a move is scored against the
 *   number of visits in which it was legal, since the opponent's moves
 *   depend on a hand the tree does not know).
 * - Evaluation: the card count, for whoever is to move at the root, after
 *   finishing a half-played trick by the count's own rule; the exact solver
 *   once building is over.
 * - The choice: the root move tried most often.
 *
 * The opponent's moves are chosen from the mover's point of view (they sit
 * in the mover's tree), which is the single-observer simplification.
 */
import { report, trace, tracing } from './probe';
import type { Card } from '../engine/cards';
import { legalPlays, legalPlaysFromView, playCard, TRICKS_TO_WIN, viewFor, type GameState, type PlayerId, type PlayerView } from '../engine/germanWhist';
import type { Rng } from '../engine/rng';
import { blindChoice } from './blindPlayer';
import { greedyCard } from './countSearch';
import { blindChance, blindOf } from './eval/blind';
import { FastSolver } from './fastSolver';
import { solveNowChance, solveNowTricks } from './eval/solveNow';
import { COUNT_WEIGHTS, countChance, type Weights } from './eval/model';
import { heuristicChoice } from './heuristic';
import { distinctCards, imagine, playOut, SETTLED, voidCaps } from './sampling';

export interface IsmctsOptions {
  /** Imagined deals walked through the tree per decision (one new node each). */
  iterations: number;
  /** UCB1's exploration constant: higher tries more moves, lower trusts the leader sooner. */
  c: number;
  /** The card count's weights (eval/model.ts). */
  weights?: Weights;
  /**
   * How a new node is scored: by the card count (the default), or by a blind playout, this player finishing the
   * building phase for both sides from each seat's own view of the imagined deal, then Solve (notebook 95).
   */
  leaf?: (view: PlayerView) => Card;
  /**
   * Score a new node by BlindCount (eval/blind.ts) instead: each tree's owner prices the position from what they
   * would know at it, not from the imagined deal's hidden cards (notebook 105). A half-played trick is finished by
   * BlindCount's own rule first. With multiple observers each tree is scored by its own owner's view, so the two
   * trees no longer share one reward.
   */
  blind?: boolean;
  /**
   * Single observer (the default): one tree, keyed by what the mover at the root learns, in which the opponent's
   * moves are chosen too. Multiple observers: a tree for each player, keyed by what that player learns, and each
   * player chooses from their own.
   */
  observer?: 'single' | 'multi';
  /**
   * Score a new node by SolveNow (eval/solveNow.ts; notebook 115): a half-played trick finished by the count's own
   * rule, then the scoring tricks the root would take, out of 13, if building ended there, solved exactly on the
   * pass's imagined deal; at the end of building, the exact scoring tricks.
   */
  solveNow?: boolean;
  /**
   * With `solveNow`, score the leaf by SolveNow's tricks made a chance of winning (eval/solveNow.ts,
   * solveNowChance; notebook 122) instead of tricks out of 13: the rewards the exploration constant was set for.
   */
  solveNowChance?: boolean;
  /**
   * The owner's Mecha (notebook 123): the root's first layer seeded before any pass, by a cheap pricing of each
   * card the root player might play (`values`, each a chance of winning, the rewards' unit): every root card
   * starts with `visits` virtual visits at its price, so the passes begin where the pricing points and only the
   * search's own visits can move them off it. The opponent's tree is not seeded.
   */
  prior?: { values: (view: PlayerView, candidates: readonly Card[], rng: Rng) => Map<Card, number>; visits: number };
  /**
   * On a slow device (the app's lab opponents, notebook 104; the league never sets it): stop after this long,
   * once at least `MIN_ITERATIONS` passes are done, and choose from the tree as it stands.
   */
  timeLimitMs?: number;
}

export const ISMCTS: IsmctsOptions = { iterations: 2000, c: 0.7 };

/** The fewest passes a time-limited search chooses from. */
const MIN_ITERATIONS = 200;
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

interface Node {
  /** Visits, and the total reward to the player who made the move into this node. */
  n: number;
  w: number;
  /** Visits to the parent in which this node's move was legal. */
  avail: number;
  /** Children: by card for a move; by "~drawn/face-up" after a building trick ends. */
  kids: Map<string, Node>;
}

const fresh = (): Node => ({ n: 0, w: 0, avail: 0, kids: new Map() });

/** What `seat` learns when a building trick ends: the card they drew, and the new face-up card. */
function outcome(s: GameState, seat: PlayerId): string {
  const t = s.tricks[s.tricks.length - 1]!;
  const drew = t.winner === seat ? t.faceUp : t.faceDown;
  return `~${drew}/${s.stock[0] ?? ''}`;
}

/**
 * A tree flattened for a game book, breadth first: each node as [parent's index, its key, visits, the root
 * player's mean reward through it, availability, who moved into it (-1 for what a trick's end shows)], the root
 * first. A trick's end is never on a pass's path, so its visits and reward are its moves'. A node visited fewer
 * than `least` times is left out, with everything under it.
 */
type Flat = [number, string, number, number, number, number];
function flatTree(top: Node, root: PlayerId, movers: Map<Node, PlayerId>, least: number): Flat[] {
  // Visits and the root's total reward, a trick's end summed from its moves.
  const tally = (node: Node): [number, number] => {
    const m = movers.get(node);
    if (m !== undefined) return [node.n, m === root ? node.w : node.n - node.w];
    let n = 0, w = 0;
    for (const kid of node.kids.values()) {
      const [kn, kw] = tally(kid);
      n += kn;
      w += kw;
    }
    return [n, w];
  };
  const [n0, w0] = tally(top);
  const out: Flat[] = [[-1, '', top.n, n0 ? +(w0 / n0).toFixed(4) : 0, 0, -1]];
  const queue: [Node, number][] = [[top, 0]];
  while (queue.length) {
    const [node, at] = queue.shift()!;
    for (const [key, kid] of node.kids) {
      const [n, w] = tally(kid);
      if (n < least) continue;
      out.push([at, key, n, +(w / n).toFixed(4), kid.avail, movers.get(kid) ?? -1]);
      queue.push([kid, out.length - 1]);
    }
  }
  return out;
}

/** Each root card's visits and mean reward, from `view`'s seat. */
export function searchTree(view: PlayerView, rng: Rng, opt: IsmctsOptions, candidates: readonly Card[]): Map<Card, { n: number; mean: number }> {
  const root = view.player;
  const weights = opt.weights ?? COUNT_WEIGHTS;
  const caps = voidCaps(view);
  // The trees' owners: the root player alone, or both players.
  const owners: PlayerId[] = opt.observer === 'multi' ? [root, (1 - root) as PlayerId] : [root];
  const tops = owners.map(() => fresh());
  const solved = new Map<string, number>();
  let solver: FastSolver | null = null;

  /** The root player's chance at the end of building, by Solve (the count if the solver runs out). */
  const solve = (s: GameState): number => {
    const key = `${s.hands[0].join('')}|${s.hands[1].join('')}|${s.leader}`;
    let v = solved.get(key);
    if (v === undefined) {
      // One solver for the whole decision: its table is true for any question with this trump, so endings share work.
      solver ??= new FastSolver(s.trump, SETTLED.budget);
      const make = solver.canForce(s.hands, s.leader, TRICKS_TO_WIN);
      const win = make === null ? null : s.leader === root ? make : !make;
      v = win === null ? countChance({ hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: s.leader }, root, weights) : win ? 1 : 0;
      solved.set(key, v);
    }
    return v;
  };

  const nowKnown = new Map<string, number>();
  /** The root's scoring tricks, out of 13, if the scoring phase began at `s` (a complete trick). */
  const solvedNow = (s: GameState): number => {
    const key = `${s.hands[0].join('')}|${s.hands[1].join('')}|${s.leader}`;
    let v = nowKnown.get(key);
    if (v === undefined) {
      solver ??= new FastSolver(s.trump, SETTLED.budget);
      const t = solveNowTricks(s, root, solver);
      v =
        t === null
          ? countChance({ hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: s.leader, others: s.stock }, root, weights)
          : opt.solveNowChance
            ? solveNowChance(t, s.phase === 'build' ? s.tricks.length + 1 : 14)
            : t / 13;
      nowKnown.set(key, v);
    }
    return v;
  };

  /** The root player's chance at a leaf. */
  const value = (s0: GameState): number => {
    let s = s0;
    if (opt.solveNow) {
      if (s.phase === 'build' && s.trick.length === 1) s = playCard(s, greedyCard(s, weights));
      return solvedNow(s);
    }
    if (opt.leaf && s.phase === 'build') return solve(playOut(s, opt.leaf));
    if (s.phase === 'build' && s.trick.length === 1) s = playCard(s, greedyCard(s, weights));
    if (s.phase === 'build') return countChance({ hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: s.leader, others: s.stock }, root, weights);
    return solve(s);
  };

  /**
   * The root player's chance at a leaf as each tree's owner sees it: the same for every tree, except by BlindCount,
   * where each owner prices the position from their own view of it.
   */
  const rewards = (s0: GameState): number[] => {
    if (opt.blind && s0.phase === 'build') {
      const s = s0.trick.length === 1 ? playCard(s0, blindChoice(viewFor(s0, s0.turn))) : s0;
      if (s.phase === 'build')
        return owners.map((o) => {
          const p = blindChance(blindOf(viewFor(s, o)), weights);
          return o === root ? p : 1 - p;
        });
      const r = solve(s);
      return owners.map(() => r);
    }
    const r = value(s0);
    return owners.map(() => r);
  };

  // For a game book (probe.ts): every pass's root card, how deep it went, and the reward it brought back.
  const passes: [Card, number, number][] | null = tracing() ? [] : null;
  const movers: Map<Node, PlayerId> | null = tracing() ? new Map() : null;
  // A Mecha's seeded first layer: each root card in the root player's tree, visited `visits` times at its price.
  if (opt.prior) {
    const price = opt.prior.values(view, candidates, rng);
    trace('prior', () => ({ candidates, values: candidates.map((c) => +(price.get(c) ?? 0.5).toFixed(4)), visits: opt.prior!.visits }));
    for (const c of candidates) {
      const v = opt.prior.visits;
      const node: Node = { n: v, w: v * (price.get(c) ?? 0.5), avail: v, kids: new Map() };
      tops[0]!.kids.set(c, node);
      movers?.set(node, root);
    }
  }
  const deadline = opt.timeLimitMs === undefined ? Infinity : now() + opt.timeLimitMs;
  for (let it = 0; it < opt.iterations; it++) {
    // The clock is read every 16 passes, and only once the fewest a choice is made from are done.
    if (it >= MIN_ITERATIONS && (it & 15) === 0 && now() > deadline) break;
    const world = imagine(view, rng, caps);
    if (!world) continue;
    let s = world;
    const cur = [...tops];
    const paths: { node: Node; mover: PlayerId }[][] = owners.map(() => []);
    let leaf = false;
    let first: Card | null = null;
    let plies = 0;
    while (s.phase === 'build' && !leaf) {
      const mover = s.turn;
      // The mover chooses in their own tree (single observer: the one tree).
      const own = owners.length === 1 ? 0 : owners.indexOf(mover);
      const node = cur[own]!;
      const legal = node === tops[0] && mover === root ? candidates : [...new Set(legalPlays(s, mover))];
      const untried: Card[] = [];
      for (const c of legal) {
        const k = node.kids.get(c);
        if (k) k.avail++;
        else untried.push(c);
      }
      let card: Card;
      if (untried.length) {
        card = untried[Math.floor(rng() * untried.length)]!;
        node.kids.set(card, { ...fresh(), avail: 1 });
        leaf = true;
      } else {
        let best = -Infinity;
        card = legal[0]!;
        for (const c of legal) {
          const k = node.kids.get(c)!;
          const ucb = k.w / k.n + opt.c * Math.sqrt(Math.log(k.avail) / k.n);
          if (ucb > best) [best, card] = [ucb, c];
        }
      }
      // Every tree follows the move (plays are seen by both); a tree that has not seen it yet grows the node.
      for (let i = 0; i < owners.length; i++) {
        let child = cur[i]!.kids.get(card);
        if (!child) cur[i]!.kids.set(card, (child = { ...fresh(), avail: 1 }));
        paths[i]!.push({ node: child, mover });
        movers?.set(child, mover);
        cur[i] = child;
      }
      first ??= card;
      plies++;
      s = playCard(s, card);
      // A building trick just ended: what each tree's owner learns picks its branch.
      if (s.trick.length === 0 && s.phase === 'build')
        for (let i = 0; i < owners.length; i++) {
          const key = outcome(s, owners[i]!);
          let next = cur[i]!.kids.get(key);
          if (!next) cur[i]!.kids.set(key, (next = fresh()));
          cur[i] = next;
        }
    }
    const rs = rewards(s);
    if (passes && first !== null) passes.push([first, plies, rs[0]!]);
    for (let i = 0; i < owners.length; i++) {
      const r = rs[i]!;
      tops[i]!.n++;
      for (const { node: p, mover } of paths[i]!) {
        p.n++;
        p.w += mover === root ? r : 1 - r;
      }
    }
  }
  trace('ismcts', () => ({ owners, candidates, trees: tops.map((t) => flatTree(t, root, movers!, Math.max(4, Math.ceil(t.n / 250)))), passes }));
  const top = tops[0]!;
  return new Map(candidates.map((c) => {
    const k = top.kids.get(c);
    return [c, { n: k?.n ?? 0, mean: k && k.n ? k.w / k.n : 0 }];
  }));
}

/** The building card ISMCTS visits most; Medium's choice where it ties. */
export function ismctsChoice(view: PlayerView, rng: Rng, opt: IsmctsOptions = ISMCTS): Card {
  const legal = legalPlaysFromView(view);
  const rules = heuristicChoice(view);
  if (legal.length === 1 || view.phase !== 'build') return rules;
  const candidates = distinctCards(view, legal, rules);
  if (candidates.length === 1) return candidates[0]!;
  const tree = searchTree(view, rng, opt, candidates);
  report('ismcts', () => [...tree].map(([card, t]) => ({ card, value: Number(t.mean.toFixed(4)), n: t.n })));
  const most = Math.max(...[...tree.values()].map((t) => t.n));
  if (most === 0) return rules;
  const tied = candidates.filter((c) => tree.get(c)!.n === most);
  return tied.includes(rules) ? rules : tied[0]!;
}
