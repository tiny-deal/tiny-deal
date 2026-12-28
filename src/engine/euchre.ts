// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre rules engine. Same design as the German Whist engine: pure
 * functions over immutable state, deterministic from a seed plus a list of
 * actions, and views that expose only what a seat is entitled to know.
 *
 * See docs/rules-euchre.md for the rules this file implements.
 */

import { makeCard, rankOf, suitOf, SUITS, type Card, type Rank, type Suit } from './cards';
import { mulberry32, shuffle } from './rng';

export type Seat = 0 | 1 | 2 | 3;
export type Team = 0 | 1;
export type EuchrePhase = 'bid1' | 'discard' | 'bid2' | 'play' | 'handOver' | 'over';

export const EUCHRE_RANKS: readonly Rank[] = [9, 10, 11, 12, 13, 14];
export const EUCHRE_DECK: readonly Card[] = SUITS.flatMap((s) => EUCHRE_RANKS.map((r) => makeCard(r, s)));
export const GAME_TO = 10;
export const HAND_SIZE = 5;

export type Action =
  | { type: 'pass' }
  | { type: 'orderUp'; alone: boolean }
  | { type: 'discard'; card: Card }
  | { type: 'call'; suit: Suit; alone: boolean }
  | { type: 'play'; card: Card }
  | { type: 'next' };

export interface Bid {
  seat: Seat;
  round: 1 | 2;
  action: 'pass' | 'orderUp' | 'call';
  suit?: Suit;
  alone?: boolean;
}

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface EuchreTrick {
  leader: Seat;
  plays: readonly TrickPlay[];
  winner: Seat;
}

export interface HandResult {
  handIndex: number;
  dealer: Seat;
  maker: Seat;
  trump: Suit;
  alone: boolean;
  tricks: readonly [number, number];
  /** Points awarded [team 0, team 1]. */
  points: readonly [number, number];
  euchred: boolean;
  /** A lay-down loner: proven a sweep when play began, so it was never played. Every hand is still as dealt. */
  laidDown?: boolean;
}

export interface EuchreState {
  readonly seed: number;
  readonly handIndex: number;
  readonly dealer: Seat;
  readonly phase: EuchrePhase;
  readonly hands: readonly [readonly Card[], readonly Card[], readonly Card[], readonly Card[]];
  /** Undealt cards; kitty[0] is the upcard. The dealer's discard is appended when made. */
  readonly kitty: readonly Card[];
  readonly upcard: Card;
  /** Set once round one is over without a bid. */
  readonly upcardTurnedDown: boolean;
  readonly trump: Suit | null;
  readonly maker: Seat | null;
  readonly alone: boolean;
  readonly sittingOut: Seat | null;
  /** True while the dealer still holds the picked-up upcard (public knowledge). */
  readonly dealerHoldsUpcard: boolean;
  readonly bids: readonly Bid[];
  readonly leader: Seat;
  readonly turn: Seat;
  readonly trick: readonly TrickPlay[];
  readonly tricks: readonly EuchreTrick[];
  /** Tricks won this hand [team 0, team 1]. */
  readonly handTricks: readonly [number, number];
  readonly score: readonly [number, number];
  readonly results: readonly HandResult[];
  readonly winner: Team | null;
  /** Every action applied, in order. seed + actions fully define a game. */
  readonly actions: readonly Action[];
}

export function teamOf(seat: Seat): Team {
  return (seat % 2) as Team;
}

export function next(seat: Seat): Seat {
  return ((seat + 1) % 4) as Seat;
}

export function partnerOf(seat: Seat): Seat {
  return ((seat + 2) % 4) as Seat;
}

export function sameColour(suit: Suit): Suit {
  switch (suit) {
    case 'S': return 'C';
    case 'C': return 'S';
    case 'H': return 'D';
    case 'D': return 'H';
  }
}

export function isRightBower(card: Card, trump: Suit): boolean {
  return rankOf(card) === 11 && suitOf(card) === trump;
}

export function isLeftBower(card: Card, trump: Suit): boolean {
  return rankOf(card) === 11 && suitOf(card) === sameColour(trump);
}

/** The suit a card belongs to for following purposes (the left bower is a trump). */
export function effectiveSuit(card: Card, trump: Suit | null): Suit {
  if (trump !== null && isLeftBower(card, trump)) return trump;
  return suitOf(card);
}

/** Strength of a card given the suit led; higher wins. 0 means it cannot win. */
export function power(card: Card, ledSuit: Suit, trump: Suit): number {
  if (isRightBower(card, trump)) return 100;
  if (isLeftBower(card, trump)) return 99;
  const s = suitOf(card);
  if (s === trump) return 50 + rankOf(card);
  if (s === ledSuit) return rankOf(card);
  return 0;
}

export function trickWinner(plays: readonly TrickPlay[], trump: Suit): Seat {
  const led = effectiveSuit(plays[0]!.card, trump);
  let best = plays[0]!;
  let bestPower = power(best.card, led, trump);
  for (const p of plays.slice(1)) {
    const pw = power(p.card, led, trump);
    if (pw > bestPower) {
      best = p;
      bestPower = pw;
    }
  }
  return best.seat;
}

// ---------------------------------------------------------------------------
// The lay-down loner
// ---------------------------------------------------------------------------

/**
 * The lay-down loner (docs/rules-euchre.md): a loner its caller can *prove*
 * takes all five tricks, from what the caller alone can see — their own five
 * cards, trump, where they sit, and the cards they know are out of play (a
 * turned-down upcard, their own discard). Everything else is unseen, and the
 * two opponents are assumed to hold the worst of it for the caller and play
 * it as badly for them as the rules allow: following suit only when they
 * choose to show it, void in anything they have not been seen to hold.
 *
 * So it is never luck. The owner: *"It only feels fair and earned if it is a
 * knowable lay-down loner from information that the caller has access to."*
 * It comes up in about one deal in a hundred.
 *
 * The test is cautious: it lets one opponent hold every unseen card at once,
 * so a sweep it misses is possible, but a sweep it finds is certain.
 */
const isTrump = (c: Card, trump: Suit) => effectiveSuit(c, trump) === trump;
const without = (cards: readonly Card[], x: Card) => cards.filter((c) => c !== x);

/** The caller leads every trick from here. `voids`: suits each opponent has shown it holds none of. */
function sweepsFromLead(hand: readonly Card[], unseen: readonly Card[], voids: readonly [ReadonlySet<Suit>, ReadonlySet<Suit>], trump: Suit): boolean {
  const bothVoid = (s: Suit) => voids[0].has(s) && voids[1].has(s);
  const outTrumps = bothVoid(trump) ? [] : unseen.filter((c) => isTrump(c, trump));
  const top = outTrumps.length ? Math.max(...outTrumps.map((c) => power(c, trump, trump))) : -1;
  // One opponent may hold every trump out and give up its lowest each time:
  // each of the caller's trumps above the best of them draws one.
  const boss = hand.filter((c) => isTrump(c, trump) && power(c, trump, trump) > top).length;
  if (boss < outTrumps.length) return false;
  // Trumps drawn, every other card must be the best left in its suit.
  for (const c of hand) {
    if (isTrump(c, trump)) continue;
    const s = effectiveSuit(c, trump);
    if (bothVoid(s)) continue;
    if (unseen.some((u) => effectiveSuit(u, trump) === s && power(u, s, trump) > power(c, s, trump))) return false;
  }
  return true;
}

function legalFor(hand: readonly Card[], led: Suit, trump: Suit): readonly Card[] {
  const follow = hand.filter((c) => effectiveSuit(c, trump) === led);
  return follow.length ? follow : hand;
}

/**
 * Whether a loner of these five cards is a certain sweep. `position` is how
 * many opponents play before the caller to the first trick: 0 when the
 * caller leads it, 1 when they play second, 2 when they play last.
 */
export function provenSweep(hand: readonly Card[], unseen: readonly Card[], trump: Suit, position: 0 | 1 | 2): boolean {
  const none = (): [Set<Suit>, Set<Suit>] => [new Set(), new Set()];
  if (position === 0) return sweepsFromLead(hand, unseen, none(), trump);
  // An opponent leads any card x; the other plays y before or after the caller.
  for (const x of unseen) {
    const led = effectiveSuit(x, trump);
    const rest = without(unseen, x);
    // Whether the caller's card c wins the trick over x and y, and sweeps after it.
    const wins = (c: Card, y: Card) => {
      const voids = none();
      if (effectiveSuit(y, trump) !== led) voids[1].add(led);
      const best = Math.max(power(x, led, trump), power(y, led, trump));
      return power(c, led, trump) > best && sweepsFromLead(without(hand, c), without(rest, y), voids, trump);
    };
    const answered =
      position === 1
        ? // Second: the caller commits before the last opponent plays.
          legalFor(hand, led, trump).some((c) => rest.every((y) => wins(c, y)))
        : // Last: the caller sees both cards first.
          rest.every((y) => legalFor(hand, led, trump).some((c) => wins(c, y)));
    if (!answered) return false;
  }
  return true;
}

function handSeed(seed: number, handIndex: number): number {
  return (Math.imul(seed ^ 0x9e3779b9, 1_000_003) + handIndex * 7919) >>> 0;
}

function deal(seed: number, handIndex: number, dealer: Seat, score: readonly [number, number], results: readonly HandResult[], actions: readonly Action[]): EuchreState {
  const deck = shuffle(EUCHRE_DECK, mulberry32(handSeed(seed, handIndex)));
  const hands: [Card[], Card[], Card[], Card[]] = [[], [], [], []];
  for (let i = 0; i < HAND_SIZE * 4; i++) hands[i % 4]!.push(deck[i]!);
  const kitty = deck.slice(HAND_SIZE * 4);
  const first = next(dealer);
  return {
    seed,
    handIndex,
    dealer,
    phase: 'bid1',
    hands: [sortHand(hands[0]), sortHand(hands[1]), sortHand(hands[2]), sortHand(hands[3])],
    kitty,
    upcard: kitty[0]!,
    upcardTurnedDown: false,
    trump: null,
    maker: null,
    alone: false,
    sittingOut: null,
    dealerHoldsUpcard: false,
    bids: [],
    leader: first,
    turn: first,
    trick: [],
    tricks: [],
    handTricks: [0, 0],
    score,
    results,
    winner: null,
    actions,
  };
}

function sortHand(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const s = SUITS.indexOf(suitOf(a)) - SUITS.indexOf(suitOf(b));
    return s !== 0 ? s : rankOf(b) - rankOf(a);
  });
}

export function newEuchreGame(seed: number, dealer: Seat = 3): EuchreState {
  return deal(seed, 0, dealer, [0, 0], [], []);
}

/**
 * A hand from a given deal (the lab's fixtures and positions): the four hands, the kitty (its first card the
 * upcard), the Dealer and the score before the hand. Not reachable by `replayEuchre`, so never used for a game
 * that is recorded.
 */
export function euchreFromDeal(hands: readonly (readonly Card[])[], kitty: readonly Card[], dealer: Seat, score: readonly [number, number] = [0, 0]): EuchreState {
  const s = deal(0, 0, dealer, score, [], []);
  return { ...s, hands: [sortHand(hands[0]!), sortHand(hands[1]!), sortHand(hands[2]!), sortHand(hands[3]!)], kitty: [...kitty], upcard: kitty[0]! };
}

export class EuchreIllegalAction extends Error {}

/** Legal cards for `seat` to play right now (empty if not their turn to play). */
export function legalCards(state: EuchreState, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat || state.trump === null) return [];
  const hand = state.hands[seat];
  const led = state.trick[0];
  if (!led) return [...hand];
  const ledSuit = effectiveSuit(led.card, state.trump);
  const following = hand.filter((c) => effectiveSuit(c, state.trump) === ledSuit);
  return following.length > 0 ? following : [...hand];
}

/** Whether `seat` may pass right now (the dealer cannot in round two). */
export function canPass(state: EuchreState, seat: Seat): boolean {
  if (state.turn !== seat) return false;
  if (state.phase === 'bid1') return true;
  if (state.phase === 'bid2') return seat !== state.dealer;
  return false;
}

/** Suits `seat` may name in round two. */
export function callableSuits(state: EuchreState): Suit[] {
  return SUITS.filter((s) => s !== suitOf(state.upcard));
}

function playersInHand(state: EuchreState): number {
  return state.sittingOut === null ? 4 : 3;
}

function nextActive(state: EuchreState, seat: Seat): Seat {
  let s = next(seat);
  if (s === state.sittingOut) s = next(s);
  return s;
}

function startPlay(state: EuchreState): EuchreState {
  const first = nextActive(state, state.dealer);
  const playing: EuchreState = { ...state, phase: 'play', leader: first, turn: first, trick: [] };
  if (!state.alone || !layDown(playing)) return playing;
  // Laid down: the caller takes all five, and nobody plays a card.
  const team = teamOf(state.maker!);
  return scoreHand({ ...playing, handTricks: team === 0 ? [HAND_SIZE, 0] : [0, HAND_SIZE] }, true);
}

/** Whether a loner just made is a lay-down, from what its caller can see as play begins. */
function layDown(state: EuchreState): boolean {
  const maker = state.maker!;
  const hand = state.hands[maker];
  // Out of play, and the caller knows it: a turned-down upcard; the upcard
  // left in the kitty when the Dealer sits out; the caller's own discard.
  const known = new Set<Card>(hand);
  if (state.upcardTurnedDown || state.sittingOut === state.dealer) known.add(state.upcard);
  if (maker === state.dealer && state.kitty.length > 0 && !state.upcardTurnedDown) known.add(state.kitty[state.kitty.length - 1]!);
  const unseen = EUCHRE_DECK.filter((c) => !known.has(c));
  let position = 0;
  for (let s = state.leader; s !== maker; s = nextActive(state, s)) position++;
  return provenSweep(hand, unseen, state.trump!, position as 0 | 1 | 2);
}

function scoreHand(state: EuchreState, laidDown = false): EuchreState {
  const makerTeam = teamOf(state.maker!);
  const made = state.handTricks[makerTeam];
  const points: [number, number] = [0, 0];
  let euchred = false;
  if (made >= 3) {
    const p = made === 5 ? (state.alone ? 4 : 2) : 1;
    points[makerTeam] = p;
  } else {
    euchred = true;
    points[1 - makerTeam] = 2;
  }
  const score: [number, number] = [state.score[0] + points[0], state.score[1] + points[1]];
  const result: HandResult = {
    handIndex: state.handIndex,
    dealer: state.dealer,
    maker: state.maker!,
    trump: state.trump!,
    alone: state.alone,
    tricks: state.handTricks,
    points,
    euchred,
    ...(laidDown ? { laidDown } : {}),
  };
  const winner: Team | null = score[0] >= GAME_TO ? 0 : score[1] >= GAME_TO ? 1 : null;
  return {
    ...state,
    phase: winner === null ? 'handOver' : 'over',
    score,
    results: [...state.results, result],
    winner,
  };
}

/** Apply an action for the player whose turn it is. Throws on illegal actions. */
export function applyAction(state: EuchreState, action: Action): EuchreState {
  const seat = state.turn;
  const actions = [...state.actions, action];

  switch (state.phase) {
    case 'bid1': {
      if (action.type === 'pass') {
        const bids = [...state.bids, { seat, round: 1 as const, action: 'pass' as const }];
        if (bids.length === 4) {
          const first = next(state.dealer);
          return { ...state, bids, upcardTurnedDown: true, phase: 'bid2', turn: first, actions };
        }
        return { ...state, bids, turn: next(seat), actions };
      }
      if (action.type === 'orderUp') {
        const trump = suitOf(state.upcard);
        const bids = [...state.bids, { seat, round: 1 as const, action: 'orderUp' as const, suit: trump, alone: action.alone }];
        const sittingOut = action.alone ? partnerOf(seat) : null;
        let s: EuchreState = { ...state, bids, trump, maker: seat, alone: action.alone, sittingOut, actions };
        if (sittingOut === state.dealer) {
          // Dealer sits out: their hand is dead, no pickup needed. Upcard stays in the kitty.
          return startPlay(s);
        }
        // Dealer picks up the upcard and must discard.
        const hands = s.hands.map((h) => [...h]) as [Card[], Card[], Card[], Card[]];
        hands[state.dealer] = sortHand([...hands[state.dealer]!, state.upcard]);
        s = { ...s, hands, kitty: state.kitty.slice(1), dealerHoldsUpcard: true, phase: 'discard', turn: state.dealer };
        return s;
      }
      break;
    }
    case 'discard': {
      if (action.type === 'discard') {
        if (!state.hands[seat].includes(action.card)) break;
        const hands = state.hands.map((h) => [...h]) as [Card[], Card[], Card[], Card[]];
        hands[seat] = hands[seat]!.filter((c) => c !== action.card);
        const dealerHoldsUpcard = action.card !== state.upcard;
        return startPlay({ ...state, hands, kitty: [...state.kitty, action.card], dealerHoldsUpcard, actions });
      }
      break;
    }
    case 'bid2': {
      if (action.type === 'pass') {
        if (!canPass(state, seat)) break;
        const bids = [...state.bids, { seat, round: 2 as const, action: 'pass' as const }];
        return { ...state, bids, turn: next(seat), actions };
      }
      if (action.type === 'call') {
        if (!callableSuits(state).includes(action.suit)) break;
        const bids = [...state.bids, { seat, round: 2 as const, action: 'call' as const, suit: action.suit, alone: action.alone }];
        const sittingOut = action.alone ? partnerOf(seat) : null;
        return startPlay({ ...state, bids, trump: action.suit, maker: seat, alone: action.alone, sittingOut, actions });
      }
      break;
    }
    case 'play': {
      if (action.type === 'play') {
        if (!legalCards(state, seat).includes(action.card)) break;
        const hands = state.hands.map((h) => [...h]) as [Card[], Card[], Card[], Card[]];
        hands[seat] = hands[seat]!.filter((c) => c !== action.card);
        const trick = [...state.trick, { seat, card: action.card }];
        const dealerHoldsUpcard = state.dealerHoldsUpcard && !(seat === state.dealer && action.card === state.upcard);
        if (trick.length < playersInHand(state)) {
          return { ...state, hands, trick, dealerHoldsUpcard, turn: nextActive(state, seat), actions };
        }
        const winner = trickWinner(trick, state.trump!);
        const tricks = [...state.tricks, { leader: state.leader, plays: trick, winner }];
        const t = teamOf(winner);
        const handTricks: [number, number] = t === 0 ? [state.handTricks[0] + 1, state.handTricks[1]] : [state.handTricks[0], state.handTricks[1] + 1];
        const s: EuchreState = { ...state, hands, trick: [], tricks, handTricks, dealerHoldsUpcard, leader: winner, turn: winner, actions };
        if (tricks.length === HAND_SIZE) return scoreHand(s);
        return s;
      }
      break;
    }
    case 'handOver': {
      if (action.type === 'next') {
        return deal(state.seed, state.handIndex + 1, next(state.dealer), state.score, state.results, actions);
      }
      break;
    }
    case 'over':
      break;
  }
  throw new EuchreIllegalAction(`Illegal ${action.type} by seat ${seat} in phase ${state.phase}`);
}

export function replayEuchre(seed: number, dealer: Seat, actions: readonly Action[]): EuchreState {
  return actions.reduce((s, a) => applyAction(s, a), newEuchreGame(seed, dealer));
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export interface EuchreView {
  seat: Seat;
  phase: EuchrePhase;
  dealer: Seat;
  turn: Seat;
  hand: readonly Card[];
  upcard: Card;
  upcardTurnedDown: boolean;
  trump: Suit | null;
  maker: Seat | null;
  alone: boolean;
  sittingOut: Seat | null;
  /**
   * The upcard was picked up and has not been played. Others cannot see the
   * dealer's discard, so they assume the dealer still holds it (discarding a
   * trump one was ordered up on is never sensible).
   */
  dealerHoldsUpcard: boolean;
  bids: readonly Bid[];
  leader: Seat;
  trick: readonly TrickPlay[];
  tricks: readonly EuchreTrick[];
  handTricks: readonly [number, number];
  score: readonly [number, number];
  handSizes: readonly [number, number, number, number];
  /** Cards whose location this seat does not know: other hands, the hidden kitty and the discard. */
  unseen: readonly Card[];
  /** Suits each seat has shown void in (by failing to follow), as effective suits. */
  voids: readonly (readonly Suit[])[];
  results: readonly HandResult[];
  winner: Team | null;
  /** The Dealer's own discard, to the Dealer only (null to everyone else, and before it is made). */
  discard: Card | null;
}

export function euchreView(state: EuchreState, seat: Seat): EuchreView {
  const mine = new Set(state.hands[seat]);
  const played = new Set<Card>();
  for (const t of state.tricks) for (const p of t.plays) played.add(p.card);
  for (const p of state.trick) played.add(p.card);
  const known = new Set<Card>([...mine, ...played]);
  // The upcard's location is always public knowledge (see dealerHoldsUpcard).
  known.add(state.upcard);
  const unseen = EUCHRE_DECK.filter((c) => !known.has(c));
  const pickedUp = state.maker !== null && state.trump === suitOf(state.upcard) && state.sittingOut !== state.dealer;
  const dealerHoldsUpcard = pickedUp && !played.has(state.upcard) && (seat !== state.dealer || state.hands[seat].includes(state.upcard));

  const voids: Suit[][] = [[], [], [], []];
  if (state.trump !== null) {
    const all = [...state.tricks.map((t) => t.plays), state.trick];
    for (const plays of all) {
      const led = plays[0];
      if (!led) continue;
      const ledSuit = effectiveSuit(led.card, state.trump);
      for (const p of plays.slice(1)) {
        if (effectiveSuit(p.card, state.trump) !== ledSuit && !voids[p.seat]!.includes(ledSuit)) voids[p.seat]!.push(ledSuit);
      }
    }
  }

  return {
    seat,
    phase: state.phase,
    dealer: state.dealer,
    turn: state.turn,
    hand: state.hands[seat],
    upcard: state.upcard,
    upcardTurnedDown: state.upcardTurnedDown,
    trump: state.trump,
    maker: state.maker,
    alone: state.alone,
    sittingOut: state.sittingOut,
    dealerHoldsUpcard,
    bids: state.bids,
    leader: state.leader,
    trick: state.trick,
    tricks: state.tricks,
    handTricks: state.handTricks,
    score: state.score,
    handSizes: [state.hands[0].length, state.hands[1].length, state.hands[2].length, state.hands[3].length],
    unseen,
    voids,
    results: state.results,
    winner: state.winner,
    // After a pickup the kitty is the three undealt cards, then the discard (applyAction).
    discard: seat === state.dealer && pickedUp && state.kitty.length === 4 ? state.kitty[3]! : null,
  };
}

export function legalCardsFromView(view: EuchreView): Card[] {
  if (view.phase !== 'play' || view.turn !== view.seat || view.trump === null) return [];
  const led = view.trick[0];
  if (!led) return [...view.hand];
  const ledSuit = effectiveSuit(led.card, view.trump);
  const following = view.hand.filter((c) => effectiveSuit(c, view.trump) === ledSuit);
  return following.length > 0 ? following : [...view.hand];
}
