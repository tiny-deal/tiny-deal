// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist rules engine.
 *
 * Pure functions over an immutable GameState. No DOM, no timers, no
 * randomness beyond the seed passed to newGame(). Every function returns a
 * new state and never mutates its input, so the AI can explore hypothetical
 * lines and the UI can keep history for free.
 *
 * See docs/rules-german-whist.md for the rules this file implements.
 */

import { FULL_DECK, rankOf, sortCards, suitOf, withCard, type Card, type Suit } from './cards';
import { mulberry32, shuffle } from './rng';

export type PlayerId = 0 | 1;
export type Phase = 'build' | 'score' | 'over';

export const HAND_SIZE = 13;
export const TRICKS_TO_WIN = 7;

export interface Trick {
  leader: PlayerId;
  /** cards[0] is the leader's card, cards[1] the follower's. */
  cards: readonly [Card, Card];
  winner: PlayerId;
  /** Build phase only: the face-up card the winner took. */
  faceUp?: Card;
  /** Build phase only: the face-down card the loser took. Hidden in views. */
  faceDown?: Card;
}

export interface GameState {
  readonly seed: number;
  readonly firstLeader: PlayerId;
  readonly trump: Suit;
  readonly phase: Phase;
  readonly hands: readonly [readonly Card[], readonly Card[]];
  /** Remaining stock; stock[0] is the face-up card while any stock remains. */
  readonly stock: readonly Card[];
  readonly leader: PlayerId;
  readonly turn: PlayerId;
  /** The current, incomplete trick: [] or [leader's card]. */
  readonly trick: readonly Card[];
  readonly tricks: readonly Trick[];
  /** Tricks won in the scoring phase. */
  readonly score: readonly [number, number];
  /** Set as soon as a player reaches 7 scoring tricks; the deal is still played out. */
  readonly winner: PlayerId | null;
  /** Every card played, in order. seed + firstLeader + moves fully define a game. */
  readonly moves: readonly Card[];
}

export function other(p: PlayerId): PlayerId {
  return p === 0 ? 1 : 0;
}

export function newGame(seed: number, firstLeader: PlayerId = 0): GameState {
  const deck = shuffle(FULL_DECK, mulberry32(seed));
  const hands: [Card[], Card[]] = [
    sortCards(deck.slice(0, HAND_SIZE)),
    sortCards(deck.slice(HAND_SIZE, HAND_SIZE * 2)),
  ];
  const stock = deck.slice(HAND_SIZE * 2);
  return {
    seed,
    firstLeader,
    trump: suitOf(stock[0]!),
    phase: 'build',
    hands,
    stock,
    leader: firstLeader,
    turn: firstLeader,
    trick: [],
    tricks: [],
    score: [0, 0],
    winner: null,
    moves: [],
  };
}

export function faceUpCard(state: GameState): Card | null {
  return state.phase === 'build' ? (state.stock[0] ?? null) : null;
}

/** Cards `player` may legally play right now. Empty unless it is their turn. */
export function legalPlays(state: GameState, player: PlayerId): Card[] {
  if (state.phase === 'over' || state.turn !== player) return [];
  const hand = state.hands[player];
  const led = state.trick[0];
  if (led === undefined) return [...hand];
  const ledSuit = suitOf(led);
  const following = hand.filter((c) => suitOf(c) === ledSuit);
  return following.length > 0 ? following : [...hand];
}

export function isLegal(state: GameState, player: PlayerId, card: Card): boolean {
  return legalPlays(state, player).includes(card);
}

/**
 * Who wins a two-card trick. Generic trick-taking logic: highest trump wins,
 * otherwise highest card of the suit led.
 */
export function trickWinner(leadCard: Card, followCard: Card, trump: Suit, leader: PlayerId): PlayerId {
  const ls = suitOf(leadCard);
  const fs = suitOf(followCard);
  if (fs === ls) return rankOf(followCard) > rankOf(leadCard) ? other(leader) : leader;
  if (fs === trump) return other(leader);
  return leader;
}

/** Would `card` beat `leadCard` if played second? */
export function beats(card: Card, leadCard: Card, trump: Suit): boolean {
  return trickWinner(leadCard, card, trump, 0) === 1;
}

export class IllegalMoveError extends Error {}

/**
 * Apply a card play for the player whose turn it is. Throws on illegal moves;
 * the UI should only offer legalPlays() so this is a programming error there.
 */
export function playCard(state: GameState, card: Card): GameState {
  const player = state.turn;
  if (!isLegal(state, player, card)) {
    throw new IllegalMoveError(`Player ${player} cannot play ${card} now`);
  }

  // Only the player's hand changes; the other is shared with the old state (hands are never changed in place).
  const hands: [Card[], Card[]] = [
    player === 0 ? state.hands[0].filter((c) => c !== card) : (state.hands[0] as Card[]),
    player === 1 ? state.hands[1].filter((c) => c !== card) : (state.hands[1] as Card[]),
  ];
  const moves = [...state.moves, card];

  // First card of the trick: just record it and pass the turn.
  if (state.trick.length === 0) {
    return { ...state, hands, trick: [card], turn: other(player), moves };
  }

  // Second card: resolve the trick.
  const leadCard = state.trick[0]!;
  const winner = trickWinner(leadCard, card, state.trump, state.leader);
  const loser = other(winner);
  let trick: Trick = { leader: state.leader, cards: [leadCard, card], winner };
  let stock = state.stock;
  let phase: Phase = state.phase;
  let score = state.score;
  let gameWinner = state.winner;

  if (state.phase === 'build') {
    const faceUp = stock[0]!;
    const faceDown = stock[1]!;
    hands[winner] = withCard(hands[winner], faceUp);
    hands[loser] = withCard(hands[loser], faceDown);
    trick = { ...trick, faceUp, faceDown };
    stock = stock.slice(2);
    if (stock.length === 0) phase = 'score';
  } else {
    score = winner === 0 ? [score[0] + 1, score[1]] : [score[0], score[1] + 1];
    // The deal is decided at 7 tricks but played out to the last card.
    if (score[winner] >= TRICKS_TO_WIN && gameWinner === null) gameWinner = winner;
    if (hands[0].length === 0 && hands[1].length === 0) phase = 'over';
  }

  return {
    ...state,
    hands,
    stock,
    phase,
    score,
    winner: gameWinner,
    leader: winner,
    turn: winner,
    trick: [],
    tricks: [...state.tricks, trick],
    moves,
  };
}

/** Rebuild a game from its compact record. Used for storage, URLs and replays. */
export function replay(seed: number, firstLeader: PlayerId, moves: readonly Card[]): GameState {
  return moves.reduce((s, c) => playCard(s, c), newGame(seed, firstLeader));
}

/**
 * A move, in the shape the other three engines use. This game has only one
 * kind of action — a card — and records its moves as bare cards internally,
 * because it was written before there were other games to be consistent with.
 * The wrapper exists so that nothing *outside* the engines has to know that:
 * `src/engine/spec.ts` presents all four games as a list of actions.
 */
export type Action = { type: 'play'; card: Card };

export function applyAction(state: GameState, action: Action): GameState {
  return playCard(state, action.card);
}

export function replayActions(seed: number, firstLeader: PlayerId, actions: readonly Action[]): GameState {
  return actions.reduce((s, a) => applyAction(s, a), newGame(seed, firstLeader));
}

/** This game's moves as actions, and back. */
export function toActions(moves: readonly Card[]): Action[] {
  return moves.map((card) => ({ type: 'play', card }));
}

export function toMoves(actions: readonly Action[]): Card[] {
  return actions.map((a) => a.card);
}

// ---------------------------------------------------------------------------
// Player views: what a given seat is entitled to know.
// ---------------------------------------------------------------------------

export interface TrickView {
  leader: PlayerId;
  cards: readonly [Card, Card];
  winner: PlayerId;
  faceUp?: Card;
  /** Only present if the viewing player is the one who drew it. */
  faceDown?: Card;
}

/**
 * Everything `player` legitimately knows. AI agents receive only this, never
 * the full GameState, so they cannot cheat by construction.
 */
export interface PlayerView {
  player: PlayerId;
  trump: Suit;
  phase: Phase;
  hand: readonly Card[];
  faceUp: Card | null;
  stockCount: number;
  leader: PlayerId;
  turn: PlayerId;
  trick: readonly Card[];
  tricks: readonly TrickView[];
  score: readonly [number, number];
  winner: PlayerId | null;
  opponentHandSize: number;
  /** Cards known to be in the opponent's hand (face-up draws they have not yet played). */
  opponentKnown: readonly Card[];
  /**
   * Cards whose location is unknown to this player: they are either in the
   * opponent's hand (drawn face down) or still face down in the stock. In the
   * scoring phase the stock is empty, so this is exactly the opponent's
   * unknown cards.
   */
  unseen: readonly Card[];
  /** All cards already played, in order. */
  played: readonly Card[];
  /**
   * The stock in order (its first card the face-up one, its second what the
   * loser of this building trick will draw). Never in a fair view: only an
   * oracle that sees the stock has it (src/league).
   */
  stockOrder?: readonly Card[];
}

export function viewFor(state: GameState, player: PlayerId): PlayerView {
  const opp = other(player);
  const played = state.moves;
  const playedSet = new Set(played);
  const oppHandSet = new Set(state.hands[opp]);

  // Face-up cards the opponent won and still holds.
  const opponentKnown = state.tricks
    .filter((t) => t.faceUp !== undefined && t.winner === opp)
    .map((t) => t.faceUp!)
    .filter((c) => oppHandSet.has(c));
  const knownSet = new Set(opponentKnown);

  const mine = new Set(state.hands[player]);
  const faceUp = faceUpCard(state);
  const unseen = FULL_DECK.filter(
    (c) => !mine.has(c) && !playedSet.has(c) && !knownSet.has(c) && c !== faceUp && !state.trick.includes(c),
  );

  const tricks: TrickView[] = state.tricks.map((t) => {
    const v: TrickView = { leader: t.leader, cards: t.cards, winner: t.winner };
    if (t.faceUp !== undefined) v.faceUp = t.faceUp;
    if (t.faceDown !== undefined && t.winner !== player) v.faceDown = t.faceDown;
    return v;
  });

  return {
    player,
    trump: state.trump,
    phase: state.phase,
    hand: state.hands[player],
    faceUp,
    stockCount: state.stock.length,
    leader: state.leader,
    turn: state.turn,
    trick: state.trick,
    tricks,
    score: state.score,
    winner: state.winner,
    opponentHandSize: state.hands[opp].length,
    opponentKnown,
    unseen,
    played,
  };
}

/** Legal plays computed from a view alone (same rule as legalPlays). */
export function legalPlaysFromView(view: PlayerView): Card[] {
  if (view.phase === 'over' || view.turn !== view.player) return [];
  const led = view.trick[0];
  if (led === undefined) return [...view.hand];
  const following = view.hand.filter((c) => suitOf(c) === suitOf(led));
  return following.length > 0 ? following : [...view.hand];
}
