// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Seat rotation: the same game, relabelled so that a chosen seat is seat 0.
 *
 * Every table and controller here is written from seat 0's chair — your hand
 * at the bottom, `YOU = 0`. In a room you might be seat 2. Rather than teach
 * four tables a `me`, a room client holds its game *rotated*: seat 2 becomes
 * 0, seat 3 becomes 1, and so on round the table, with every seat-bearing
 * field moved to match. Actions carry no seat, so the log is the same for
 * everyone and only the view of it turns. See `docs/multiplayer.md`.
 *
 * The engine itself never sees a rotated state: `rotatedSpec` in `spec.ts`
 * turns it back, applies, and turns it round again, because the deal is by
 * absolute seat and the next hand must be dealt from the real table.
 *
 * `rotateX(state, by)` moves seat `by` to 0. Rotating by `n - by` undoes it.
 * Every field of every state is named below on purpose, and the tests fail if
 * an engine grows a field this file has not decided about. A game made by
 * `npm run new-game` keeps its rotation in its own engine file, on the helpers here.
 */
import type { EuchreState, Seat as EuchreSeat, Team } from './euchre';
import type { GameState as WhistState, PlayerId } from './germanWhist';
import type { HeartsState, Seat as HeartsSeat } from './hearts';
import type { NinetyNineState, Seat as NinetyNineSeat } from './ninetyNine';
import type { OhShtState, Seat as OhShtSeat } from './ohSht';
import type { Seat as SchnapsenSeat, SchnapsenState } from './schnapsen';
import type { OceansState, Seat as OceansSeat } from './oceans';

/** Where absolute `seat` sits once seat `by` has been turned to 0. */
export function seatFrom<S extends number>(seat: S, by: number, seats: number): S {
  return ((((seat - by) % seats) + seats) % seats) as S;
}

/** A per-seat array, reindexed so position `l` holds what seat `l + by` held. */
export function turn<T, A extends readonly T[]>(arr: A, by: number): A {
  return arr.map((_, l) => arr[(l + by) % arr.length]) as unknown as A;
}

export function seatOrNull<S extends number>(seat: S | null, by: number, seats: number): S | null {
  return seat === null ? null : seatFrom(seat, by, seats);
}

export function rotateHearts(s: HeartsState, by: number): HeartsState {
  by = ((by % 4) + 4) % 4;
  if (by === 0) return s;
  const at = (x: HeartsSeat) => seatFrom(x, by, 4);
  const plays = (ps: HeartsState['trick']) => ps.map((p) => ({ ...p, seat: at(p.seat) }));
  return {
    seed: s.seed,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    // left, right, across and hold are relative, so they survive the turn.
    direction: s.direction,
    hands: turn(s.hands, by),
    passing: turn(s.passing, by),
    received: turn(s.received, by),
    leader: at(s.leader),
    turn: at(s.turn),
    trick: plays(s.trick),
    tricks: s.tricks.map((t) => ({ ...t, leader: at(t.leader), winner: at(t.winner), plays: plays(t.plays) })),
    taken: turn(s.taken, by),
    heartsBroken: s.heartsBroken,
    score: turn(s.score, by),
    results: s.results.map((r) => ({ ...r, dealer: at(r.dealer), shooter: seatOrNull(r.shooter, by, 4), seats: turn(r.seats, by) })),
    actions: s.actions,
    winner: seatOrNull(s.winner, by, 4),
    rules: s.rules,
    sent: turn(s.sent, by),
  };
}

export function rotateEuchre(s: EuchreState, by: number): EuchreState {
  by = ((by % 4) + 4) % 4;
  if (by === 0) return s;
  const at = (x: EuchreSeat) => seatFrom(x, by, 4);
  const plays = (ps: EuchreState['trick']) => ps.map((p) => ({ ...p, seat: at(p.seat) }));
  // Teams are seat parity, so an odd turn swaps which team is "0".
  const odd = by % 2 === 1;
  const teams = <T>(pair: readonly [T, T]): readonly [T, T] => (odd ? [pair[1], pair[0]] : pair);
  const team = (t: Team | null): Team | null => (t === null ? null : odd ? ((1 - t) as Team) : t);
  return {
    seed: s.seed,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    hands: turn(s.hands, by),
    kitty: s.kitty,
    upcard: s.upcard,
    upcardTurnedDown: s.upcardTurnedDown,
    trump: s.trump,
    maker: seatOrNull(s.maker, by, 4),
    alone: s.alone,
    sittingOut: seatOrNull(s.sittingOut, by, 4),
    dealerHoldsUpcard: s.dealerHoldsUpcard,
    bids: s.bids.map((b) => ({ ...b, seat: at(b.seat) })),
    leader: at(s.leader),
    turn: at(s.turn),
    trick: plays(s.trick),
    tricks: s.tricks.map((t) => ({ ...t, leader: at(t.leader), winner: at(t.winner), plays: plays(t.plays) })),
    handTricks: teams(s.handTricks),
    score: teams(s.score),
    results: s.results.map((r) => ({ ...r, dealer: at(r.dealer), maker: at(r.maker), tricks: teams(r.tricks), points: teams(r.points) })),
    winner: team(s.winner),
    actions: s.actions,
  };
}

export function rotateNinetyNine(s: NinetyNineState, by: number): NinetyNineState {
  by = ((by % 3) + 3) % 3;
  if (by === 0) return s;
  const at = (x: NinetyNineSeat) => seatFrom(x, by, 3);
  const plays = (ps: NinetyNineState['trick']) => ps.map((p) => ({ ...p, seat: at(p.seat) }));
  return {
    seed: s.seed,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    hands: turn(s.hands, by),
    bidCards: turn(s.bidCards, by),
    bids: turn(s.bids, by),
    trump: s.trump,
    declarer: seatOrNull(s.declarer, by, 3),
    declaration: s.declaration,
    offers: s.offers.map((o) => ({ ...o, seat: at(o.seat) })),
    leader: at(s.leader),
    turn: at(s.turn),
    trick: plays(s.trick),
    tricks: s.tricks.map((t) => ({ ...t, leader: at(t.leader), winner: at(t.winner), plays: plays(t.plays) })),
    tricksWon: turn(s.tricksWon, by),
    score: turn(s.score, by),
    results: s.results.map((r) => ({
      ...r,
      dealer: at(r.dealer),
      declarer: seatOrNull(r.declarer, by, 3),
      bidCards: turn(r.bidCards, by),
      seats: turn(r.seats, by),
    })),
    actions: s.actions,
    winner: seatOrNull(s.winner, by, 3),
    rules: s.rules,
  };
}

export function rotateSchnapsen(s: SchnapsenState, by: number): SchnapsenState {
  by = ((by % 2) + 2) % 2;
  if (by === 0) return s;
  const at = (x: SchnapsenSeat) => seatFrom(x, by, 2);
  return {
    seed: s.seed,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    hands: turn(s.hands, by),
    talon: s.talon,
    trumpCard: s.trumpCard,
    trumpDrawn: s.trumpDrawn,
    trumpSuit: s.trumpSuit,
    closed: s.closed,
    closedBy: seatOrNull(s.closedBy, by, 2),
    leader: at(s.leader),
    turn: at(s.turn),
    // A trick's cards are in play order from its leader, so they carry no seat.
    trick: s.trick,
    tricks: s.tricks.map((t) => ({ ...t, leader: at(t.leader), winner: at(t.winner) })),
    points: turn(s.points, by),
    marriages: turn(s.marriages, by),
    score: turn(s.score, by),
    results: s.results.map((r) => ({ ...r, dealer: at(r.dealer), winner: at(r.winner), points: turn(r.points, by), closedBy: seatOrNull(r.closedBy, by, 2), gamePoints: turn(r.gamePoints, by) })),
    winner: seatOrNull(s.winner, by, 2),
    actions: s.actions,
  };
}

export function rotateWhist(s: WhistState, by: number): WhistState {
  by = ((by % 2) + 2) % 2;
  if (by === 0) return s;
  const at = (x: PlayerId) => seatFrom(x, by, 2);
  return {
    seed: s.seed,
    firstLeader: at(s.firstLeader),
    trump: s.trump,
    phase: s.phase,
    hands: turn(s.hands, by),
    stock: s.stock,
    leader: at(s.leader),
    turn: at(s.turn),
    // A trick's cards are in play order from its leader, so they carry no seat.
    trick: s.trick,
    tricks: s.tricks.map((t) => ({ ...t, leader: at(t.leader), winner: at(t.winner) })),
    score: turn(s.score, by),
    winner: seatOrNull(s.winner, by, 2),
    moves: s.moves,
  };
}

export function rotateOhSht(s: OhShtState, by: number): OhShtState {
  const n = s.rules.seats;
  by = ((by % n) + n) % n;
  if (by === 0) return s;
  const at = (x: OhShtSeat) => seatFrom(x, by, n);
  const plays = (ps: OhShtState['trick']) => ps.map((p) => ({ ...p, seat: at(p.seat) }));
  return {
    seed: s.seed,
    rules: s.rules,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    size: s.size,
    hands: turn(s.hands, by),
    // The turned card is on the pack, nobody's.
    trumpCard: s.trumpCard,
    bids: turn(s.bids, by),
    leader: at(s.leader),
    turn: at(s.turn),
    trick: plays(s.trick),
    tricks: s.tricks.map((t) => ({ ...t, leader: at(t.leader), winner: at(t.winner), plays: plays(t.plays) })),
    tricksWon: turn(s.tricksWon, by),
    score: turn(s.score, by),
    results: s.results.map((r) => ({ ...r, dealer: at(r.dealer), seats: turn(r.seats, by) })),
    actions: s.actions,
    winners: s.winners.map(at),
  };
}

export function rotateOceans(s: OceansState, by: number): OceansState {
  by = ((by % 2) + 2) % 2;
  if (by === 0) return s;
  const at = (x: OceansSeat) => seatFrom(x, by, 2);
  return {
    seed: s.seed,
    handIndex: s.handIndex,
    dealer: at(s.dealer),
    phase: s.phase,
    decks: turn(s.decks, by),
    rows: turn(s.rows, by),
    turn: at(s.turn),
    ready: turn(s.ready, by),
    score: turn(s.score, by),
    results: s.results.map((r) => ({ ...r, dealer: at(r.dealer), winner: seatOrNull(r.winner, by, 2), rows: turn(r.rows, by) })),
    winner: seatOrNull(s.winner, by, 2),
    rules: s.rules,
    actions: s.actions,
  };
}
