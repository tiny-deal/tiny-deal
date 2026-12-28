// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hard v2's building phase (docs/backlog.md, the AI workshop): play by
 * simulation instead of by rule.
 *
 * At each building decision it imagines `worlds` deals consistent with what
 * its seat knows: the opponent's unknown cards and the stock's order,
 * shuffled from the cards it has not seen. In each, it plays every legal
 * card, lets Medium's rules play the rest of the building phase for both
 * sides, and asks the exact solver whether the scoring phase that results is
 * won. It plays the card that wins the most imagined deals; among equals, the
 * one Medium's rules would have chosen. Every card is tried in the same
 * worlds, so the comparison between them is not at the mercy of the draw.
 *
 * Options, each measured in the league (docs/league.md): `reads`, the
 * opponent's voids shown while building, which limit what their hand can
 * hold; `playout: 'clairvoyant'`, Medium's rules finishing each imagined
 * building phase while seeing the whole imagined deal (it is imagined, so
 * that is fair). Not yet: weighing scoring margins, or reading what the
 * opponent chose to fight for.
 *
 * The scoring phase is Hard v1's: the exact solver (agents.ts).
 */
import { report, trace, tracing } from './probe';
import { FULL_DECK, rankOf, sortCards, suitOf, type Card, type Suit } from '../engine/cards';
import {
  legalPlaysFromView,
  other,
  playCard,
  TRICKS_TO_WIN,
  viewFor,
  type GameState,
  type PlayerId,
  type PlayerView,
} from '../engine/germanWhist';
import { shuffle, type Rng } from '../engine/rng';
import { heuristicChoice } from './heuristic';
import type { Prices } from './knowledge';
import { FastSolver } from './fastSolver';

export interface SamplingOptions {
  /** Deals imagined per decision. */
  worlds: number;
  /** The solver's node budget per scoring phase; over it, that world counts as a coin flip. */
  budget: number;
  /** Read the opponent's voids: a suit they failed to follow, they can hold only as many of as they have drawn face down since. */
  reads?: boolean;
  /** Who finishes the imagined building phase: Medium's rules as a seat sees them, or seeing the whole imagined deal. */
  playout?: 'medium' | 'clairvoyant';
  /**
   * Another playout player, deciding from each seat's own view of the imagined deal (a blind playout:
   * Chart, BlindCount; notebook 95). Overrides `playout`.
   */
  policy?: (view: PlayerView) => Card;
  /** Among cards that win equally often, prefer the one that takes the most scoring tricks. */
  margin?: boolean;
  /** Try only one of two cards with nothing still out between them: they lead to the same futures. */
  touching?: boolean;
  /** After half the worlds, drop cards clearly behind, and spend the rest on the others. */
  prune?: boolean;
  /** The card prices Medium's rules weigh by, in the playouts and as the tie-break (cardValue unless told). */
  prices?: Prices;
  /**
   * Stop imagining after this long (after at least MIN_WORLDS worlds), so a
   * slow phone still answers promptly. Play then depends on the device; the
   * league never sets it, so its agents stay reproducible.
   */
  timeLimitMs?: number;
}

/** Worlds tried before a time limit may stop the imagining. */
const MIN_WORLDS = 8;
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

/** Hard v2 as first measured (2026-10-06): uniform worlds, Medium's playouts. */
export const HARD_TWO: SamplingOptions = { worlds: 16, budget: 400_000 };

/** The settled Hard v2 (docs/notebook.md, entry 18): 32 worlds, touching, prune and reads. */
export const SETTLED: SamplingOptions = { ...HARD_TWO, worlds: 32, touching: true, prune: true, margin: false, reads: true };

/**
 * One deal consistent with `view`: the opponent's hand (what is known of it,
 * and unseen cards for the rest) and the stock (the face-up card first, then
 * unseen cards in some order, or the true order if the view knows it).
 * Null if the view does not add up, which would be a bug.
 */
export function imagine(view: PlayerView, rng: Rng, caps: VoidCaps = {}): GameState | null {
  const theirUnknown = view.opponentHandSize - view.opponentKnown.length;
  const pool = shuffle(view.unseen, rng);
  let stock: readonly Card[];
  let theirs: Card[];
  if (view.stockOrder) {
    if (pool.length !== theirUnknown) return null;
    stock = view.stockOrder;
    theirs = [...view.opponentKnown, ...pool];
  } else {
    const faceDown = Math.max(0, view.stockCount - 1);
    if (pool.length !== theirUnknown + faceDown) return null;
    // Deal the opponent's unknown cards from the shuffled pool, skipping a card of a suit they have already taken all they can of.
    const dealt: Card[] = [];
    const rest: Card[] = [];
    const count: Partial<Record<Suit, number>> = {};
    for (const c of pool) {
      const s = suitOf(c);
      const cap = caps[s];
      if (dealt.length < theirUnknown && (cap === undefined || (count[s] ?? 0) < cap)) {
        dealt.push(c);
        count[s] = (count[s] ?? 0) + 1;
      } else rest.push(c);
    }
    if (dealt.length < theirUnknown) return null;
    theirs = [...view.opponentKnown, ...dealt];
    stock = view.faceUp === null ? [] : [view.faceUp, ...rest];
  }
  return assemble(view, theirs, stock);
}

/**
 * Every deal consistent with `view` (and its void caps), when there are at
 * most `limit`: the face-down stock in every order, the opponent holding the
 * rest of the unseen cards. Null when there are more (sample instead). Only
 * the last building tricks are small enough: one face-down card leaves as
 * many worlds as there are unseen cards; three leave hundreds.
 */
export function everyWorld(view: PlayerView, caps: VoidCaps, limit: number): GameState[] | null {
  if (view.stockOrder || view.faceUp === null) return null;
  const pool = [...view.unseen];
  const faceDown = Math.max(0, view.stockCount - 1);
  let count = 1;
  for (let k = 0; k < faceDown; k++) count *= pool.length - k;
  if (count > limit) return null;
  const worlds: GameState[] = [];
  const pick = (chosen: Card[], left: Card[]) => {
    if (chosen.length === faceDown) {
      const tally: Partial<Record<Suit, number>> = {};
      for (const c of left) tally[suitOf(c)] = (tally[suitOf(c)] ?? 0) + 1;
      if (Object.entries(caps).some(([suit, cap]) => (tally[suit as Suit] ?? 0) > cap!)) return;
      worlds.push(assemble(view, [...view.opponentKnown, ...left], [view.faceUp!, ...chosen]));
      return;
    }
    left.forEach((c, k) => pick([...chosen, c], [...left.slice(0, k), ...left.slice(k + 1)]));
  };
  pick([], pool);
  return worlds;
}

/** A deal from `view`, given the opponent's whole hand and the stock in order. */
function assemble(view: PlayerView, theirs: readonly Card[], stock: readonly Card[]): GameState {
  const me = view.player;
  const opp = other(me);
  const hands: [Card[], Card[]] = [[], []];
  hands[me] = sortCards([...view.hand]);
  hands[opp] = sortCards(theirs);
  return {
    seed: 0,
    firstLeader: view.leader,
    trump: view.trump,
    phase: view.phase,
    hands,
    stock,
    leader: view.leader,
    turn: view.turn,
    trick: view.trick,
    tricks: view.tricks.map((t) => ({ ...t })),
    score: view.score,
    winner: view.winner,
    moves: view.played,
  };
}

/** For each suit, at most how many of the opponent's unknown cards can be of it; absent means no limit. */
export type VoidCaps = Partial<Record<Suit, number>>;

/**
 * The opponent's voids, read from the building tricks: a suit they failed
 * to follow, they held none of then, so any they hold now came in a
 * face-down draw since (a face-up card they won is known, and counted
 * already). A suit shown void more than once is read from the last time.
 */
export function voidCaps(view: PlayerView): VoidCaps {
  const me = view.player;
  const caps: VoidCaps = {};
  view.tricks.forEach((t, k) => {
    if (t.faceUp === undefined || t.leader !== me) return;
    const led = suitOf(t.cards[0]);
    if (suitOf(t.cards[1]) === led) return;
    // Their face-down draws from this trick on: one each building trick they lost.
    caps[led] = view.tricks.slice(k).filter((u) => u.faceUp !== undefined && u.winner === me).length;
  });
  return caps;
}

/** What `seat` would see knowing the whole of an imagined deal: every hand, and the stock in order. */
function clairvoyant(s: GameState, seat: PlayerId): PlayerView {
  const v = viewFor(s, seat);
  return { ...v, opponentKnown: sortCards(s.hands[other(seat)]), unseen: [], stockOrder: s.stock };
}

/** The rest of the building phase from `s`, played for both sides by Medium's rules (seeing the whole imagined deal, if asked). */
function buildOut(s: GameState, playout: SamplingOptions['playout'] = 'medium', prices?: Prices, policy?: SamplingOptions['policy']): GameState {
  let t = s;
  if (policy) {
    for (let guard = 0; t.phase === 'build' && guard < 60; guard++) t = playCard(t, policy(viewFor(t, t.turn)));
    return t;
  }
  const look = playout === 'clairvoyant' ? clairvoyant : viewFor;
  for (let guard = 0; t.phase === 'build' && guard < 60; guard++) t = playCard(t, heuristicChoice(look(t, t.turn), prices));
  return t;
}

/** The rest of the building phase from `s`, played for both sides by `policy` from each seat's own view: a blind playout. */
export function playOut(s: GameState, policy: (view: PlayerView) => Card): GameState {
  return buildOut(s, 'medium', undefined, policy);
}

/** Whether `me` wins the scoring phase that starts at `s`, under perfect play by both; null if the solver ran out. */
export function winsScoring(s: GameState, me: PlayerId, budget: number, shared?: FastSolver): boolean | null {
  const solver = shared ?? new FastSolver(s.trump, budget);
  const leaderMakes = solver.canForce(s.hands, s.leader, TRICKS_TO_WIN);
  if (leaderMakes === null) return null;
  return s.leader === me ? leaderMakes : !leaderMakes;
}

/**
 * Cards in `legal` that are interchangeable: two cards of a suit with no
 * card still out between them (in a hand, the stock, or on the table) lead
 * to the same futures, so only one needs trying. Keeps Medium's choice from
 * each run if it is in it, else the lowest.
 */
export function distinctCards(view: PlayerView, legal: readonly Card[], prefer: Card): Card[] {
  const gone = new Set<Card>(view.played);
  for (const c of view.trick) gone.delete(c);
  const out: Card[] = [];
  for (const suit of new Set(legal.map(suitOf))) {
    // Every card of this suit still out, high to low; runs of ours with nothing else between them are one choice.
    const still = FULL_DECK.filter((c) => suitOf(c) === suit && !gone.has(c)).sort((a, b) => rankOf(b) - rankOf(a));
    let run: Card[] = [];
    const close = () => {
      if (run.length > 0) out.push(run.includes(prefer) ? prefer : run[run.length - 1]!);
      run = [];
    };
    for (const c of still) {
      if (legal.includes(c)) run.push(c);
      else close();
    }
    close();
  }
  return out;
}

/** A card's record over the imagined deals: wins (a coin flip where the solver ran out), deals tried, and where each ended. */
interface Tally {
  wins: number;
  tried: number;
  ends: GameState[];
}

/**
 * Each candidate card's share of imagined deals won, from `view`, in the
 * building phase, over the same worlds for every card. With `prune`, a card
 * clearly behind after half the worlds is dropped, and the rest of the
 * worlds are spent on the others.
 */
export function rateBuilding(view: PlayerView, rng: Rng, opt: SamplingOptions = HARD_TWO, candidates?: readonly Card[]): Map<Card, Tally> {
  const cards = candidates ?? legalPlaysFromView(view);
  const caps = opt.reads ? voidCaps(view) : {};
  const worlds: GameState[] = [];
  for (let w = 0; w < opt.worlds; w++) {
    const world = imagine(view, rng, caps);
    if (!world) break;
    worlds.push(world);
  }
  const tally = new Map<Card, Tally>(cards.map((c) => [c, { wins: 0, tried: 0, ends: [] }]));
  if (worlds.length === 0) return new Map();
  // The same end can be reached more than once in a decision; the solver is asked once. One solver serves the
  // whole decision, so its table (true for any question with this trump) carries from ending to ending.
  const solved = new Map<string, boolean | null>();
  const solver = new FastSolver(view.trump, opt.budget);
  // For a game book (probe.ts): each deal's verdict on each card, and the playout that reached it (filled as the
  // deals are played; a card dropped by the prune keeps null from there).
  const cells: (number | null)[][] | null = tracing() ? worlds.map(() => cards.map(() => null)) : null;
  const lines: string[][] | null = tracing() ? worlds.map(() => cards.map(() => '')) : null;
  const one = (card: Card, w: number) => {
    const t = tally.get(card)!;
    const end = buildOut(playCard(worlds[w]!, card), opt.playout, opt.prices, opt.policy);
    let win: boolean | null = null;
    if (end.phase !== 'build') {
      const key = `${end.hands[0].join('')}|${end.hands[1].join('')}|${end.leader}`;
      if (!solved.has(key)) solved.set(key, winsScoring(end, view.player, opt.budget, solver));
      win = solved.get(key)!;
    }
    if (cells && lines) {
      cells[w]![cards.indexOf(card)] = win === null ? 0.5 : win ? 1 : 0;
      lines[w]![cards.indexOf(card)] = end.moves.slice(worlds[w]!.moves.length).join(' ');
    }
    t.wins += win === null ? 0.5 : win ? 1 : 0;
    t.tried++;
    if (opt.margin) t.ends.push(end);
  };
  // World by world, every card in each, so running out of time leaves every card tried equally often.
  const deadline = opt.timeLimitMs === undefined ? Infinity : now() + opt.timeLimitMs;
  const run = (live: readonly Card[], from: number, to: number): number => {
    for (let w = from; w < to; w++) {
      for (const c of live) one(c, w);
      if (w + 1 >= MIN_WORLDS && now() > deadline) return w + 1;
    }
    return to;
  };
  const half = opt.prune ? Math.ceil(worlds.length / 2) : worlds.length;
  const me = view.player;
  trace('playout', () => ({ candidates: cards, worlds: worlds.map((w) => ({ theirs: w.hands[other(me)], stock: w.stock })), cells, lines, half }));
  if (run(cards, 0, half) < half) return tally;
  if (half < worlds.length) {
    const best = Math.max(...cards.map((c) => tally.get(c)!.wins / half));
    // Clearly behind: a quarter of the worlds or more short of the best so far.
    const kept = cards.filter((c) => tally.get(c)!.wins / half >= best - 0.25);
    run(kept, half, worlds.length);
    for (const c of cards) if (!kept.includes(c)) tally.delete(c);
  }
  return tally;
}

/** Scoring tricks `me` takes, on average, from the ends a card reached: perfect play by both from each. */
function meanTricks(ends: readonly GameState[], me: PlayerId, budget: number): number {
  let total = 0;
  for (const e of ends) {
    if (e.phase === 'build') continue;
    const v = new FastSolver(e.trump, budget).solve(e.hands, e.leader);
    total += v === null ? 6.5 : e.leader === me ? v : 13 - v;
  }
  return total / Math.max(1, ends.length);
}

/**
 * Hard v2's choice while building: the card that wins most imagined deals.
 * Among equals, the one that takes the most scoring tricks (with `margin`),
 * then the one Medium's rules would have chosen.
 */
export function samplingChoice(view: PlayerView, rng: Rng, opt: SamplingOptions = HARD_TWO): Card {
  const legal = legalPlaysFromView(view);
  const rules = heuristicChoice(view, opt.prices);
  if (legal.length === 1 || view.phase !== 'build') return rules;
  const candidates = opt.touching ? distinctCards(view, legal, rules) : legal;
  if (candidates.length === 1) return candidates[0]!;
  const rated = rateBuilding(view, rng, opt, candidates);
  report('pimc', () => [...rated].map(([card, t]) => ({ card, value: Number((t.wins / t.tried).toFixed(4)), n: t.tried })));
  if (rated.size === 0) return rules;
  const share = (c: Card) => rated.get(c)!.wins / rated.get(c)!.tried;
  const kept = candidates.filter((c) => rated.has(c));
  const best = Math.max(...kept.map(share));
  let tied = kept.filter((c) => share(c) === best);
  if (opt.margin && tied.length > 1) {
    const tricks = new Map(tied.map((c) => [c, meanTricks(rated.get(c)!.ends, view.player, opt.budget)]));
    const most = Math.max(...tricks.values());
    tied = tied.filter((c) => tricks.get(c) === most);
  }
  return tied.includes(rules) ? rules : tied[0]!;
}
