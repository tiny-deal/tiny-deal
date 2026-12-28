// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Seat rotation, checked on every state of real games rather than on examples.
 *
 * Three things have to hold for a room client to be able to trust it:
 *
 * 1. **It is a relabelling and nothing else.** Seat `l` of the rotated game
 *    holds exactly what seat `l + by` held — its hand, its score, its legal
 *    cards — and turning back gives the original, field for field.
 * 2. **Every field has been decided about.** The key lists below are the
 *    whole of each state. An engine that grows a field fails here until
 *    `rotate.ts` says whether it carries a seat.
 * 3. **Play through a rotated spec is play on the real table**, across hand
 *    boundaries, where the next deal is by absolute seat.
 */
import { describe, expect, it } from 'vitest';
import { easyAgent as easyEuchre } from '../ai/euchre/agent';
import { easyHearts } from '../ai/hearts/agent';
import { easyNinetyNine } from '../ai/ninetyNine/agent';
import { canPass, euchreView, legalCards as euchreLegal, newEuchreGame, applyAction as applyEuchre, teamOf, type EuchreState } from '../engine/euchre';
import { applyAction as applyWhist, legalPlays, newGame as newWhist, other, toActions, type GameState as WhistState } from '../engine/germanWhist';
import { applyAction as applyHearts, heartsView, legalCards as heartsLegal, newHeartsGame, type HeartsState } from '../engine/hearts';
import { applyAction as applyNN, legalCards as nnLegal, newNinetyNineGame, ninetyNineView, type NinetyNineState } from '../engine/ninetyNine';
import { applyAction as applyOhSht, legalBids as ohShtBids, legalCards as ohShtLegal, newOhShtGame, type OhShtState } from './ohSht';
import { rotateEuchre, rotateHearts, rotateNinetyNine, rotateOceans, rotateOhSht, rotateSchnapsen, rotateWhist } from './rotate';
import { applyAction as applyOceans, legalActions as oceansLegal, newOceansGame, type OceansState } from './oceans';
import {
  applyAction as applySchnapsen,
  canClose as canCloseSchnapsen,
  canDeclareMarriage,
  canExchangeTrump,
  legalCards as schnapsenLegal,
  newSchnapsenGame,
  type SchnapsenState,
} from './schnapsen';
import { rotatedSpec, type GameSpec } from './spec';
import { checkRotation, history, type RotationRow } from '../testing/game';

/* eslint-disable @typescript-eslint/no-explicit-any */

const play = {
  hearts: (s: HeartsState, rng: () => number) =>
    s.phase === 'over' ? null : applyHearts(s, s.phase === 'handOver' ? { type: 'next' } : easyHearts.act(heartsView(s, s.turn), rng)),
  euchre: (s: EuchreState, rng: () => number) =>
    s.phase === 'over' ? null : applyEuchre(s, s.phase === 'handOver' ? { type: 'next' } : easyEuchre.act(euchreView(s, s.turn), rng)),
  ninetyNine: (s: NinetyNineState, rng: () => number) =>
    s.phase === 'over' ? null : applyNN(s, s.phase === 'handOver' ? { type: 'next' } : easyNinetyNine.act(ninetyNineView(s, s.turn), rng)),
  whist: (s: WhistState, rng: () => number) => {
    if (s.phase === 'over') return null;
    const legal = legalPlays(s, s.turn);
    return applyWhist(s, { type: 'play', card: legal[Math.floor(rng() * legal.length)]! });
  },
  schnapsen: (s: SchnapsenState, rng: () => number) => {
    if (s.phase === 'over') return null;
    if (s.phase === 'handOver') return applySchnapsen(s, { type: 'next' });
    const seat = s.turn;
    if (s.trick.length === 0) {
      if (canExchangeTrump(s, seat) && rng() < 0.3) return applySchnapsen(s, { type: 'exchangeTrump' });
      if (canCloseSchnapsen(s, seat) && rng() < 0.05) return applySchnapsen(s, { type: 'close' });
      const suits = (['S', 'H', 'D', 'C'] as const).find((suit) => canDeclareMarriage(s, seat, suit));
      if (suits && rng() < 0.7) {
        const card = s.hands[seat].find((c) => c[1] === suits && c[0] === 'K')!;
        return applySchnapsen(s, { type: 'play', card, marriage: true });
      }
    }
    const legal = schnapsenLegal(s, seat);
    return applySchnapsen(s, { type: 'play', card: legal[Math.floor(rng() * legal.length)]! });
  },
  oceans: (s: OceansState, rng: () => number) => {
    if (s.phase === 'over') return null;
    const legal = oceansLegal(s, s.turn);
    return applyOceans(s, { type: legal.includes('flip') ? 'flip' : legal.includes('concede') && rng() < 0.3 ? 'concede' : 'deal' });
  },
  ohSht: (s: OhShtState, rng: () => number) => {
    if (s.phase === 'over') return null;
    if (s.phase === 'handOver') return applyOhSht(s, { type: 'next' });
    if (s.phase === 'bid') {
      const bids = ohShtBids(s, s.turn);
      return applyOhSht(s, { type: 'bid', bid: bids[Math.floor(rng() * bids.length)]! });
    }
    const legal = ohShtLegal(s, s.turn);
    return applyOhSht(s, { type: 'play', card: legal[Math.floor(rng() * legal.length)]! });
  },
};

const seeds = [1, 42, 2024, 777];
const all = <S>(make: (seed: number) => S, step: (s: S, rng: () => number) => S | null) => seeds.flatMap((seed) => history(make(seed), step, seed));

const ROWS: RotationRow[] = [
  {
    name: 'Hearts',
    seats: 4,
    rotate: rotateHearts,
    states: all((seed) => newHeartsGame(seed, 3), play.hearts),
    keys: ['actions', 'dealer', 'direction', 'hands', 'handIndex', 'heartsBroken', 'leader', 'passing', 'phase', 'received', 'results', 'rules', 'score', 'seed', 'sent', 'taken', 'trick', 'tricks', 'turn', 'winner'],
    legal: heartsLegal,
    seatFacts: (s: HeartsState, seat) => ({
      hand: s.hands[seat],
      score: s.score[seat],
      taken: s.taken[seat],
      passing: s.passing[seat],
      received: s.received[seat],
      sent: s.sent[seat],
      results: s.results.map((r) => r.seats[seat]),
      isTurn: s.turn === seat,
      isDealer: s.dealer === seat,
      isLeader: s.leader === seat,
      isWinner: s.winner === seat,
      trickCards: s.trick.filter((p) => p.seat === seat).map((p) => p.card),
      tricksWon: s.tricks.filter((t) => t.winner === seat).length,
      shot: s.results.map((r) => r.shooter === seat),
    }),
  },
  {
    name: 'Euchre',
    seats: 4,
    rotate: rotateEuchre,
    states: all((seed) => newEuchreGame(seed, 3), play.euchre),
    keys: ['actions', 'alone', 'bids', 'dealer', 'dealerHoldsUpcard', 'hands', 'handIndex', 'handTricks', 'kitty', 'leader', 'maker', 'phase', 'results', 'score', 'seed', 'sittingOut', 'trick', 'tricks', 'trump', 'turn', 'upcard', 'upcardTurnedDown', 'winner'],
    legal: (s: EuchreState, seat) => [euchreLegal(s, seat as any), canPass(s, seat as any)],
    seatFacts: (s: EuchreState, seat) => ({
      hand: s.hands[seat],
      teamScore: s.score[teamOf(seat as any)],
      teamTricks: s.handTricks[teamOf(seat as any)],
      teamPoints: s.results.map((r) => r.points[teamOf(seat as any)]),
      teamWon: s.winner === null ? null : s.winner === teamOf(seat as any),
      isTurn: s.turn === seat,
      isDealer: s.dealer === seat,
      isMaker: s.maker === seat,
      sittingOut: s.sittingOut === seat,
      bids: s.bids.filter((b) => b.seat === seat).map((b) => b.action),
      tricksWon: s.tricks.filter((t) => t.winner === seat).length,
    }),
  },
  {
    name: 'Ninety-Nine',
    seats: 3,
    rotate: rotateNinetyNine,
    states: all((seed) => newNinetyNineGame(seed, 2), play.ninetyNine),
    keys: ['actions', 'bidCards', 'bids', 'dealer', 'declaration', 'declarer', 'hands', 'handIndex', 'leader', 'offers', 'phase', 'results', 'rules', 'score', 'seed', 'trick', 'tricks', 'tricksWon', 'trump', 'turn', 'winner'],
    legal: nnLegal,
    seatFacts: (s: NinetyNineState, seat) => ({
      hand: s.hands[seat],
      bidCards: s.bidCards[seat],
      bid: s.bids[seat],
      score: s.score[seat],
      tricksWon: s.tricksWon[seat],
      results: s.results.map((r) => [r.seats[seat], r.bidCards[seat], r.declarer === seat]),
      isTurn: s.turn === seat,
      isDealer: s.dealer === seat,
      isDeclarer: s.declarer === seat,
      isWinner: s.winner === seat,
      offers: s.offers.filter((o) => o.seat === seat).map((o) => o.declaration),
    }),
  },
  {
    name: 'German Whist',
    seats: 2,
    rotate: rotateWhist,
    states: all((seed) => newWhist(seed, 0), play.whist),
    keys: ['firstLeader', 'hands', 'leader', 'moves', 'phase', 'score', 'seed', 'stock', 'trick', 'tricks', 'trump', 'turn', 'winner'],
    legal: legalPlays,
    seatFacts: (s: WhistState, seat) => ({
      hand: s.hands[seat],
      score: s.score[seat],
      isTurn: s.turn === seat,
      isLeader: s.leader === seat,
      isWinner: s.winner === seat,
      tricksWon: s.tricks.filter((t) => t.winner === seat).length,
    }),
  },
  {
    name: 'Schnapsen',
    seats: 2,
    rotate: rotateSchnapsen,
    states: all((seed) => newSchnapsenGame(seed, 1), play.schnapsen),
    keys: [
      'actions', 'closed', 'closedBy', 'dealer', 'hands', 'handIndex', 'leader', 'marriages', 'phase', 'points', 'results', 'score', 'seed', 'talon', 'trick', 'tricks', 'trumpCard', 'trumpDrawn', 'trumpSuit', 'turn', 'winner',
    ],
    legal: schnapsenLegal,
    seatFacts: (s: SchnapsenState, seat) => ({
      hand: s.hands[seat],
      points: s.points[seat],
      marriages: s.marriages[seat],
      score: s.score[seat],
      isTurn: s.turn === seat,
      isDealer: s.dealer === seat,
      isLeader: s.leader === seat,
      isClosedBy: s.closedBy === seat,
      isWinner: s.winner === seat,
      results: s.results.map((r) => [r.winner === seat, r.points[seat], r.closedBy === seat, r.gamePoints[seat]]),
      tricksWon: s.tricks.filter((t) => t.winner === seat).length,
    }),
  },
  {
    name: 'Oh Sh*t',
    seats: 5,
    rotate: rotateOhSht,
    states: all((seed) => newOhShtGame(seed, 4), play.ohSht),
    keys: ['actions', 'bids', 'dealer', 'hands', 'handIndex', 'leader', 'phase', 'results', 'rules', 'score', 'seed', 'size', 'trick', 'tricks', 'tricksWon', 'trumpCard', 'turn', 'winners'],
    legal: (s: OhShtState, seat) => [ohShtLegal(s, seat as any), ohShtBids(s, seat as any)],
    seatFacts: (s: OhShtState, seat) => ({
      hand: s.hands[seat],
      bid: s.bids[seat],
      tricksWon: s.tricksWon[seat],
      score: s.score[seat],
      results: s.results.map((r) => [r.seats[seat], r.dealer === seat]),
      isTurn: s.turn === seat,
      isDealer: s.dealer === seat,
      isLeader: s.leader === seat,
      isWinner: s.winners.includes(seat as any),
      trickCards: s.trick.filter((p) => p.seat === seat).map((p) => p.card),
      tricks: s.tricks.filter((t) => t.winner === seat).length,
    }),
  },
  {
    name: 'Ocean’s Eleven',
    seats: 2,
    rotate: rotateOceans,
    states: all((seed) => newOceansGame(seed, 1), play.oceans),
    keys: ['actions', 'dealer', 'decks', 'handIndex', 'phase', 'ready', 'results', 'rows', 'rules', 'score', 'seed', 'turn', 'winner'],
    legal: oceansLegal,
    seatFacts: (s: OceansState, seat) => ({
      deck: s.decks[seat],
      row: s.rows[seat],
      score: s.score[seat],
      isTurn: s.turn === seat,
      isDealer: s.dealer === seat,
      isWinner: s.winner === seat,
      results: s.results.map((r) => [r.winner === seat, r.rows[seat], r.dealer === seat]),
    }),
  },
];

for (const row of ROWS) checkRotation(row);

describe('rotatedSpec', () => {
  const specs: [string, GameSpec<any, any>, (s: any, by: number) => any, any[]][] = [
    ['Hearts', heartsSpecFor(), rotateHearts, ROWS[0]!.states],
    ['Euchre', euchreSpecFor(), rotateEuchre, ROWS[1]!.states],
    ['Ninety-Nine', ninetyNineSpecFor(), rotateNinetyNine, ROWS[2]!.states],
    ['German Whist', whistSpecFor(), rotateWhist, ROWS[3]!.states],
    ['Schnapsen', schnapsenSpecFor(), rotateSchnapsen, ROWS[4]!.states],
    ['Oh Sh*t', ohShtSpecFor(), rotateOhSht, ROWS[5]!.states],
    ['Ocean’s Eleven', oceansSpecFor(), rotateOceans, ROWS[6]!.states],
  ];

  it.each(specs)('%s: playing from any chair is playing the real table, across deals', (_name, spec, rotate, states) => {
    const last = states[Math.min(states.length - 1, 399)];
    const record = spec.record(last);
    for (let me = 0; me < spec.seats; me++) {
      const mine = rotatedSpec(spec, rotate, me);
      let s = mine.newGame(record.seed, record.dealer);
      for (const action of record.actions) s = mine.apply(s, action);
      expect(s).toEqual(rotate(last, me));
      expect(mine.record(s)).toEqual(record);
      expect(mine.replay(record)).toEqual(s);
    }
  });
});

// Specs without the UI's storage, so this file stays inside src/engine.
function heartsSpecFor(): GameSpec<HeartsState, any> {
  return { seats: 4, newGame: (seed, d) => newHeartsGame(seed, d as any), apply: applyHearts, replay: (r) => r.actions.reduce(applyHearts, newHeartsGame(r.seed, r.dealer as any)), record: (s) => ({ seed: s.seed, dealer: 3, actions: s.actions }) };
}
function euchreSpecFor(): GameSpec<EuchreState, any> {
  return { seats: 4, newGame: (seed, d) => newEuchreGame(seed, d as any), apply: applyEuchre, replay: (r) => r.actions.reduce(applyEuchre, newEuchreGame(r.seed, r.dealer as any)), record: (s) => ({ seed: s.seed, dealer: 3, actions: s.actions }) };
}
function ninetyNineSpecFor(): GameSpec<NinetyNineState, any> {
  return { seats: 3, newGame: (seed, d) => newNinetyNineGame(seed, d as any), apply: applyNN, replay: (r) => r.actions.reduce(applyNN, newNinetyNineGame(r.seed, r.dealer as any)), record: (s) => ({ seed: s.seed, dealer: 2, actions: s.actions }) };
}
function whistSpecFor(): GameSpec<WhistState, any> {
  // German Whist records its first *leader*; the non-dealer leads, so dealer 1 means seat 0 leads.
  const start = (seed: number, d: number) => newWhist(seed, other(d as any));
  return { seats: 2, newGame: start, apply: applyWhist, replay: (r) => r.actions.reduce(applyWhist, start(r.seed, r.dealer)), record: (s) => ({ seed: s.seed, dealer: other(s.firstLeader), actions: toActions(s.moves) }) };
}
function schnapsenSpecFor(): GameSpec<SchnapsenState, any> {
  return { seats: 2, newGame: (seed, d) => newSchnapsenGame(seed, d as any), apply: applySchnapsen, replay: (r) => r.actions.reduce(applySchnapsen, newSchnapsenGame(r.seed, r.dealer as any)), record: (s) => ({ seed: s.seed, dealer: 1, actions: s.actions }) };
}
function ohShtSpecFor(): GameSpec<OhShtState, any> {
  return { seats: 5, newGame: (seed, d) => newOhShtGame(seed, d as any), apply: applyOhSht, replay: (r) => r.actions.reduce(applyOhSht, newOhShtGame(r.seed, r.dealer as any)), record: (s) => ({ seed: s.seed, dealer: 4, actions: s.actions }) };
}
function oceansSpecFor(): GameSpec<OceansState, any> {
  return { seats: 2, newGame: (seed, d) => newOceansGame(seed, d as any), apply: applyOceans, replay: (r) => r.actions.reduce(applyOceans, newOceansGame(r.seed, r.dealer as any)), record: (s) => ({ seed: s.seed, dealer: ((s.dealer + s.handIndex) % 2) as any, actions: s.actions }) };
}
