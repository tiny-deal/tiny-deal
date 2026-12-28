// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Knockout Whist's rules engine (docs/rules-knockout-whist.md). Same design as the other engines here: pure functions
 * over immutable state, deterministic from a seed plus a list of actions, and views that expose only what a seat is
 * entitled to know.
 *
 * Seven cards each, then six, down to one. Take no trick and you are out: a seat that is out holds no cards and is dealt
 * none, but keeps its place in every per-seat list. Whoever took the most tricks names the next hand's trump.
 *
 * Everything goes clockwise, to the left, and passes the seats that are out: the deal, the lead and the play (`dealsNext`
 * has how the deal passed in the rules' earlier versions).
 *
 * Four, five or six play (`state.rules.seats`, a Table Rule; four unless the table says so). Nothing here counts seats any
 * other way: every per-seat list is as long as the table.
 *
 * The Dog's Life (a Table Rule, `state.rules`) spares the first to take nothing. On its one card a seat may *knock*
 * instead of playing, in any trick but the hand's last, and keep the card for a later one.
 */
import { FULL_DECK, rankOf, sortCards, suitOf, SUITS, type Card, type Suit } from './cards';
import { mulberry32, shuffle } from './rng';
import { seatFrom, turn } from './rotate';
import { withHouseRules, type HouseRules, type RuleSettings } from './houseRules';
import type { TableSpec } from './spec';

export type Seat = 0 | 1 | 2 | 3 | 4 | 5;
/** One of something for each seat at the table: as long as the table, whatever its size. */
type PerSeat<T> = readonly T[] & Readonly<Record<Seat, T>>;
/** How many a table seats unless it says otherwise, and what a log that doesn't say means. For good (houseRules.ts). */
export const SEAT_COUNT = 4;
/** Every seat at a table of `count`, in order. */
export const seatsAt = (count: number): readonly Seat[] => Array.from({ length: count }, (_, s) => s as Seat);

export const PACK: readonly Card[] = FULL_DECK;
/** The first hand's cards; each hand after is one shorter, down to one. */
export const FIRST_HAND = 7;
export const HANDS = FIRST_HAND;
export const sizeOf = (handIndex: number): number => FIRST_HAND - handIndex;

/**
 * What becomes of the first to take no trick (docs/rules-knockout-whist.md): `off`, out like anyone after; `card`, the
 * next hand on a single card, everyone who took nothing in that hand alike; `safe`, nobody goes out on the first hand.
 */
export interface KnockoutWhistRules {
  /** Left out for 1, the rules it was first released with. */
  version?: number;
  seats: number;
  /** The room seats this many, and the game's log hasn't said so yet: nothing is dealt (spec.ts, `at`). */
  unsaid?: true;
  dog: 'off' | 'card' | 'safe';
}
export const KNOCKOUT_WHIST_RULES: KnockoutWhistRules = { seats: SEAT_COUNT, dog: 'off' };
/** `seats` is the one key a rooms server reads too: it seats the table by it (rooms/protocol.ts, SEATS_RULE). */
export const KNOCKOUT_WHIST_HOUSE: HouseRules = {
  versions: [1, 2, 3],
  rules: [
    { key: 'seats', label: 'Seats', choices: [4, 5, 6].map((n) => ({ value: n, label: String(n) })), default: SEAT_COUNT },
    {
      key: 'dog',
      label: 'Dog’s Life',
      choices: [
        { value: 'off', label: 'Off' },
        { value: 'card', label: 'One card' },
        { value: 'safe', label: 'Safe first hand' },
      ],
      default: 'off',
    },
  ],
};

/** `trump`: the hand is dealt, and whoever took the most tricks in the last one is naming trump. */
export type KnockoutWhistPhase = 'trump' | 'play' | 'handOver' | 'over';

export type Action =
  /** Name trump, having seen your hand: every hand but the first. */
  | { type: 'trump'; suit: Suit }
  | { type: 'play'; card: Card }
  /** On a dog's life: keep your card for a later trick. */
  | { type: 'knock' }
  /** The Dealer deals the next hand. Every game has it, by this name. */
  | { type: 'next' };

export interface TrickPlay {
  seat: Seat;
  card: Card;
}

export interface KnockoutWhistTrick {
  /** Who played first: not always who was asked to, since a dog's life may knock. */
  leader: Seat;
  plays: readonly TrickPlay[];
  winner: Seat;
}

/** How a hand came out for a seat: its tricks, or null for one that was already out. */
export interface HandResult {
  handIndex: number;
  dealer: Seat;
  size: number;
  trump: Suit;
  tricks: PerSeat<number | null>;
  /** Who played it on a dog's life. */
  dogs: readonly Seat[];
  /** Who took nothing and stays in all the same. */
  spared: readonly Seat[];
}

/** Who names trump: the seat, and everyone tied for the most tricks when it took a cut to settle it (else empty). */
export interface Chooser {
  seat: Seat;
  tied: readonly Seat[];
}

/** A field added here fails the game's test until `rotateKnockoutWhist` says whether it carries a seat. */
export interface KnockoutWhistState {
  readonly rules: KnockoutWhistRules;
  readonly seed: number;
  readonly handIndex: number;
  /** The seat that dealt the first hand. The deal skips whoever is out, so it can't be counted back to. */
  readonly firstDealer: Seat;
  readonly dealer: Seat;
  readonly phase: KnockoutWhistPhase;
  /** Who is in this hand. Someone it knocks out is still in it at its end, and not in the next. */
  readonly playing: PerSeat<boolean>;
  /** Who is on a dog's life: dealt one card to everyone else's several. */
  readonly dogs: PerSeat<boolean>;
  /** Whoever takes nothing this hand is spared. */
  readonly spares: boolean;
  readonly hands: PerSeat<readonly Card[]>;
  /** The card turned for trump: the first hand only. */
  readonly turned: Card | null;
  /** Who names trump: every hand but the first. */
  readonly chooser: Chooser | null;
  /** Null until it is named. */
  readonly trump: Suit | null;
  /** Who is asked first in this trick. */
  readonly leader: Seat;
  readonly turn: Seat;
  /** Who has knocked in this trick. */
  readonly knocked: readonly Seat[];
  readonly trick: readonly TrickPlay[];
  readonly tricks: readonly KnockoutWhistTrick[];
  readonly tricksWon: PerSeat<number>;
  /** How many hands each seat has come through: the game has no points, and this puts it in order. */
  readonly score: PerSeat<number>;
  readonly results: readonly HandResult[];
  readonly actions: readonly Action[];
  /** The last one in, once the game is over; empty until then. */
  readonly winners: readonly Seat[];
}

/** Something for each seat at the table `like` is as long as. */
const perSeat = <T>(like: { readonly length: number }, f: (seat: Seat) => T) => seatsAt(like.length).map(f) as readonly T[] as PerSeat<T>;

/** The next seat round to the left that is still in. */
export function nextIn(seat: Seat, playing: PerSeat<boolean>): Seat {
  let s = seat;
  do s = ((s + 1) % playing.length) as Seat;
  while (!playing[s]);
  return s;
}
export const countIn = (playing: PerSeat<boolean>): number => playing.filter(Boolean).length;

/** Who this hand spares if it ends as it stands: nobody on a dog's life already. */
export const spared = (state: Pick<KnockoutWhistState, 'playing' | 'tricksWon' | 'dogs' | 'spares'>, seat: Seat): boolean => state.spares && state.playing[seat] && state.tricksWon[seat] === 0 && !state.dogs[seat];

/** Who is still in once this hand is scored: everyone who has taken a trick, and whoever is spared. */
export const through = (state: Pick<KnockoutWhistState, 'playing' | 'tricksWon' | 'dogs' | 'spares'>): PerSeat<boolean> => perSeat(state.playing, (s) => state.playing[s] && (state.tricksWon[s] > 0 || spared(state, s)));

/** The seat to act after `turn` in a trick that began with `leader`, past whoever has no card; null when the trick has been round. */
export function nextToAct(hands: PerSeat<readonly Card[]>, turn: Seat, leader: Seat): Seat | null {
  const n = hands.length;
  for (let s = (turn + 1) % n; s !== leader; s = (s + 1) % n) if (hands[s]!.length > 0) return s as Seat;
  return null;
}

/** Whether a dog's life may be kept: not in the hand's last trick, where the card is everyone's last. */
const mayKeep = (s: { dogs: PerSeat<boolean>; tricks: { readonly length: number }; handIndex: number }, seat: Seat) => s.dogs[seat] && s.tricks.length < sizeOf(s.handIndex) - 1;
export const mayKnock = (state: KnockoutWhistState, seat: Seat): boolean => state.phase === 'play' && state.turn === seat && mayKeep(state, seat);

/** How high a card stands in a trick: trump over the led suit over a throw-off. */
export function power(card: Card, led: Suit, trump: Suit | null): number {
  const s = suitOf(card);
  if (s === trump) return 100 + rankOf(card);
  return s === led ? rankOf(card) : -1;
}

/** The play that is winning so far. */
export function winningPlay(plays: readonly TrickPlay[], trump: Suit | null): TrickPlay {
  const led = suitOf(plays[0]!.card);
  return plays.reduce((best, p) => (power(p.card, led, trump) > power(best.card, led, trump) ? p : best));
}

/** Each hand's own random stream, and the cut's, which must not follow from the cards. */
const handRng = (seed: number, handIndex: number) => mulberry32((seed ^ (handIndex * 0x9e3779b1)) >>> 0);
const cutRng = (seed: number, handIndex: number) => mulberry32((seed ^ (handIndex * 0x85ebca6b) ^ 0x2545f491) >>> 0);

/** Whoever took the most tricks; a tie is cut for. */
function chooserOf(seed: number, handIndex: number, tricksWon: PerSeat<number>): Chooser {
  const most = Math.max(...tricksWon);
  const tied = seatsAt(tricksWon.length).filter((s) => tricksWon[s] === most);
  if (tied.length === 1) return { seat: tied[0]!, tied: [] };
  return { seat: tied[Math.floor(cutRng(seed, handIndex)() * tied.length)]!, tied };
}

/** How many cards each seat is dealt. */
export const sizes = ({ handIndex, playing, dogs }: Pick<KnockoutWhistState, 'handIndex' | 'playing' | 'dogs'>): PerSeat<number> => perSeat(playing, (s) => (!playing[s] ? 0 : dogs[s] ? 1 : sizeOf(handIndex)));

/** One card at a time from the Dealer's left, who leads the first trick; on the first hand the next card is turned for trump. */
function deal(from: Pick<KnockoutWhistState, 'rules' | 'dogs' | 'seed' | 'handIndex' | 'firstDealer' | 'dealer' | 'playing' | 'chooser' | 'score' | 'results' | 'actions'>): KnockoutWhistState {
  const { rules, seed, handIndex, dealer, playing, chooser, results } = from;
  const pack = shuffle(PACK, handRng(seed, handIndex));
  const hands: Card[][] = playing.map(() => []);
  const each = sizes(from);
  const dealt = each.reduce((n, x) => n + x, 0);
  let to = dealer;
  for (let i = 0; i < dealt; i++) {
    do to = nextIn(to, playing);
    while (hands[to]!.length === each[to]);
    hands[to]!.push(pack[i]!);
  }
  const turned = chooser ? null : pack[dealt]!;
  const leader = nextIn(dealer, playing);
  return {
    ...from,
    // One card is all the last hand has, so the hand before it is the last that can spare anyone, and `card` spares only once.
    spares: rules.dog === 'safe' ? handIndex === 0 : rules.dog === 'card' && handIndex < HANDS - 1 && !results.some((r) => r.spared.length > 0),
    phase: chooser ? 'trump' : 'play',
    hands: perSeat(playing, (s) => sortCards(hands[s]!)),
    turned,
    trump: turned && suitOf(turned),
    leader,
    turn: chooser ? chooser.seat : leader,
    knocked: [],
    trick: [],
    tricks: [],
    tricksWon: perSeat(playing, () => 0),
    winners: [],
  };
}

/** A new game. You deal last on the first hand of every game here (spec.ts, firstDealer). */
export function newKnockoutWhistGame(seed: number, dealer?: Seat, rules: KnockoutWhistRules = KNOCKOUT_WHIST_RULES): KnockoutWhistState {
  const all = seatsAt(rules.seats);
  const first = dealer ?? ((rules.seats - 1) as Seat);
  return deal({ rules, dogs: perSeat(all, () => false), seed, handIndex: 0, firstDealer: first, dealer: first, playing: perSeat(all, () => true), chooser: null, score: perSeat(all, () => 0), results: [], actions: [] });
}

/** Follow suit if you can; if you cannot, any card. */
export function legalFrom(hand: readonly Card[], led: Suit | null): Card[] {
  const following = led === null ? [] : hand.filter((c) => suitOf(c) === led);
  return following.length > 0 ? following : [...hand];
}

/** Cards `seat` may play right now. Empty unless it is their turn. */
export function legalCards(state: KnockoutWhistState, seat: Seat): Card[] {
  if (state.phase !== 'play' || state.turn !== seat) return [];
  return legalFrom(state.hands[seat], state.trick[0] ? suitOf(state.trick[0].card) : null);
}

/** The hand is played out: whoever took nothing is out, unless spared, and the game is over once one is left (always, after the one-card hand). */
function scoreHand(state: KnockoutWhistState): KnockoutWhistState {
  const still = through(state);
  const over = countIn(still) === 1;
  const { handIndex, dealer, dogs, tricksWon, playing } = state;
  const all = seatsAt(playing.length);
  return {
    ...state,
    phase: over ? 'over' : 'handOver',
    score: perSeat(all, (s) => state.score[s] + (still[s] ? 1 : 0)),
    results: [...state.results, { handIndex, dealer, size: sizeOf(handIndex), trump: state.trump!, tricks: perSeat(all, (s) => (playing[s] ? tricksWon[s] : null)), dogs: all.filter((s) => dogs[s]), spared: all.filter((s) => spared(state, s)) }],
    winners: over ? all.filter((s) => still[s]) : [],
  };
}

/** A seat's place in the order of knockout, 1 the best: behind everyone who came through more hands, so those one hand put out share it. */
export const placeOf = ({ score }: Pick<KnockoutWhistState, 'score'>, seat: Seat): number => 1 + score.filter((n) => n > score[seat]).length;

/**
 * The next Dealer: the next to the left of those still in, a dog's life among them. By version 2 it was the next seat, in
 * or out; by version 1, the next of those in the hand just played, though it knocked them out.
 */
function dealsNext(state: KnockoutWhistState): Seat {
  const version = state.rules.version ?? 1;
  if (version === 2) return ((state.dealer + 1) % state.playing.length) as Seat;
  return nextIn(state.dealer, version === 1 ? state.playing : through(state));
}

/** After `seat` has played or knocked: the next to act, or the trick taken, and the hand scored if it was the last. */
function goOn(state: KnockoutWhistState, seat: Seat): KnockoutWhistState {
  const { hands, trick, playing } = state;
  const turn = nextToAct(hands, seat, state.leader);
  if (turn !== null) return { ...state, turn };
  const winner = winningPlay(trick, state.trump).seat;
  const tricks = [...state.tricks, { leader: trick[0]!.seat, plays: trick, winner }];
  // A dog's life that wins has no card to lead: the next to its left does.
  const holding = perSeat(playing, (s) => playing[s] && hands[s].length > 0);
  const last = tricks.length === sizeOf(state.handIndex);
  const leader = last || holding[winner] ? winner : nextIn(winner, holding);
  const done: KnockoutWhistState = { ...state, knocked: [], trick: [], tricks, tricksWon: perSeat(playing, (s) => state.tricksWon[s] + (s === winner ? 1 : 0)), leader, turn: leader };
  return last ? scoreHand(done) : done;
}

/** One action. Throws if it is not legal. */
export function applyAction(state: KnockoutWhistState, action: Action): KnockoutWhistState {
  const actions = [...state.actions, action];
  switch (action.type) {
    case 'trump': {
      if (state.phase !== 'trump') throw new Error('nobody is naming trump');
      if (!SUITS.includes(action.suit)) throw new Error('no such suit');
      return { ...state, actions, phase: 'play', trump: action.suit, turn: state.leader };
    }
    case 'play': {
      const seat = state.turn;
      if (!legalCards(state, seat).includes(action.card)) throw new Error('illegal card');
      const hands = perSeat(state.hands, (s) => (s === seat ? state.hands[s].filter((c) => c !== action.card) : state.hands[s]));
      const trick = [...state.trick, { seat, card: action.card }];
      return goOn({ ...state, actions, hands, trick }, seat);
    }
    case 'knock': {
      const seat = state.turn;
      if (!mayKnock(state, seat)) throw new Error('not on a dog’s life, or its card must be played');
      return goOn({ ...state, actions, knocked: [...state.knocked, seat] }, seat);
    }
    case 'next': {
      if (state.phase !== 'handOver') throw new Error('hand is not over');
      const { rules, seed, firstDealer, score, results } = state;
      const playing = through(state);
      const handIndex = state.handIndex + 1;
      // In the one-card hand a dog's life is as good as anyone's.
      const dogs = perSeat(playing, (s) => rules.dog === 'card' && sizeOf(handIndex) > 1 && spared(state, s));
      return deal({ rules, dogs, seed, handIndex, firstDealer, dealer: dealsNext(state), playing, chooser: chooserOf(seed, handIndex, state.tricksWon), score, results, actions });
    }
  }
}

// ---------------------------------------------------------------------------
// The view: what one seat is entitled to know
// ---------------------------------------------------------------------------

export interface KnockoutWhistView {
  rules: KnockoutWhistRules;
  seat: Seat;
  phase: KnockoutWhistPhase;
  handIndex: number;
  firstDealer: Seat;
  playing: PerSeat<boolean>;
  dogs: PerSeat<boolean>;
  spares: boolean;
  hand: readonly Card[];
  dealer: Seat;
  turned: Card | null;
  chooser: Chooser | null;
  trump: Suit | null;
  leader: Seat;
  turn: Seat;
  /** Nobody is asked after the seat to act: it closes the trick. */
  last: boolean;
  knocked: readonly Seat[];
  trick: readonly TrickPlay[];
  tricks: readonly KnockoutWhistTrick[];
  tricksWon: PerSeat<number>;
  handSizes: PerSeat<number>;
  /** Cards this seat has not seen: every one another seat still holds, and those never dealt. */
  unseen: readonly Card[];
  score: PerSeat<number>;
}

export function knockoutWhistView(state: KnockoutWhistState, seat: Seat): KnockoutWhistView {
  const seen = new Set<Card>([...state.hands[seat], ...[...state.tricks.flatMap((t) => t.plays), ...state.trick].map((p) => p.card), ...(state.turned ? [state.turned] : [])]);
  const { rules, phase, handIndex, firstDealer, playing, dogs, spares, dealer, turned, chooser, trump, leader, knocked, trick, tricks, tricksWon, score } = state;
  return {
    seat,
    rules,
    phase,
    handIndex,
    firstDealer,
    playing,
    dogs,
    spares,
    hand: state.hands[seat],
    dealer,
    turned,
    chooser,
    trump,
    leader,
    turn: state.turn,
    last: nextToAct(state.hands, state.turn, leader) === null,
    knocked,
    trick,
    tricks,
    tricksWon,
    handSizes: perSeat(playing, (s) => state.hands[s].length),
    unseen: PACK.filter((c) => !seen.has(c)),
    score,
  };
}

/** As much of a view as the next action depends on: an imagined hand is played out from this, thousands of times. */
export type Sight = Pick<KnockoutWhistView, 'phase' | 'seat' | 'turn' | 'hand' | 'trick' | 'trump' | 'last' | 'dogs' | 'handIndex'> & { tricks: { readonly length: number } };

/** Every action open to the viewing seat, from its view alone: what the AI chooses among. */
export function legalActions(view: Sight): Action[] {
  if (view.turn !== view.seat) return [];
  if (view.phase === 'trump') return SUITS.map((suit) => ({ type: 'trump', suit }));
  if (view.phase !== 'play') return [];
  const cards = legalFrom(view.hand, view.trick[0] ? suitOf(view.trick[0].card) : null).map((card): Action => ({ type: 'play', card }));
  return mayKeep(view, view.seat) ? [...cards, { type: 'knock' }] : cards;
}

/** The suits each seat is known to be out of: it did not follow when one was led. */
export function voids(view: KnockoutWhistView): PerSeat<ReadonlySet<Suit>> {
  const out = perSeat(view.playing, () => new Set<Suit>());
  for (const plays of [...view.tricks.map((t) => t.plays), view.trick])
    for (const p of plays) if (suitOf(p.card) !== suitOf(plays[0]!.card)) out[p.seat].add(suitOf(plays[0]!.card));
  return out;
}

// ---------------------------------------------------------------------------
// The game behind the platform's shape (spec.ts), and seen from another chair (rotate.ts)
// ---------------------------------------------------------------------------

/** The game at a table of `seats`. Untouched and at other than four, a game's own log hasn't said so yet (`unsaid`). */
const specOf = (seats: number): TableSpec<KnockoutWhistState, Action> => {
  const opening: KnockoutWhistRules = seats === SEAT_COUNT ? KNOCKOUT_WHIST_RULES : { ...KNOCKOUT_WHIST_RULES, seats, unsaid: true };
  return withHouseRules(
    {
      seats,
      newGame: (seed, dealer) => newKnockoutWhistGame(seed, dealer as Seat, opening),
      apply: applyAction,
      replay: ({ seed, dealer, actions }) => actions.reduce(applyAction, newKnockoutWhistGame(seed, dealer as Seat, opening)),
      record: (s) => ({ seed: s.seed, dealer: s.firstDealer, actions: s.actions }),
      dealer: (s) => s.dealer,
      nextDealer: (s) => (s.phase === 'handOver' ? dealsNext(s) : null),
      winners: (s) => [...s.winners],
      scores: (s) => [...s.score],
      standings: (s) => s.score.map((through, seat) => ({ place: placeOf(s, seat as Seat), says: s.winners.includes(seat as Seat) ? 'Last one in' : `Out in hand ${through + 1}` })),
    },
    KNOCKOUT_WHIST_HOUSE,
    (seed, dealer, settings) => newKnockoutWhistGame(seed, dealer as Seat, { ...KNOCKOUT_WHIST_RULES, ...settings }),
    (s) => (s.rules.unsaid ? {} : ({ ...s.rules } as RuleSettings)),
  );
};
const AT = new Map(KNOCKOUT_WHIST_HOUSE.rules.find((r) => r.key === 'seats')!.choices.map((c) => [c.value, specOf(c.value as number)] as const));
export const knockoutWhistSpec: TableSpec<KnockoutWhistState, Action> = { ...AT.get(SEAT_COUNT)!, at: (seats) => AT.get(seats) ?? knockoutWhistSpec };

/** Seat `by` turned to 0: a room's player sits there. Every field is named, whether it carries a seat or not. */
export function rotateKnockoutWhist(s: KnockoutWhistState, by: number): KnockoutWhistState {
  const n = s.rules.seats;
  by = ((by % n) + n) % n;
  if (by === 0) return s;
  const at = (x: Seat) => seatFrom(x, by, n);
  const seats = (xs: readonly Seat[]) => xs.map(at).sort((a, b) => a - b);
  const plays = (ps: readonly TrickPlay[]) => ps.map((p) => ({ ...p, seat: at(p.seat) }));
  return {
    rules: s.rules,
    seed: s.seed,
    handIndex: s.handIndex,
    firstDealer: at(s.firstDealer),
    dealer: at(s.dealer),
    phase: s.phase,
    playing: turn(s.playing, by),
    dogs: turn(s.dogs, by),
    spares: s.spares,
    hands: turn(s.hands, by),
    turned: s.turned,
    chooser: s.chooser && { seat: at(s.chooser.seat), tied: seats(s.chooser.tied) },
    trump: s.trump,
    leader: at(s.leader),
    turn: at(s.turn),
    knocked: seats(s.knocked),
    trick: plays(s.trick),
    tricks: s.tricks.map((t) => ({ leader: at(t.leader), winner: at(t.winner), plays: plays(t.plays) })),
    tricksWon: turn(s.tricksWon, by),
    score: turn(s.score, by),
    results: s.results.map((r) => ({ ...r, dealer: at(r.dealer), tricks: turn(r.tricks, by), dogs: seats(r.dogs), spared: seats(r.spared) })),
    actions: s.actions,
    winners: seats(s.winners),
  };
}
