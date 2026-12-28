// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts agents.
 *
 *  easy    plays the heuristic straight, with the odd slip, and passes its
 *          three most dangerous cards.
 *  medium  imagines a handful of ways the unseen cards could lie and keeps
 *          whichever card costs it least on average.
 *  hard    the same over many more worlds, chooses its pass by simulation too,
 *          and solves the last tricks exactly rather than rolling them out.
 *
 * What "costs least" means is the point of interest: a rollout is scored with
 * the engine's own rules, moon and jack included, so an agent that would hand a
 * shooter their last heart sees the 26 it is about to take.
 *
 * ## What the arena actually says
 *
 * Measured over ~570 deals per seating, both seatings, points per deal (lower
 * is better) with the jack and queen columns beside it:
 *
 * | agent  | pts/deal | took the queen | took the jack |
 * |---|---|---|---|
 * | random | 9.2–9.4 | 46–48% | 18–19% |
 * | easy   | 4.6–4.8 | 20–22% | 16–18% |
 * | medium | 1.3–1.8 | 17%    | 30–33% |
 * | hard   | 1.0–2.0 | 15–16% | 31–36% |
 *
 * So the ladder is real from random up to medium, and **medium and hard are
 * indistinguishable**: they swap places between seatings, and 1000 deals of
 * hard against medium put them within 0.05 points of each other. That is not
 * for want of trying — more samples, an exact endgame, a simulated pass — and
 * the reason is worth writing down. The estimator's error is in the *rollout
 * policy*, not in the number of samples, so sampling harder converges faster
 * on the same slightly wrong answer; and by the time the endgame is small
 * enough to solve, the queen and most of the hearts have already gone, so
 * there is little left to get right. Beating medium needs a better policy, not
 * a bigger search.
 *
 * The one signal that does separate the top two from the rest is the jack:
 * medium and hard come away with the −10 about twice as often as easy does,
 * which is the clearest sign an agent is playing this variant rather than
 * plain Hearts.
 */
import { suitOf, type Card } from '../../engine/cards';
import { legalCardsFromView, OPENING_CARD, passTarget, trickWinner, type Action, type HeartsView, type Seat } from '../../engine/hearts';
import { mulberry32, shuffle, type Rng } from '../../engine/rng';
import { DIFFICULTY_LABEL, type Assessment, type Level } from '../types';
import { ENDGAME_CARDS, HeartsEndgame } from './endgame';
import { randomHearts, chartHearts } from './chart';
import { informedHands, legalAt, passChoice, policyCard, rollout, sampleHands, scoreTaken, type Hands, type Table } from './heuristic';

export interface HeartsAgent {
  readonly name: string;
  act(view: HeartsView, rng: Rng): Action;
  /** Its pick and, for the levels that weigh their cards, each card's expected points this hand (fewer is better). */
  assess?(view: HeartsView, rng: Rng): Assessment<Action>;
}

export type HeartsDifficulty = Level;

export const HEARTS_DIFFICULTY_LABEL: Record<HeartsDifficulty, string> = DIFFICULTY_LABEL;
export const HEARTS_DIFFICULTY_BLURB: Record<HeartsDifficulty, string> = {
  easy: 'For somebody learning the game. Remembers only the big cards, and often misjudges which of its cards is best.',
  medium: 'For a regular who plays by feel. Never loses track of the Q♠ or the high diamonds, forgets some of the other cards, and now and then plays its second-best.',
  hard: 'The best we can make for a phone. Remembers every card, plays out many imagined deals with a network trained on its own games, and works out the last tricks exactly.',
  random: 'Passes and plays at random, within the rules.',
  chart: 'Never wants a trick: ducks with its highest loser, and dumps the Q♠ the moment it can.',
};

interface Options {
  /** Worlds imagined per candidate card. Zero plays the heuristic straight. */
  playSamples: number;
  /** How often it plays a random legal card instead of its choice. */
  slip: number;
  /** Worlds imagined when choosing what to pass. Zero passes by the heuristic. */
  passSamples: number;
  /** Solve the last tricks exactly, over sampled worlds, instead of rolling out. */
  endgame?: boolean;
  /** Stop the endgame search on the clock as well as its node budget (the app: a worker cannot be interrupted).
   *  False for the league, where play must not depend on how busy the machine is (notebook 142). */
  clock?: boolean;
  /** Imagine the unseen cards with what the table has shown kept (voids, the cards passed: informedHands), not blind. */
  informed?: boolean;
}

export function tableFromView(view: HeartsView, hands: Hands): Table {
  return {
    hands,
    turn: view.turn,
    leader: view.leader,
    trick: view.trick,
    taken: view.taken,
    heartsBroken: view.heartsBroken,
    tricksPlayed: view.tricks.length,
    ...(view.rules.jack ? {} : { noJack: true }),
  };
}

/**
 * Play one card onto a table, resolving a completed trick. The rollout expects
 * to start from a seat that is about to play, so the trick cannot be left
 * hanging at four cards.
 */
export function advance(table: Table, seat: Seat, card: Card): Table {
  const hands = table.hands.map((h, i) => (i === seat ? h.filter((c) => c !== card) : h)) as unknown as Hands;
  const trick = [...table.trick, { seat, card }];
  const heartsBroken = table.heartsBroken || suitOf(card) === 'H';
  if (trick.length < 4) {
    return { ...table, hands, trick, heartsBroken, turn: ((seat + 1) % 4) as Seat };
  }
  const winner = trickWinner(trick);
  const taken = table.taken.map((t, i) => (i === winner ? [...t, ...trick.map((p) => p.card)] : t));
  return { ...table, hands, trick: [], taken, heartsBroken, leader: winner, turn: winner, tricksPlayed: table.tricksPlayed + 1 };
}

/** Average points this seat ends the deal with, per candidate card. */
function rateCards(view: HeartsView, rng: Rng, samples: number, informed = false): Map<Card, number> {
  const me = view.seat;
  const legal = legalCardsFromView(view);
  const totals = new Map<Card, number>(legal.map((c) => [c, 0]));
  const sizes = [...view.handSizes] as [number, number, number, number];

  for (let i = 0; i < samples; i++) {
    const hands = informed ? informedHands(view, rng) : sampleHands(view.hand, view.unseen, me, sizes, rng);
    for (const card of legal) {
      const after = advance(tableFromView(view, hands), me, card);
      totals.set(card, totals.get(card)! + rollout(after, rng)[me]);
    }
  }
  return totals;
}

/**
 * Choosing what to pass by simulation: keep the three whose absence costs the
 * least over whole sampled deals. Expensive, so only the hard agent does it.
 */
function ratePass(view: HeartsView, rng: Rng, samples: number): Card[] {
  const me = view.seat;
  // The heuristic's own pick, drawn a few times so its noise gives variations,
  // rather than all 286 triples: its ranking is good enough that the answer is
  // nearly always near the top of it.
  const seen = new Set<string>();
  const candidates: Card[][] = [];
  for (let i = 0; i < 6; i++) {
    const three = passChoice(view.hand, view.direction, rng, !view.rules.jack);
    const key = [...three].sort().join();
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push(three);
  }
  if (candidates.length === 1) return candidates[0]!;

  let best = candidates[0]!;
  let bestCost = Infinity;
  for (const three of candidates) {
    const kept = view.hand.filter((c) => !three.includes(c));
    let total = 0;
    for (let i = 0; i < samples; i++) {
      total += rollout(worldAfterPass(view, kept, three, rng), rng)[me];
    }
    if (total < bestCost) {
      bestCost = total;
      best = three;
    }
  }
  return best;
}

/**
 * One way the table could look once the pass has landed. Your three go to the
 * seat the direction names — that part is not a guess — and you receive three
 * of the unseen cards; the other thirty-six are dealt round to fill the hands.
 */
export function worldAfterPass(view: HeartsView, kept: readonly Card[], passed: readonly Card[], rng: Rng): Table {
  const me = view.seat;
  const pool = shuffle(view.unseen, rng);
  const mine = [...kept, ...pool.slice(0, 3)];
  const rest = pool.slice(3);
  const target = passTarget(me, view.direction);

  const hands: Card[][] = [[], [], [], []];
  hands[me] = mine;
  hands[target] = [...passed];
  let i = 0;
  for (const s of [0, 1, 2, 3] as Seat[]) {
    if (s === me) continue;
    const want = 13 - hands[s]!.length;
    hands[s] = [...hands[s]!, ...rest.slice(i, i + want)];
    i += want;
  }
  // Whoever now holds the 2♣ leads, the same as at the table.
  const opener = ([0, 1, 2, 3] as Seat[]).find((s) => hands[s]!.includes(OPENING_CARD)) ?? me;
  return {
    hands: hands as unknown as Hands,
    turn: opener,
    leader: opener,
    trick: [],
    taken: [[], [], [], []],
    heartsBroken: false,
    tricksPlayed: 0,
    ...(view.rules.jack ? {} : { noJack: true }),
  };
}

/**
 * Sample, solve, vote. Each world is a different guess at how the unseen cards
 * lie, solved exactly; the card that is best in the most worlds is the one to
 * play, and each card's average over the worlds is what it is expected to
 * cost. Returns null when the position is still too big, or when the solver
 * ran out of budget on every world.
 */
function solveEndgame(view: HeartsView, rng: Rng, samples: number, weigh: boolean, clock = true, informed = false): { card: Card; costs: Map<Card, number> } | null {
  const left = view.handSizes.reduce((a, b) => a + b, 0);
  if (left > ENDGAME_CARDS) return null;
  const sizes = [...view.handSizes] as [number, number, number, number];
  const legal = legalCardsFromView(view);
  const votes = new Map<Card, number>();
  const totals = new Map<Card, number>(legal.map((c) => [c, 0]));
  let worlds = 0;
  for (let i = 0; i < samples; i++) {
    const hands = informed ? informedHands(view, rng) : sampleHands(view.hand, view.unseen, view.seat, sizes, rng);
    const table = tableFromView(view, hands);
    // A tight clock per world: this runs in a worker that cannot be interrupted.
    const solver = new HeartsEndgame(400_000, clock ? 25 : Infinity);
    const solved = solver.best(table, view.seat);
    if (!solved) continue;
    votes.set(solved.card, (votes.get(solved.card) ?? 0) + 1);
    if (!weigh) continue;
    // Each card's cost in this world. Only the lab asks, so it gets a search of its own with a longer clock.
    const weigher = new HeartsEndgame(1_000_000, clock ? 150 : Infinity);
    const costs = legal.map((c) => weigher.solve(advance(table, view.seat, c))?.[view.seat] ?? null);
    if (costs.some((c) => c === null)) continue;
    worlds++;
    legal.forEach((c, k) => totals.set(c, totals.get(c)! + costs[k]!));
  }
  if (votes.size === 0) return null;
  const card = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]![0];
  return { card, costs: new Map(worlds === 0 ? [] : [...totals].map(([c, t]) => [c, t / worlds])) };
}

/** A card's play: the pick, and (when `weigh`, as the lab asks) each card's expected points this hand. */
function assessPlay(view: HeartsView, rng: Rng, opt: Options, weigh: boolean): Assessment<Action> {
  const legal = legalCardsFromView(view);
  const play = (card: Card): Action => ({ type: 'play', card });
  if (legal.length === 1) return { pick: play(legal[0]!), scores: null };
  if (rng() < opt.slip) return { pick: play(legal[Math.floor(rng() * legal.length)]!), scores: null };

  const mine: Card[][] = [[], [], [], []];
  mine[view.seat] = [...view.hand];
  const known = tableFromView(view, mine as unknown as Hands);
  if (opt.playSamples <= 0) return { pick: play(policyCard(known, view.seat, rng)), scores: null };

  // Near the end, an exact answer is available and worth more than any
  // number of rollouts: sample the unseen cards, solve each world to
  // the last card, and play whichever card wins the most worlds.
  if (opt.endgame) {
    const voted = solveEndgame(view, rng, Math.min(opt.playSamples, 10), weigh, opt.clock !== false, opt.informed === true);
    if (voted !== null) return { pick: play(voted.card), scores: weigh ? legal.map((c) => ({ action: play(c), value: voted.costs.get(c) ?? null })) : null };
  }

  const rated = rateCards(view, rng, opt.playSamples, opt.informed === true);
  // Fewest points; among equals, the heuristic's own preference.
  const ranked = [...rated.entries()].sort((a, b) => a[1] - b[1]);
  return { pick: play(ranked[0]![0]), scores: legal.map((c) => ({ action: play(c), value: rated.get(c)! / opt.playSamples })) };
}

function agent(name: string, opt: Options): HeartsAgent {
  const self: HeartsAgent = {
    name,
    assess(view, rng) {
      return view.phase === 'play' ? assessPlay(view, rng, opt, true) : { pick: self.act(view, rng), scores: null };
    },
    act(view, rng) {
      switch (view.phase) {
        case 'pass': {
          const cards = opt.passSamples > 0 ? ratePass(view, rng, opt.passSamples) : passChoice(view.hand, view.direction, rng, !view.rules.jack);
          return { type: 'pass', cards };
        }

        case 'play':
          return assessPlay(view, rng, opt, false).pick;

        default:
          return { type: 'next' };
      }
    },
  };
  return self;
}

export const easyHearts = agent('easy', { playSamples: 0, slip: 0.16, passSamples: 0 });
export const mediumHearts = agent('medium', { playSamples: 8, slip: 0, passSamples: 0 });
/** The app's Hard since phase 7 (notebook 142–143): hard@1 imagining the unseen cards informed, the league's hard@1/informed (with its clock). */
export const hardHearts = agent('hard', { playSamples: 24, slip: 0, passSamples: 6, endgame: true, informed: true });
/** The Hard before phase 7, with its endgame on node budgets alone, so the same on any machine (the league's hard@1). */
export const hardHeartsUnclocked = agent('hard', { playSamples: 24, slip: 0, passSamples: 6, endgame: true, clock: false });
/** Hard's search with `worlds` imagined deals a card, unclocked: the teacher a network is distilled from (notebook 142). */
export const heartsTeacher = (worlds: number, informed = false): HeartsAgent => agent('teacher', { playSamples: worlds, slip: 0, passSamples: 6, endgame: true, clock: false, informed });

export function heartsAgentFor(level: HeartsDifficulty): HeartsAgent {
  switch (level) {
    case 'easy':
      return easyHearts;
    case 'medium':
      return mediumHearts;
    case 'hard':
      return hardHearts;
    case 'random':
      return randomHearts;
    case 'chart':
      return chartHearts;
  }
}

export const HEARTS_ARENA_AGENTS: Record<string, HeartsAgent> = {
  easy: easyHearts,
  medium: mediumHearts,
  hard: hardHearts,
  /** A baseline: legal cards at random, to measure the others against. */
  random: randomHearts,
  chart: chartHearts,
};

/** A deterministic agent for tests and replays. */
export function seededHearts(level: HeartsDifficulty, seed: number): (view: HeartsView) => Action {
  const a = heartsAgentFor(level);
  return (view) => a.act(view, mulberry32(seed));
}

export { legalAt, scoreTaken };
