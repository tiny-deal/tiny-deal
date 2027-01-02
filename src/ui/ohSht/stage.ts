// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t's constructed scenes, for its Max Clutter board (src/ui/stage.ts; docs/backlog.md, *Road to Release*).
 *
 * Every scene is played for real first, by the rules-only player, so the strip, line 2 and the log tell a true game.
 * Only `clutter` then lays on what play never shows all at once: every hand full, every won-trick strip at the most it
 * holds while a trick is in the middle, and a card from everyone in the pile. Seats are local: 0 is you.
 */
import { FULL_DECK, type Card } from '../../engine/cards';
import { entryToDeal } from '../../engine/houseRules';
import { ohShtSpec } from '../../engine/specs';
import { dealerAtStart } from '../../engine/spec';
import { applyAction, handSizes, newOhShtGame, OH_SHT_HOUSE, OH_SHT_NOW, perSeat, seatsAt, next, ohShtView, trickWinner, trumpOf, type Action, type OhShtRules, type OhShtState, type OhShtTrick, type Seat, type TrickPlay } from '../../engine/ohSht';
import reference from './reference.json';
import { chartOhSht } from '../../ai/ohSht/agent';

/** Your seat: local seat 0, as on the table (useOhSht.ts). */
const YOU: Seat = 0;

export interface OhShtScene {
  game: OhShtState;
  /** A trick lying finished in the middle, as it does for a moment before it is swept. */
  shownTrick: OhShtTrick | null;
  /** The seat the table waits on to deal. */
  toDeal: Seat | null;
  /** The hand has just ended: the table waits on `toDeal` only once its cards have gathered, as at a real table. */
  gather?: boolean;
  yourTurn: boolean;
  /** Names written over the seats' own: a room's longest. */
  names?: Partial<Record<Seat, string>>;
  /** Seats held by people rather than AIs (a room); solo, every other seat is an AI. */
  people?: readonly Seat[];
}

/** The scenes there are, by name, for the board's script and the tests. */
export const OH_SHT_SCENES = ['clutter', 'clutter-room', 'bid', 'hand-end', 'next-deal'] as const;

/** The rules-only player, in every seat: cheap, and a real game's worth of made and missed bids. */
function auto(s: OhShtState): Action {
  if (s.phase === 'handOver') return { type: 'next' };
  return chartOhSht.act(ohShtView(s, s.turn), () => 0.5);
}

/** A game at a table of `seats` whose hand `hand` is dealt by `dealer`, played until `done`. */
function playUntil(seed: number, seats: number, hand: number, dealer: Seat, done: (s: OhShtState) => boolean): OhShtState {
  let s = newOhShtGame(seed, dealerAtStart(dealer, hand, seats) as Seat, { ...OH_SHT_NOW, seats });
  for (let guard = 0; !done(s); guard++) {
    if (s.phase === 'over' || guard > 5000) throw new Error('scene: the game never got there');
    s = applyAction(s, auto(s));
  }
  return s;
}

const bidAll = (s: OhShtState, bids: readonly number[]): OhShtState => bids.reduce((g, bid) => applyAction(g, { type: 'bid', bid }), s);

/** The names with the longest names (roomNames.ts), so every run of a board reads the same. */
const AI_NAMES: Partial<Record<Seat, string>> = { 1: 'Leslie', 2: 'Theresa', 3: 'Bonnie', 4: 'Brenda', 5: 'Julie' };

/** The longest name a room allows (MAX_NAME_LENGTH, 24), as people write them. */
const LONG_NAMES: Partial<Record<Seat, string>> = { 1: 'Christopher Featherstone', 2: 'Maximiliana Wolfenbarger', 3: 'Bartholomew Underwoodley', 4: 'Anastasia Montgomery-Lee', 5: 'Theodora Abernathy-Smith' };

/**
 * The last hand (thirteen cards, ten or eight, for four, five or six), everyone bid all of it, and then everything at once: every hand
 * still full, all but one of its tricks in every
 * strip (the most one holds with a trick still in the middle), and the trick lying finished in the pile, laid from
 * seat 1 so that yours lies on top, nearest your hand. The Dealer is seat 3, a column, and the pack lies aside.
 */
function clutter(seats: number): OhShtScene {
  const last = handSizes({ ...OH_SHT_NOW, seats }).length - 1;
  const dealt = playUntil(20261020, seats, last, 3, (s) => s.handIndex === last);
  // From the Dealer's left round to the Dealer: everyone bids every trick. The Dealer is stuck only when the others leave room.
  const game = bidAll(dealt, dealt.hands.map(() => dealt.size));
  const trump = trumpOf(game);
  const held = new Set<Card>(game.hands.flat());
  const undealt = FULL_DECK.filter((c) => !held.has(c) && c !== game.trumpCard);
  // The others' cards come from their own hands (face down there, so nothing shows twice); yours is the pack's
  // unturned card, since your hand is face up. Four hands of thirteen leave none: yours then comes out of your hand.
  const order: Seat[] = [...seatsAt(seats).slice(1), YOU];
  const plays: TrickPlay[] = order.map((seat) => ({ seat, card: seat === YOU && undealt[0] ? undealt[0] : game.hands[seat][game.hands[seat].length - 1]! }));
  const middle = new Set(plays.map((p) => p.card));
  const shownTrick: OhShtTrick = { leader: 1, plays, winner: trickWinner(plays, trump) };
  // All but one of the hand's tricks in every strip: face down, so any cards will do, so long as none is in the middle.
  const spare = FULL_DECK.filter((c) => !middle.has(c));
  const tricks: OhShtTrick[] = [];
  for (let t = 0; t < dealt.size - 1; t++)
    for (const seat of seatsAt(seats)) {
      const cards = spare.slice(t * seats, t * seats + seats);
      tricks.push({ leader: seat, winner: seat, plays: cards.map((card, i) => ({ seat: i as Seat, card })) });
    }
  return {
    game: { ...game, hands: perSeat(game.hands.map((h, s) => (s === YOU ? h.filter((c) => !middle.has(c)) : h))), phase: 'play', trick: [], tricks, tricksWon: perSeat(game.hands.map(() => dealt.size - 1)), leader: shownTrick.winner, turn: shownTrick.winner },
    shownTrick,
    toDeal: null,
    yourTurn: false,
    names: AI_NAMES,
  };
}

/** What the others have bid in `bid`, by the table's seats: one short of the hand, so 1 is struck from your row. */
const BIDS: Readonly<Record<number, readonly number[]>> = { 4: [4, 3, 5], 5: [3, 2, 3, 1], 6: [1, 2, 1, 2, 1] };

/** The last hand, and you deal: the others have bid; the pack and trump aside. */
function bid(seats: number): OhShtScene {
  const last = handSizes({ ...OH_SHT_NOW, seats }).length - 1;
  const dealt = playUntil(20261021, seats, last, YOU, (s) => s.handIndex === last);
  const game = bidAll(dealt, BIDS[seats]!);
  return { game, shownTrick: null, toDeal: null, yourTurn: true, names: AI_NAMES };
}

/**
 * The last hand but one played out for real: every result on its chip, every strip's tricks, and the strip's totals with what the
 * hand gave each under them, before the table gathers them.
 */
function handEnd(seats: number, toDeal: Seat | null): OhShtScene {
  // The seat to your right dealt it, so the next deal, the last, is yours.
  const hand = handSizes({ ...OH_SHT_NOW, seats }).length - 2;
  const game = playUntil(20261060, seats, hand, (seats - 1) as Seat, (s) => s.handIndex === hand && s.phase === 'handOver');
  return { game, shownTrick: null, toDeal, gather: toDeal !== null, yourTurn: false, names: AI_NAMES };
}

/** The reference match (scripts/reference-match.mts; docs/plans/21-reference-matches.md). */
export const OH_SHT_REFERENCE = reference as { seed: number; dealer: Seat; steps: number; kinds: { kind: string; step: number }[]; crowded: number; actions: Action[] };

const rulesOf = (scoring: OhShtRules['scoring']) => entryToDeal(OH_SHT_HOUSE, { scoring }) as unknown as Action;
const RULES = { standard: rulesOf('standard'), glassman: rulesOf('glassman') } as const;

/**
 * The reference match after `step` actions, as the table shows it then: a trick just completed lies in the middle; at a
 * hand's end the cards gather and the next Dealer is waited on; you are waited on whenever it is your move.
 * Its first action is the table's rules, as a real log opens, so step 0 is drawn by them too: by another `scoring` the match is the same, card for
 * card, and only its scores differ.
 */
export function ohShtReplay(step: number, long: boolean, scoring: OhShtRules['scoring'] = 'standard'): OhShtScene {
  const { seed, dealer, actions } = OH_SHT_REFERENCE;
  const n = Math.max(1, Math.min(step, actions.length));
  let before = ohShtSpec.newGame(seed, dealer);
  let game = before;
  for (let i = 0; i < n; i++) {
    before = game;
    game = ohShtSpec.apply(game, i === 0 ? RULES[scoring] : actions[i]!);
  }
  const named = long ? { names: LONG_NAMES, people: [1, 2, 3, 4] as Seat[] } : { names: AI_NAMES };
  if (game.phase === 'handOver') return { game, shownTrick: null, toDeal: next(game.dealer, game.rules.seats), gather: true, yourTurn: false, ...named };
  const justDone = game.phase === 'play' && game.trick.length === 0 && game.tricks.length > before.tricks.length;
  const shownTrick = justDone ? game.tricks[game.tricks.length - 1]! : null;
  const yourTurn = !shownTrick && (game.phase === 'bid' || game.phase === 'play') && game.turn === YOU;
  return { game, shownTrick, toDeal: null, yourTurn, ...named };
}

/** The scene by `name`, at a table of `seats` (`&seats=6`, stage.ts). */
export function ohShtScene(name: string, seats = 5): OhShtScene | null {
  switch (name) {
    case 'clutter':
      return clutter(seats);
    case 'clutter-room':
      return { ...clutter(seats), names: LONG_NAMES, people: seatsAt(seats).slice(1) };
    case 'bid':
      return bid(seats);
    case 'hand-end':
      return handEnd(seats, null);
    case 'next-deal':
      return handEnd(seats, YOU);
    default:
      return null;
  }
}
