// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's search (docs/backlog.md, phase 8; docs/notebook.md, entries 152–): PIMC on the fast core
 * (fast.ts), built to replace hard@1. What it changes, each a switch so the league can weigh it alone:
 *
 * - **Coherent worlds**: the unseen cards are dealt to the opponents' hands and their set-asides, so each imagined
 *   opponent's bid is what its set-aside spells.
 * - **Inference**: worlds are drawn in surplus and resampled by how plausible they make what the opponents did,
 *   their set-asides under a softmax of the static count, and their cards under the playout policy.
 * - **Bids** searched over all 220 set-asides on common imagined deals, by successive halving.
 * - **The objective**: a seat's points less the others' mean (or its points, or hard@1's chance of hitting).
 * - **The end**: max-n, exactly, once the seat to move holds few enough cards.
 */
import type { Card, Suit } from '../../engine/cards';
import { legalCardsFromView, offerOf, offerTrumps, PREMIUM, TRUMP_FOR_MADE, type Action, type NinetyNineView, type Seat } from '../../engine/ninetyNine';
import { shuffle, type Rng } from '../../engine/rng';
import type { Assessment } from '../types';
import {
  cardsLeft,
  copy,
  DEFAULT_POLICY,
  handPoints,
  makeDeal,
  play,
  playOut,
  relative,
  choose,
  setAsideLogLik,
  solve,
  staticSetAside,
  suitIdx,
  SUIT_INDEX,
  toCard,
  toIdx,
  type Deal,
  type PolicyOptions,
} from './fast';
import type { NinetyNineAgent } from './agent';
import { chooseBid } from './heuristic';
import { encodeValue, nnetSetAsides, type NNet } from './nnet';
import { equityAt, type MatchTable } from './matchEquity';
import { copyKnowledge, knowledgeFrom, netPlayOut, playKnown } from './netPlayout';
import { drawWorld, toDeal, TRIPLES, type World } from './worlds';

export type Objective = 'hit' | 'points' | 'relative';

export interface SearchOptions {
  /** Imagined deals a card. */
  worlds: number;
  /** Solve exactly once the seat to move holds this many cards or fewer (0: never). */
  endgame: number;
  objective: Objective;
  /** Coherent worlds (the set-asides dealt, the bids following); off is hard@1's every unknown bid taken as 3. */
  coherent: boolean;
  /** Inference: worlds drawn `oversample` times over, resampled by plausibility. Null: none. */
  inference: { oversample: number; bidBeta: number; playEps: number } | null;
  /** The bid's successive halving: worlds in each round, and how many set-asides survive into the next. */
  bidRounds: readonly { worlds: number; keep: number }[];
  /** Bid by that halving, or as hard@1 bids (heuristic.ts: the cheapest set-aside a bid value, 20 deals each). */
  bidMode: 'halving' | 'hard1';
  /** Offer a declaration (a revelation) when the imagined chance of making the bid is at least this. */
  declareAt: number;
  revealAt: number;
  policy: PolicyOptions;
  /** The networks, when it has them (nnet.ts); null: none. */
  nets?: (() => { play: NNet; bid: NNet }) | null;
  /** The bid network's best this many set-asides go to the halving (bidRounds) instead of all 220; 0: no network. */
  bidTop?: number;
  /** The imagined deals are played out by the play network rather than the policy (to the exact end, if any). */
  netPlayouts?: boolean;
  /**
   * The value network (nnet.ts): after the card, the trick is finished by the policy and the deal judged by the network
   * instead of played out, `mix` of the way (1: the network alone; 0.5: the mean of it and a playout). With `bids`,
   * the bid's halving judges its later rounds' deals by the network too (its first round, which meets every set-aside,
   * poor ones included, still plays them out).
   */
  value?: { net: () => NNet; mix: number; bids?: boolean } | null;
  /** The match (matchEquity.ts): a deal's equity in the match added to its points, `weight` × 90 for the whole of it. */
  match?: { table: () => MatchTable; weight: number } | null;
}

export const SEARCH_DEFAULTS: SearchOptions = {
  worlds: 32,
  endgame: 3,
  objective: 'relative',
  coherent: true,
  inference: { oversample: 4, bidBeta: 6, playEps: 0.35 },
  bidRounds: [
    { worlds: 16, keep: 24 },
    { worlds: 64, keep: 6 },
    { worlds: 256, keep: 1 },
  ],
  bidMode: 'halving',
  declareAt: 0.85,
  revealAt: 0.97,
  policy: DEFAULT_POLICY,
};

/**
 * The app's Hard since phase 8 (Hard v2; docs/notebook.md, entries 165–): nsearch without inference or the exact end,
 * valuing its own points over 256 imagined deals a card, bidding on 32, 128 and 512 deals, declaring at an imagined
 * 0.60 and revealing at 0.85 (Runs N2–N4, entries 167–169). The league knows it as hard@2.
 */
export const HARD_OPTIONS: SearchOptions = {
  ...SEARCH_DEFAULTS,
  worlds: 256,
  endgame: 0,
  objective: 'points',
  inference: null,
  bidRounds: [
    { worlds: 32, keep: 24 },
    { worlds: 128, keep: 6 },
    { worlds: 512, keep: 1 },
  ],
  declareAt: 0.6,
  revealAt: 0.85,
};

/**
 * Hard v3's options (notebook 173–174): Hard v2's, with each imagined deal judged a quarter by the value network
 * (models/nnet-value-2) and three quarters by a playout. The network comes from wherever the caller has it: the
 * repository's file in Node (nnetFile.ts), the site's copy in a browser (nnetBrowser.ts).
 */
export const hardThreeOptions = (net: () => NNet): SearchOptions => ({ ...HARD_OPTIONS, value: { net, mix: 0.25 } });

/** The trump the deal was bid under: the ladder's, before any declaration named another. */
function biddingTrump(view: NinetyNineView): number {
  const last = view.results[view.results.length - 1];
  return last === undefined ? -1 : SUIT_INDEX[TRUMP_FOR_MADE[last.made]!];
}

/** Each seat's cards played this deal so far, in order (completed tricks, then the one on the table). */
function playedBy(view: NinetyNineView): Card[][] {
  const out: Card[][] = [[], [], []];
  for (const t of view.tricks) for (const p of t.plays) out[p.seat]!.push(p.card);
  for (const p of view.trick) out[p.seat]!.push(p.card);
  return out;
}

/** How plausible a world makes what the opponents did: their set-asides, and every card they played this deal. */
function plausibility(view: NinetyNineView, w: World, opt: NonNullable<SearchOptions['inference']>, policy: PolicyOptions): number {
  const me = view.seat;
  const played = playedBy(view);
  const trumpAtBid = biddingTrump(view);
  let logw = 0;
  // The set-aside, against the twelve it came from.
  for (let s = 0; s < 3; s++) {
    const aside = w.asides[s];
    if (s === me || !aside || aside.length !== 3) continue;
    const twelve = [...w.hands[s]!, ...played[s]!, ...aside].map(toIdx);
    logw += setAsideLogLik(twelve, aside.map(toIdx), trumpAtBid, opt.bidBeta);
  }
  // The cards: replay the deal from its first lead with every hand as this world has it.
  const plays = [...view.tricks.flatMap((t) => t.plays), ...view.trick];
  if (plays.length === 0) return logw;
  const start = [0, 1, 2].map((s) => [...w.hands[s]!, ...played[s]!]);
  const first = view.tricks[0]?.leader ?? view.leader;
  const d = makeDeal(start, { trump: view.trump, leader: first, turn: first, trick: [], won: [0, 0, 0], bids: w.bids, declarer: view.declarer ?? -1, premium: view.declaration ? PREMIUM[view.declaration] : 0 });
  const miss = Math.log(opt.playEps);
  for (const p of plays) {
    const c = toIdx(p.card);
    if (p.seat !== me && choose(d, null, policy) !== c) logw += miss;
    play(d, c);
  }
  return logw;
}

/** The worlds for a decision: drawn plainly, or in surplus and resampled by plausibility. */
function worldsFor(view: NinetyNineView, rng: Rng, n: number, opt: SearchOptions): World[] {
  const inf = opt.inference;
  if (!inf || !opt.coherent) return Array.from({ length: n }, () => drawWorld(view, rng, opt.coherent));
  const pool = Array.from({ length: n * inf.oversample }, () => {
    const w = drawWorld(view, rng, true);
    w.logw = plausibility(view, w, inf, opt.policy);
    return w;
  });
  const max = Math.max(...pool.map((w) => w.logw));
  const weights = pool.map((w) => Math.exp(w.logw - max));
  const total = weights.reduce((a, b) => a + b, 0);
  // Systematic resampling: n draws, evenly spaced through the cumulative weight.
  const out: World[] = [];
  let u = rng() * (total / n);
  let acc = 0;
  let k = 0;
  for (let j = 0; j < n; j++) {
    while (k < pool.length - 1 && acc + weights[k]! < u) acc += weights[k++]!;
    out.push(pool[k]!);
    u += total / n;
  }
  return out;
}

const scratch = new Float64Array(3);
const scratch2 = new Float64Array(3);
/** What the points of a finished deal are worth to `me`: its own, or relative, and the match's equity if weighed. */
function pointsWorth(points: Float64Array, me: number, opt: SearchOptions, score: readonly number[]): number {
  let v = opt.objective === 'points' ? points[me]! : relative(points, scratch2)[me]!;
  if (opt.match && opt.match.weight > 0) {
    const n1 = (me + 1) % 3, n2 = (me + 2) % 3;
    const eq = equityAt(opt.match.table(), score[me]! + points[me]!, score[n1]! + points[n1]!, score[n2]! + points[n2]!);
    v += opt.match.weight * 90 * (eq - 1 / 3);
  }
  return v;
}

/** What a finished deal is worth to `me` by the objective. */
function worth(d: Deal, me: number, opt: SearchOptions, score: readonly number[], objective: Objective = opt.objective): number {
  if (objective === 'hit') return d.won[me] === d.bids[me] ? 1 : 0;
  return pointsWorth(handPoints(d, scratch), me, objective === opt.objective ? opt : { ...opt, objective }, score);
}

/** Play the deal on from here: exactly if few enough cards are left, by the policy otherwise. */
function finish(d: Deal, me: number, rng: Rng, opt: SearchOptions, score: readonly number[]): number {
  if (opt.endgame > 0 && cardsLeft(d, d.turn) <= opt.endgame && opt.objective !== 'hit') return pointsWorth(solve(d, me), me, opt, score);
  return worth(playOut(d, rng, opt.policy), me, opt, score);
}

const valueOn: number[] = [];
const netPoints = new Float64Array(3);
/** The trick finished by the policy, then the deal judged by the value network (mixed with a playout, if asked). */
function judged(d: Deal, me: number, rng: Rng, opt: SearchOptions, score: readonly number[]): number {
  while (d.inTrick > 0) play(d, choose(d, rng, opt.policy));
  if (d.left === 0) return worth(d, me, opt, score);
  const out = opt.value!.net().forward(encodeValue(d, valueOn));
  for (let k = 0; k < 3; k++) netPoints[(d.leader + k) % 3] = 30 * out[k]!;
  const byNet = pointsWorth(netPoints, me, opt, score);
  const mix = opt.value!.mix;
  return mix >= 1 ? byNet : mix * byNet + (1 - mix) * finish(d, me, rng, opt, score);
}

/** Each legal card, valued over the worlds: the mean of what the deal is worth after it. */
function rateCards(view: NinetyNineView, rng: Rng, opt: SearchOptions): Map<Card, number> {
  const legal = legalCardsFromView(view);
  const values = new Map<Card, number>(legal.map((c) => [c, 0]));
  const worlds = worldsFor(view, rng, opt.worlds, opt);
  const net = opt.netPlayouts && opt.nets ? opt.nets().play : null;
  for (const w of worlds) {
    const base = toDeal(view, w);
    const known = net ? knowledgeFrom(view, w.asides) : null;
    for (const card of legal) {
      const d = copy(base);
      if (net && known) {
        // The network plays every seat on, from what each would know in this world, to the exact end.
        const k = copyKnowledge(known);
        playKnown(d, k, toIdx(card));
        netPlayOut(d, k, net, opt.objective !== 'hit' ? opt.endgame : 0);
        values.set(card, values.get(card)! + (d.left > 0 ? finish(d, view.seat, rng, opt, view.score) : worth(d, view.seat, opt, view.score)));
        continue;
      }
      play(d, toIdx(card));
      if (opt.value && opt.value.mix > 0) {
        values.set(card, values.get(card)! + judged(d, view.seat, rng, opt, view.score));
        continue;
      }
      values.set(card, values.get(card)! + finish(d, view.seat, rng, opt, view.score));
    }
  }
  for (const c of legal) values.set(c, values.get(c)! / worlds.length);
  return values;
}

/**
 * The bid: every set-aside of the twelve, on common imagined deals (each opponent dealt twelve and setting aside
 * by the static count), by successive halving: the survivors of each round meet fresh deals in the next.
 */
function rankSetAsides(view: NinetyNineView, rng: Rng, opt: SearchOptions, firstRound?: { aside: Card[]; value: number; n: number }[]): { aside: Card[]; value: number; n: number }[] {
  const me = view.seat;
  const hand = view.hand;
  const trump = view.trump === null ? -1 : SUIT_INDEX[view.trump];
  let alive = TRIPLES.map((t) => ({ t, total: 0, n: 0 }));
  if (opt.bidTop && opt.nets) {
    // The bid network proposes; the halving decides among its best.
    const key = (cards: readonly Card[]) => [...cards].sort().join();
    const proposed = new Set(nnetSetAsides(opt.nets().bid, view).slice(0, opt.bidTop).map((x) => key(x.aside)));
    alive = alive.filter((x) => proposed.has(key(x.t.map((i) => hand[i]!))));
  }
  for (const round of opt.bidRounds) {
    const byNet = opt.value?.bids && round !== opt.bidRounds[0] ? opt.value.net() : null;
    for (let k = 0; k < round.worlds; k++) {
      const pool = shuffle(view.unseen, rng);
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
      for (const cand of alive) {
        const [a, b, c] = cand.t;
        hands[me] = hand.filter((_, x) => x !== a && x !== b && x !== c);
        bids[me] = suitIdx(toIdx(hand[a]!)) + suitIdx(toIdx(hand[b]!)) + suitIdx(toIdx(hand[c]!));
        const d = makeDeal(hands, { trump: view.trump, leader: view.leader, turn: view.leader, trick: [], won: [0, 0, 0], bids, declarer: -1, premium: 0 });
        if (byNet) {
          const out = byNet.forward(encodeValue(d, valueOn));
          for (let k = 0; k < 3; k++) netPoints[(d.leader + k) % 3] = 30 * out[k]!;
          cand.total += pointsWorth(netPoints, me, opt, view.score);
        } else cand.total += worth(playOut(d, rng, opt.policy), me, opt, view.score);
        cand.n++;
      }
    }
    // The first round meets every set-aside: a record of it all, for a teacher's coverage of the poor ones too.
    if (firstRound && round === opt.bidRounds[0]) for (const x of alive) firstRound.push({ aside: x.t.map((i) => hand[i]!), value: x.total / x.n, n: x.n });
    alive.sort((x, y) => y.total / y.n - x.total / x.n);
    if (round !== opt.bidRounds[opt.bidRounds.length - 1]) alive = alive.slice(0, Math.max(1, round.keep));
  }
  // Every set-aside of the last round is returned, best first, each with its mean over every deal it met.
  return alive.map(({ t: [a, b, c], total, n }) => ({ aside: [hand[a]!, hand[b]!, hand[c]!], value: total / n, n }));
}

/** The chance of making the bid, and the expected worth, as declarer, under the deal's trump or, where premium bids call it, under each. */
function declarationOdds(view: NinetyNineView, rng: Rng, opt: SearchOptions, declaration: 'declare' | 'reveal'): OfferOdds {
  const me = view.seat;
  const worlds = worldsFor(view, rng, opt.worlds, opt);
  return offerTrumps(view).map((suit) => {
    let made = 0;
    let value = 0;
    for (const w of worlds) {
      const d = playOut(toDeal(view, w, suit, me, PREMIUM[declaration]), rng, opt.policy);
      if (d.won[me] === d.bids[me]) made++;
      value += worth(d, me, opt, view.score, opt.objective === 'hit' ? 'relative' : opt.objective);
    }
    return { suit, chance: made / worlds.length, value: value / worlds.length };
  });
}

/**
 * An offer weighed: the imagined chance of making the bid and the deal's expected worth, under the deal's trump, or
 * under each trump it could name where the table's premium bids call it.
 */
export type OfferOdds = { suit: Suit | null; chance: number; value: number }[];

export interface SearchAgent extends NinetyNineAgent {
  /**
   * The declaration round as the agent weighs it, in the order it does (so the same rng gives the same answer as
   * `act`): a revelation's odds, then, if it would not reveal, a declaration's; and its answer.
   */
  assessOffer(view: NinetyNineView, rng: Rng): { reveal: OfferOdds | null; declare: OfferOdds | null; answer: Action };
  /**
   * The bid's finalists, best first, each with its value and the deals it was valued on (a teacher's record); and,
   * given `firstRound`, every set-aside's value after the first round, written into it.
   */
  assessBid(view: NinetyNineView, rng: Rng, firstRound?: { aside: Card[]; value: number; n: number }[]): { aside: Card[]; value: number; n: number }[];
}

export function searchAgent(name: string, opt: SearchOptions = SEARCH_DEFAULTS): SearchAgent {
  const assessPlay = (view: NinetyNineView, rng: Rng): Assessment<Action> => {
    const legal = legalCardsFromView(view);
    const playCard = (card: Card): Action => ({ type: 'play', card });
    if (legal.length === 1) return { pick: playCard(legal[0]!), scores: null };
    const values = rateCards(view, rng, opt);
    const ranked = [...values.entries()].sort((a, b) => b[1] - a[1]);
    return { pick: playCard(ranked[0]![0]), scores: legal.map((c) => ({ action: playCard(c), value: values.get(c)! })) };
  };
  const self: SearchAgent = {
    name,
    assessBid: (view, rng, firstRound) => rankSetAsides(view, rng, opt, firstRound),
    assessOffer(view, rng) {
      let reveal: OfferOdds | null = null;
      let declare: OfferOdds | null = null;
      if (opt.revealAt <= 1) {
        reveal = declarationOdds(view, rng, opt, 'reveal');
        const best = [...reveal].sort((a, b) => b.value - a.value)[0]!;
        if (best.chance >= opt.revealAt) return { reveal, declare, answer: offerOf(view, 'reveal', best.suit) };
      }
      if (opt.declareAt <= 1) {
        declare = declarationOdds(view, rng, opt, 'declare');
        const best = [...declare].sort((a, b) => b.value - a.value)[0]!;
        if (best.chance >= opt.declareAt) return { reveal, declare, answer: offerOf(view, 'declare', best.suit) };
      }
      return { reveal, declare, answer: { type: 'decline' } };
    },
    assess(view, rng) {
      return view.phase === 'play' ? assessPlay(view, rng) : { pick: self.act(view, rng), scores: null };
    },
    act(view, rng): Action {
      switch (view.phase) {
        case 'bid':
          if (opt.bidMode === 'hard1') return { type: 'bid', cards: chooseBid(view.hand, view.trump, view.unseen, view.leader, view.seat, rng, { samples: 20 }).cards };
          return { type: 'bid', cards: rankSetAsides(view, rng, opt)[0]!.aside };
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

export type { Seat };
