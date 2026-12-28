// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Spades's player on the shared engine (engine/pimc.ts): every choice tried on the same imagined deals, each played out
 * to the end of the hand by `policy` in every seat, and worth what the hand gave this seat's side less the other's.
 *
 * - **A bid**: nil, and the numbers round what the hand counts to. In each imagined deal the seats still to bid bid by
 *   the count, and every seat plays to its own side's contract, so it weighs what a bid scores against how often it is made.
 * - **A card**: every legal card.
 *
 * The score of a hand is the engine's own (`teamResult`), but that a bag is charged its share of the hundred it leads to
 * as it is taken, and that winning the game is worth something in itself.
 */
import { rankOf, SUITS, suitOf, type Card, type Suit } from '../../engine/cards';
import {
  BAG_LIMIT, BAG_PENALTY, legalActions, legalFrom, needed, next, partnerOf, power, SEAT_COUNT, SEATS, teamOf, teamResult, TRUMP, voids, winningPlay,
  type Action, type Seat, type Sight, type SpadesView, type Team, type TrickPlay,
} from '../../engine/spades';
import type { Rng } from '../../engine/rng';
import type { Player } from '../engine/gameAi';
import { dealUnseen } from '../engine/imagine';
import { choose, evaluate, now, type Problem } from '../engine/pimc';
import type { SpadesKnobs } from './knobs';

/** On a clock, the fewest deals a decision is judged on. */
const MIN_DEALS = 4;
/** What winning the game is worth, beside the points, to a hand that ends it. */
const WIN = 150;
/** A bid is said once a hand and decides most of it, so it is imagined this many times as often as a card. */
const BID_DEALS = 3;
/**
 * What a nil is docked beside its imagined score. Played for real it breaks oftener than the policy breaks it, and on
 * few deals it can look good by luck alone: the fewer, the more it must look better by.
 */
const nilCaution = (deals: number) => 25 + 150 / Math.sqrt(deals);
/** How far either side of its count a bid is tried. */
const ROUND = 2;

// ---------------------------------------------------------------------------
// The count: what a hand should take
// ---------------------------------------------------------------------------

/** The tricks a hand should take by itself, before rounding: its high cards, its long spades, and its ruffs. */
export function countTricks(hand: readonly Card[]): number {
  const of = (s: Suit) => hand.filter((c) => suitOf(c) === s).map(rankOf);
  const spades = of(TRUMP);
  let n = 0;
  for (const r of spades) n += r === 14 ? 1 : r === 13 ? (spades.length > 1 ? 0.95 : 0.7) : r === 12 ? (spades.length > 2 ? 0.8 : 0.35) : r === 11 ? (spades.length > 3 ? 0.55 : 0.15) : 0;
  // Every spade past the third takes a trick, near enough, but for the high ones counted already.
  const high = spades.filter((r) => r > 11).length;
  n += Math.max(0, spades.length - Math.max(3, high)) * 0.8;
  let short = 0;
  for (const s of SUITS) {
    if (s === TRUMP) continue;
    const suit = of(s);
    const long = suit.length > 5 ? 0.6 : suit.length > 4 ? 0.85 : 1;
    if (suit.includes(14)) n += 0.95 * long;
    if (suit.includes(13)) n += (suit.length === 1 ? 0.3 : 0.7) * long;
    if (suit.includes(12) && suit.length > 2) n += 0.25 * long;
    short += Math.max(0, 2 - suit.length);
  }
  // A short suit is worth a ruff for each low spade there is to do it with.
  return n + Math.min(short, Math.min(3, spades.length - high)) * 0.5;
}

/** A hand safe enough to promise nothing with, at a glance: few spades and low, and under every other suit's high card two low ones. */
function looksNil(hand: readonly Card[]): boolean {
  const of = (s: Suit) => hand.filter((c) => suitOf(c) === s).map(rankOf).sort((a, b) => a - b);
  const spades = of(TRUMP);
  if (spades.length > 3 || (spades[spades.length - 1] ?? 0) > 10) return false;
  return SUITS.every((s) => {
    const suit = of(s);
    return s === TRUMP || suit.length === 0 || (suit[0]! <= 5 && (suit[1] ?? 0) <= 8 && (suit[2] ?? 0) <= 11);
  });
}

/** What a hand says by the count alone. */
export const countBid = (hand: readonly Card[]): number => (looksNil(hand) ? 0 : Math.max(1, Math.round(countTricks(hand))));

// ---------------------------------------------------------------------------
// The policy: how a sensible person plays without thinking hard
// ---------------------------------------------------------------------------

/** Whether a seat bid nil and has kept it so far. */
const nilling = (s: Seat, { bids, tricksWon }: Pick<Sight, 'bids' | 'tricksWon'>) => bids[s] === 0 && tricksWon[s] === 0;

const least = (cards: readonly Card[], by: (c: Card) => number) => cards.reduce((a, b) => (by(b) < by(a) ? b : a));
const most = (cards: readonly Card[], by: (c: Card) => number) => cards.reduce((a, b) => (by(b) > by(a) ? b : a));
/** A card's cost to part with: a spade over any other. */
const cost = (c: Card) => rankOf(c) + (suitOf(c) === TRUMP ? 13 : 0);

function lead(cards: readonly Card[], view: Sight, wants: boolean): Card {
  const me = view.seat;
  // A nil leads its lowest; its partner leads high, to win over it.
  if (nilling(me, view)) return least(cards, cost);
  if (nilling(partnerOf(me), view)) return most(cards, (c) => rankOf(c) - (suitOf(c) === TRUMP ? 1.5 : 0));
  // Against a nil still kept, low: it must find something lower.
  if (!wants || SEATS.some((s) => teamOf(s) !== teamOf(me) && nilling(s, view))) return least(cards, cost);
  const side = cards.filter((c) => suitOf(c) !== TRUMP);
  const spades = cards.filter((c) => suitOf(c) === TRUMP);
  const aces = side.filter((c) => rankOf(c) === 14);
  if (aces.length > 0) return aces[0]!;
  // Spades once they are long and high enough to draw the others'.
  if (spades.length > 0 && (side.length === 0 || (spades.length > 3 && spades.some((c) => rankOf(c) > 12)))) return most(spades, rankOf);
  // Else low, from the suit with the fewest cards: a ruff to come.
  const length = (c: Card) => side.filter((x) => suitOf(x) === suitOf(c)).length;
  return least(side, (c) => length(c) * 20 + rankOf(c));
}

function follow(cards: readonly Card[], view: Sight, wants: boolean): Card {
  const { seat: me, trick } = view;
  const led = suitOf(trick[0]!.card);
  const winning = winningPlay(trick);
  const best = power(winning.card, led);
  const last = trick.length === SEAT_COUNT - 1;
  const wins = cards.filter((c) => power(c, led) > best);
  const loses = cards.filter((c) => power(c, led) <= best);
  const partner = partnerOf(me);
  /** The highest card that loses: following, just under the winner; throwing off, the most dangerous. */
  const duck = (safe: readonly Card[]) => most(safe, (c) => rankOf(c) + (suitOf(c) === TRUMP ? (nilling(me, view) ? 20 : -20) : 0));
  if (nilling(me, view)) return loses.length > 0 ? duck(loses) : last ? most(wins, (c) => power(c, led)) : least(wins, (c) => power(c, led));
  // The other side's nil has it: leave it there.
  if (teamOf(winning.seat) !== teamOf(me) && nilling(winning.seat, view) && loses.length > 0) return duck(loses);
  // A partner's nil is about to break: take it from them.
  if (nilling(partner, view)) {
    if (wins.length === 0) return least(cards, cost);
    const partnerPlayed = trick.some((p) => p.seat === partner);
    if (partnerPlayed && winning.seat !== partner && !wants) return loses.length > 0 ? duck(loses) : least(wins, (c) => power(c, led));
    return last || partnerPlayed ? least(wins, (c) => power(c, led)) : most(wins, (c) => power(c, led) - (suitOf(c) === TRUMP && led !== TRUMP ? 2 * rankOf(c) : 0));
  }
  if (!wants) return loses.length > 0 ? duck(loses) : last ? most(wins, (c) => power(c, led)) : least(wins, (c) => power(c, led));
  if (wins.length === 0) return least(cards, cost);
  // The partner has it, and nobody is likely to take it from them.
  if (winning.seat === partner && (last || best > 100 || rankOf(winning.card) > 12)) return loses.length > 0 ? least(loses, cost) : least(wins, cost);
  if (last || suitOf(wins[0]!) !== led) return least(wins, (c) => power(c, led));
  const top = most(wins, (c) => power(c, led));
  // Second to play, a middling card is only thrown under a higher one.
  if (trick.length === 1 && rankOf(top) < 13) return least(cards, cost);
  return top;
}

/** Its card, or its bid by the count, from what a seat sees. Every imagined hand is played out by it, so it is quick. */
export function policy(view: Sight): Action {
  if (view.phase === 'bid') return { type: 'bid', bid: countBid(view.hand) };
  const cards = legalFrom(view.hand, view.trick[0] ? suitOf(view.trick[0].card) : null, view.broken);
  return { type: 'play', card: cards.length === 1 ? cards[0]! : policyCard(cards, view) };
}

function policyCard(cards: readonly Card[], view: Sight): Card {
  const mine = teamOf(view.seat);
  const left = view.hand.length;
  const theirs = needed((1 - mine) as Team, view);
  // It wants tricks while its side needs them, or while taking them can still set the other side.
  const wants = needed(mine, view) > 0 || (theirs > 0 && theirs >= left - 1);
  return view.trick.length === 0 ? lead(cards, view, wants) : follow(cards, view, wants);
}

// ---------------------------------------------------------------------------
// An imagined hand, played out
// ---------------------------------------------------------------------------

/** A hand under way, played on in place: the engine's rules (`legalFrom`, `winningPlay`, `teamResult`) without its history. */
interface Sim {
  phase: 'play';
  seat: Seat;
  turn: Seat;
  hand: readonly Card[];
  hands: (readonly Card[])[];
  bids: number[];
  tricksWon: number[];
  trick: TrickPlay[];
  broken: boolean;
}

function step(sim: Sim, card: Card): void {
  const seat = sim.turn;
  sim.hands[seat] = sim.hands[seat]!.filter((c) => c !== card);
  sim.trick.push({ seat, card });
  if (suitOf(card) === TRUMP) sim.broken = true;
  sim.turn = next(seat);
  if (sim.trick.length === SEAT_COUNT) {
    sim.turn = winningPlay(sim.trick).seat;
    sim.tricksWon[sim.turn]!++;
    sim.trick = [];
  }
  sim.seat = sim.turn;
  sim.hand = sim.hands[sim.turn]!;
}

function playOut(sim: Sim): void {
  while (sim.hand.length > 0) step(sim, (policy(sim as unknown as Sight) as { card: Card }).card);
}

/** What the hand came to for `side`: its points less the other's, a bag charged as it is taken, and the game if this wins it. */
function worth(sim: Sim, side: Team, view: SpadesView): number {
  const results = ([0, 1] as const).map((t) => teamResult([sim.bids[t]!, sim.bids[t + 2]!], [sim.tricksWon[t]!, sim.tricksWon[t + 2]!], view.bags[t]));
  const value = (t: Team) => results[t]!.points + results[t]!.penalty - (results[t]!.bags * BAG_PENALTY) / BAG_LIMIT;
  const other = (1 - side) as Team;
  const [mine, theirs] = [view.score[side] + results[side]!.points, view.score[other] + results[other]!.points];
  const { to } = view.rules;
  const over = mine !== theirs && [mine, theirs].some((x) => x >= to || x <= -to);
  return value(side) - value(other) + (over ? (mine > theirs ? WIN : -WIN) : 0);
}

export function spadesPlayer(name: string, k: SpadesKnobs): Player<SpadesView, Action> {
  return {
    name,
    act(view: SpadesView, rng: Rng): Action {
      const mine = policy(view);
      const me = view.seat;
      const count = k.deals * (mine.type === 'bid' ? BID_DEALS : 1);
      const candidates =
        mine.type === 'bid'
          ? // Nil, and the numbers round the count.
            legalActions(view).filter((a) => a.type === 'bid' && (a.bid === 0 || Math.abs(a.bid - Math.max(1, Math.round(countTricks(view.hand)))) <= ROUND))
          : legalActions(view);
      if (candidates.length === 1 || k.deals <= 0) return mine;
      const deadline = k.thinkMs === null ? null : now() + k.thinkMs;
      const shown = k.reads ? voids(view) : null;
      const sizes = SEATS.map((s) => (s === me ? 0 : view.handSizes[s]));
      function* deals() {
        for (let i = 0; i < count; i++) {
          const hands: (readonly Card[])[] = dealUnseen(view.unseen, sizes, shown, rng);
          hands[me] = view.hand;
          yield { hands, bids: SEATS.map((s) => view.bids[s] ?? countBid(hands[s]!)) };
        }
      }
      const problem: Problem<{ hands: (readonly Card[])[]; bids: number[] }, Action> = {
        candidates,
        deals: deals(),
        judge: ({ hands, bids }, action) => {
          const bidding = action.type === 'bid';
          // Once the bids are in, the turn is at the Dealer's left, who leads.
          const turn = bidding ? view.leader : view.turn;
          const sim: Sim = {
            phase: 'play', seat: turn, turn, hands: [...hands], hand: hands[turn]!, broken: view.broken, trick: [...view.trick], tricksWon: [...view.tricksWon],
            bids: bidding ? bids.map((b, s) => (s === me ? action.bid : b)) : bids,
          };
          if (action.type === 'play') step(sim, action.card);
          playOut(sim);
          return worth(sim, teamOf(me), view) - (action.type === 'bid' && action.bid === 0 ? nilCaution(count) : 0);
        },
      };
      const rated = evaluate(problem, rng, { clock: deadline === null ? null : { deadline, minDeals: MIN_DEALS } })!;
      // Among equals, the policy's own choice.
      const same = JSON.stringify(mine);
      const nil = rated.find((r) => r.candidate.type === 'bid' && r.candidate.bid === 0);
      // Nobody slips into a nil: it is bid because it looks best, or not at all.
      const open = nil && rated.some((r) => r.value > nil.value) ? rated.filter((r) => r !== nil) : rated;
      return choose(open, rng, k.slips, { prefer: candidates.find((a) => JSON.stringify(a) === same) });
    },
  };
}
