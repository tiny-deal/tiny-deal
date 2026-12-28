// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts heuristics: which three cards to pass, and how to steer a hand away
 * from points — except for the one card everybody wants.
 *
 * Every other game here is about winning tricks. This one inverts it: the
 * default answer to "should I take this trick?" is no, and the interesting
 * question is which card ducks it while shedding the most danger. Three
 * things override the default:
 *
 * - The **J♦** is worth −10, so a trick containing it is worth winning.
 * - The **Q♠** is worth 13, so it is worth shedding at almost any price, and
 *   worth never being under when spades are led.
 * - A seat that ducks *every* trick lets one hand sweep the deal, so the last
 *   player to a trick with nothing in it takes it.
 *
 * That last one earns its keep. An earlier version instead watched for a moon
 * in progress and had the other seats fight to break it. Measured over ~600
 * deals in the arena, it made moons *more* common, not less: the defenders
 * burned their high cards on pointless tricks and handed the shooter a clear
 * run at the rest. Taking dead tricks as a matter of course left the moon rate
 * where it was (~4% of deals) but removed a large positional bias — one seat
 * was shooting six times as often as another with the same agent — because no
 * seat could quietly sweep any more. Don't re-add a moon detector without
 * measuring it; this one looked obviously right and was not.
 */

import { rankOf, suitOf, type Card, type Suit } from '../../engine/cards';
import {
  JACK_OF_DIAMONDS,
  JACK_VALUE,
  legalFrom,
  MOON,
  passTarget,
  QUEEN_OF_SPADES,
  trickWinner,
  type HeartsView,
  type PassDirection,
  type Seat,
  type TrickPlay,
} from '../../engine/hearts';
import { shuffle, type Rng } from '../../engine/rng';

export type Hands = readonly [readonly Card[], readonly Card[], readonly Card[], readonly Card[]];

export interface Table {
  hands: Hands;
  turn: Seat;
  leader: Seat;
  trick: readonly TrickPlay[];
  /** What each seat has taken so far this deal. */
  taken: readonly (readonly Card[])[];
  heartsBroken: boolean;
  /** Tricks completed, so the first-trick rules know whether they apply. */
  tricksPlayed: number;
  /** The J♦ is a plain card (a house rule). Absent: it takes off 10. */
  noJack?: boolean;
}

const next = (s: Seat): Seat => ((s + 1) % 4) as Seat;
const byRank = (a: Card, b: Card) => rankOf(a) - rankOf(b);

export function legalAt(table: Table, seat: Seat): Card[] {
  return legalFrom(table.hands[seat], {
    led: table.trick[0] ? suitOf(table.trick[0].card) : null,
    firstTrick: table.tricksPlayed === 0,
    opening: table.tricksPlayed === 0 && table.trick.length === 0,
    heartsBroken: table.heartsBroken,
  });
}

/** Score a finished deal exactly as the engine does, moon and jack included. */
export function scoreTaken(taken: readonly (readonly Card[])[], noJack = false): [number, number, number, number] {
  const hearts = taken.map((cs) => cs.filter((c) => suitOf(c) === 'H').length);
  const shooter = ([0, 1, 2, 3] as Seat[]).find((s) => hearts[s] === 13 && taken[s]!.includes(QUEEN_OF_SPADES)) ?? null;
  return ([0, 1, 2, 3] as Seat[]).map((s) => {
    const jack = !noJack && taken[s]!.includes(JACK_OF_DIAMONDS) ? JACK_VALUE : 0;
    if (shooter !== null) return (s === shooter ? 0 : MOON) + jack;
    return hearts[s]! + (taken[s]!.includes(QUEEN_OF_SPADES) ? 13 : 0) + jack;
  }) as [number, number, number, number];
}

/** Which seat is currently winning the trick, and with what. */
function leaderOf(trick: readonly TrickPlay[]): TrickPlay | null {
  if (trick.length === 0) return null;
  const led = suitOf(trick[0]!.card);
  return trick.reduce((a, b) => (suitOf(b.card) === led && rankOf(b.card) > rankOf(a.card) ? b : a));
}

/** Penalty points already on the table, the jack's bonus included. */
function pointsOnTable(trick: readonly TrickPlay[], noJack: boolean): number {
  return trick.reduce((n, p) => {
    if (p.card === JACK_OF_DIAMONDS && !noJack) return n + JACK_VALUE;
    if (p.card === QUEEN_OF_SPADES) return n + 13;
    return n + (suitOf(p.card) === 'H' ? 1 : 0);
  }, 0);
}

/** How much this seat would rather not be holding a card, ignoring the trick. */
function danger(card: Card, noJack: boolean): number {
  if (card === QUEEN_OF_SPADES) return 100;
  if (card === JACK_OF_DIAMONDS && !noJack) return -100; // the one card to keep
  const r = rankOf(card);
  if (suitOf(card) === 'S' && r > 12) return 60 + r; // A♠ and K♠: queen-catchers
  if (suitOf(card) === 'H') return 20 + r;
  return r;
}

/**
 * The heuristic policy: one card, from this seat's point of view. Used by the
 * easy agent and as the rollout policy inside the sampling agents.
 */
export function policyCard(table: Table, seat: Seat, rng?: Rng): Card {
  const legal = legalAt(table, seat);
  if (legal.length === 1) return legal[0]!;
  const noJack = table.noJack === true;
  const best = leaderOf(table.trick);
  const led = table.trick[0] ? suitOf(table.trick[0]!.card) : null;

  // --- Leading.
  if (led === null) return leadCard(table, seat, legal, rng);

  const following = suitOf(legal[0]!) === led;
  if (!following) return discard(legal, noJack, rng);

  // --- Following suit. Sort into cards that would take the trick and cards
  // that would not; the split is what every decision below turns on.
  const wins = legal.filter((c) => rankOf(c) > rankOf(best!.card)).sort(byRank);
  const ducks = legal.filter((c) => rankOf(c) <= rankOf(best!.card)).sort(byRank);
  const onTable = pointsOnTable(table.trick, noJack);
  const last = table.trick.length === 3;

  // Last to play on a trick with nothing in it: take it. It is final, so no
  // point can arrive on it any more, and the only cost is the lead. Ducking
  // every dead trick is how one hand quietly sweeps the whole deal.
  if (last && onTable === 0 && wins.length > 0) {
    const cheap = wins.filter((c) => rankOf(c) <= 11);
    if (cheap.length > 0) return cheap[cheap.length - 1]!;
  }

  // The jack is here and this is the last card: take it if you can.
  if (!noJack && table.trick.some((p) => p.card === JACK_OF_DIAMONDS) && wins.length > 0) {
    // Only worth it if the rest of the trick is not worse than the jack's −10.
    if (onTable < 0 || (last && onTable < 10)) return wins[wins.length - 1]!;
  }

  // The queen is out there and spades are led: get under her, or shed a
  // queen-catcher if you cannot.
  if (led === 'S' && legal.includes(QUEEN_OF_SPADES) && ducks.includes(QUEEN_OF_SPADES)) {
    return QUEEN_OF_SPADES;
  }

  // Duck as high as you can: a losing card is a free chance to shed a big
  // one, and every duck here already sits under the trick's best card.
  if (ducks.length > 0) return ducks[ducks.length - 1]!;
  // Forced to win: do it as cheaply as possible, unless the trick is a gift.
  if (onTable < 0 && last) return wins[wins.length - 1]!;
  return wins[0]!;
}

/** Leading: short suits first, low cards, and never a spade under the queen. */
function leadCard(table: Table, seat: Seat, legal: readonly Card[], rng?: Rng): Card {
  const hand = table.hands[seat];
  const queenGone = table.taken.some((t) => t.includes(QUEEN_OF_SPADES)) || table.trick.some((p) => p.card === QUEEN_OF_SPADES);
  const holdsQueen = hand.includes(QUEEN_OF_SPADES);
  const counts = new Map<Suit, number>();
  for (const c of hand) counts.set(suitOf(c), (counts.get(suitOf(c)) ?? 0) + 1);

  const cost = (c: Card): number => {
    const s = suitOf(c);
    let n = rankOf(c);
    // A short suit is worth emptying: a void is how you shed the queen later.
    n += (counts.get(s) ?? 0) * 1.5;
    // Leading a high spade while the queen is loose invites her onto your trick.
    if (s === 'S' && !queenGone && !holdsQueen && rankOf(c) > 12) n += 40;
    // Leading a low spade is how you flush the queen out of someone else.
    if (s === 'S' && !queenGone && !holdsQueen && rankOf(c) < 12) n -= 8;
    // Never lead the queen into three unknown hands.
    if (c === QUEEN_OF_SPADES) n += 60;
    // Nor the jack, which you would be giving away.
    if (c === JACK_OF_DIAMONDS && !table.noJack) n += 50;
    // A heart lead gives a point away for nothing while anything else is legal.
    if (s === 'H') n += 12;
    return n;
  };
  return cheapest(legal, cost, rng);
}

/** Void in the led suit: shed the most dangerous card you hold. */
function discard(legal: readonly Card[], noJack: boolean, rng?: Rng): Card {
  return cheapest(legal, (c) => -danger(c, noJack), rng);
}

/**
 * The lowest-cost card, with a little noise. The noise is drawn once per card
 * and folded into the cost, rather than added inside the comparator, where it
 * would make the ordering inconsistent and the sort's result arbitrary.
 */
function cheapest(cards: readonly Card[], cost: (c: Card) => number, rng?: Rng): Card {
  const keyed = cards.map((c) => ({ card: c, key: cost(c) + (rng ? rng() * 3 : 0) }));
  return keyed.sort((a, b) => a.key - b.key)[0]!.card;
}

/** Play a table out to the end with the policy. Returns points per seat. */
export function rollout(table: Table, rng: Rng): [number, number, number, number] {
  let t: Table = {
    ...table,
    hands: [...table.hands] as unknown as Hands,
    trick: [...table.trick],
    taken: table.taken.map((x) => [...x]),
  };
  let guard = 0;
  while (t.hands.some((h) => h.length > 0) && guard++ < 60) {
    const seat = t.turn;
    const card = policyCard(t, seat, rng);
    const hands = t.hands.map((h, i) => (i === seat ? h.filter((c) => c !== card) : h)) as unknown as Hands;
    const trick = [...t.trick, { seat, card }];
    const heartsBroken = t.heartsBroken || suitOf(card) === 'H';
    if (trick.length < 4) {
      t = { ...t, hands, trick, heartsBroken, turn: next(seat) };
      continue;
    }
    const winner = trickWinner(trick);
    const taken = t.taken.map((x, i) => (i === winner ? [...x, ...trick.map((p) => p.card)] : x));
    t = { ...t, hands, trick: [], taken, heartsBroken, leader: winner, turn: winner, tricksPlayed: t.tricksPlayed + 1 };
  }
  return scoreTaken(t.taken, t.noJack);
}

/**
 * Deal the unseen cards out to the other three seats. Unlike Ninety-Nine every
 * card is in somebody's hand, so a sampled world is always complete.
 */
export function sampleHands(
  mine: readonly Card[],
  unseen: readonly Card[],
  me: Seat,
  sizes: readonly [number, number, number, number],
  rng: Rng,
): Hands {
  const pool = shuffle(unseen, rng);
  const hands: Card[][] = [[], [], [], []];
  hands[me] = [...mine];
  let i = 0;
  for (const s of [0, 1, 2, 3] as Seat[]) {
    if (s === me) continue;
    hands[s] = pool.slice(i, i + sizes[s]);
    i += sizes[s];
  }
  return hands as unknown as Hands;
}

/**
 * Which three to pass. You are handing them to an opponent, so the ranking is
 * the same `danger` the discard uses, with one twist: the queen is only worth
 * passing if you cannot protect her. Holding A♠ K♠ Q♠ plus low spades is a
 * safe queen; holding her bare is a liability.
 */
export function passChoice(hand: readonly Card[], direction: PassDirection, rng?: Rng, noJack = false): Card[] {
  const spades = hand.filter((c) => suitOf(c) === 'S');
  const guards = spades.filter((c) => rankOf(c) < 12).length;
  const worth = (c: Card): number => {
    if (c === JACK_OF_DIAMONDS && !noJack) return -200; // never
    if (c === QUEEN_OF_SPADES) return guards >= 3 ? 30 : 120;
    let n = danger(c, noJack);
    // Passing across is the safest direction to send a dangerous card, because
    // you get a whole round of play before it can come back at you.
    if (direction === 'across') n += 3;
    return n;
  };
  const keyed = hand.map((c) => ({ card: c, key: worth(c) + (rng ? rng() * 2 : 0) }));
  return keyed.sort((a, b) => b.key - a.key).slice(0, 3).map((k) => k.card);
}

/**
 * Deal the unseen cards as a careful player would imagine them (notebook 142): the three this seat passed are
 * still with the seat it passed them to (until they are played), and a seat that has shown out of a suit is dealt
 * none of it. `sampleHands` deals the unseen cards blind; this is the same draw with what the table has shown kept.
 * Falls back to the blind deal in the rare world it cannot complete.
 */
export function informedHands(view: HeartsView, rng: Rng): Hands {
  const me = view.seat;
  const voids: Set<Suit>[] = [new Set(), new Set(), new Set(), new Set()];
  const showOut = (plays: readonly { seat: Seat; card: Card }[]) => {
    const led = plays[0] ? suitOf(plays[0].card) : null;
    for (const p of plays) if (led && suitOf(p.card) !== led) voids[p.seat]!.add(led);
  };
  for (const t of view.tricks) showOut(t.plays);
  showOut(view.trick);
  const unseen = new Set(view.unseen);
  const hands: Card[][] = [[], [], [], []];
  hands[me] = [...view.hand];
  const need = [...view.handSizes];
  need[me] = 0;
  if (view.direction !== 'hold' && view.sent.length > 0) {
    const to = passTarget(me, view.direction);
    for (const c of view.sent)
      if (unseen.has(c)) {
        hands[to]!.push(c);
        unseen.delete(c);
        need[to]!--;
      }
  }
  for (let attempt = 0; attempt < 20; attempt++) {
    const deal = hands.map((h) => [...h]);
    const left = [...need];
    // The most constrained cards first: those fewest seats may hold.
    const pool = shuffle([...unseen], rng).map((c) => ({ c, seats: ([0, 1, 2, 3] as Seat[]).filter((s) => s !== me && !voids[s]!.has(suitOf(c))) }));
    pool.sort((a, b) => a.seats.length - b.seats.length);
    let ok = true;
    for (const { c, seats } of pool) {
      const open = seats.filter((s) => left[s]! > 0);
      if (open.length === 0) {
        ok = false;
        break;
      }
      // Weighted by room left, which is how a uniform deal would fall.
      let r = rng() * open.reduce((t: number, s) => t + left[s]!, 0);
      let pick = open[0]!;
      for (const s of open) {
        r -= left[s]!;
        if (r < 0) {
          pick = s;
          break;
        }
      }
      deal[pick]!.push(c);
      left[pick]!--;
    }
    if (ok) return deal as unknown as Hands;
  }
  return sampleHands(view.hand, view.unseen, me, view.handSizes, rng);
}
