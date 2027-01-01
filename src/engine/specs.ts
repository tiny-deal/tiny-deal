// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Every game behind one shape: its engine's four functions, and what a table needs beside them. Pure rules, so the
 * rooms Lambda reads records through the same specs the app plays with (src/rooms/records.ts); where a browser
 * keeps a game is src/ui/games.ts. A new game's spec lives in its own engine file: here it is one line of `SPECS`.
 */
import {
  applyAction as applyEuchre,
  newEuchreGame,
  replayEuchre,
  type Action as EuchreAction,
  type EuchreState,
  type Seat as EuchreSeat,
} from './euchre';
import {
  applyAction as applyWhist,
  newGame as newWhistGame,
  other,
  replayActions as replayWhistActions,
  toActions,
  type Action as WhistAction,
  type GameState as WhistState,
  type PlayerId,
} from './germanWhist';
import {
  applyAction as applyHearts,
  HEARTS_HOUSE,
  HOUSE_RULES,
  newHeartsGame,
  replayHearts,
  type Action as HeartsAction,
  type HeartsState,
  type Seat as HeartsSeat,
} from './hearts';
import {
  applyAction as applyNinetyNine,
  newNinetyNineGame,
  NN_HOUSE,
  NN_RULES,
  replayNinetyNine,
  type Action as NinetyNineAction,
  type NinetyNineState,
  type Seat as NinetyNineSeat,
} from './ninetyNine';
import {
  applyAction as applyOhSht,
  newOhShtGame,
  OH_SHT_HOUSE,
  OH_SHT_RULES,
  replayOhSht,
  type Action as OhShtAction,
  type OhShtRules,
  type OhShtState,
  type Seat as OhShtSeat,
} from './ohSht';
import {
  applyAction as applySchnapsen,
  newSchnapsenGame,
  replaySchnapsen,
  type Action as SchnapsenAction,
  type Seat as SchnapsenSeat,
  type SchnapsenState,
} from './schnapsen';
import { applyAction as applyOceans, newOceansGame, OCEANS_HOUSE, OCEANS_RULES, replayOceans, type Action as OceansAction, type OceansState, type Seat as OceansSeat } from './oceans';
import { isRulesEntry, knowsRules, settingsOf, withHouseRules, type HouseRules, type RuleSettings } from './houseRules';
import { knockoutWhistSpec } from './knockoutWhist';
import { spadesSpec } from './spades';
import { dealerAtStart, specAt, type TableSpec } from './spec';
import { SEATS_RULE, type GameKey } from '../rooms/protocol';

/** Every seat on `best`, in seat order. */
const tied = (score: readonly number[], best: number) => score.flatMap((v, seat) => (v === best ? [seat] : []));

/**
 * German Whist deals once per game and records which seat *leads*, not which
 * deals — it predates the others. The non-dealer leads in this game, so the
 * two are the same fact and the spec presents the one the others use.
 */
export const whistSpec: TableSpec<WhistState, WhistAction> = {
  seats: 2,
  newGame: (seed, dealer) => newWhistGame(seed, other(dealer as PlayerId)),
  apply: applyWhist,
  replay: ({ seed, dealer, actions }) => replayWhistActions(seed, other(dealer as PlayerId), actions),
  record: (s) => ({ seed: s.seed, dealer: other(s.firstLeader), actions: toActions(s.moves) }),
  dealer: (s) => other(s.firstLeader),
  nextDealer: () => null,
  // The engine names the winner as soon as someone has seven; the game is only over once the cards are.
  winners: (s) => (s.phase === 'over' && s.winner !== null ? [s.winner] : []),
  scores: (s) => [...s.score],
};

export const euchreSpec: TableSpec<EuchreState, EuchreAction> = {
  seats: 4,
  newGame: (seed, dealer) => newEuchreGame(seed, dealer as EuchreSeat),
  apply: applyEuchre,
  replay: ({ seed, dealer, actions }) => replayEuchre(seed, dealer as EuchreSeat, actions),
  record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, 4), actions: s.actions }),
  dealer: (s) => s.dealer,
  nextDealer: (s) => (s.phase === 'handOver' ? (s.dealer + 1) % 4 : null),
  // Teams are seat parity: team t is seats t and t + 2.
  winners: (s) => (s.phase === 'over' && s.winner !== null ? [s.winner, s.winner + 2] : []),
  scores: (s) => [0, 1, 2, 3].map((seat) => s.score[seat % 2]!),
};

export const ninetyNineSpec: TableSpec<NinetyNineState, NinetyNineAction> = withHouseRules(
  {
    seats: 3,
    newGame: (seed, dealer) => newNinetyNineGame(seed, dealer as NinetyNineSeat),
    apply: applyNinetyNine,
    replay: ({ seed, dealer, actions }) => replayNinetyNine(seed, dealer as NinetyNineSeat, actions),
    record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, 3), actions: s.actions }),
    dealer: (s) => s.dealer,
    nextDealer: (s) => (s.phase === 'handOver' ? (s.dealer + 1) % 3 : null),
    winners: (s) => (s.phase === 'over' && s.winner !== null ? [s.winner] : []),
    scores: (s) => [...s.score],
  },
  NN_HOUSE,
  (seed, dealer, rules) => newNinetyNineGame(seed, dealer as NinetyNineSeat, { ...NN_RULES, ...rules }),
  (s) => ({ ...s.rules }),
);

export const heartsSpec: TableSpec<HeartsState, HeartsAction> = withHouseRules(
  {
    seats: 4,
    newGame: (seed, dealer) => newHeartsGame(seed, dealer as HeartsSeat),
    apply: applyHearts,
    replay: ({ seed, dealer, actions }) => replayHearts(seed, dealer as HeartsSeat, actions),
    record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, 4), actions: s.actions }),
    dealer: (s) => s.dealer,
    nextDealer: (s) => (s.phase === 'handOver' ? (s.dealer + 1) % 4 : null),
    // Lowest score wins, and a tie is shared. (The engine's own `winner` gives a tie to the earliest seat.)
    winners: (s) => (s.phase === 'over' ? tied(s.score, Math.min(...s.score)) : []),
    scores: (s) => [...s.score],
  },
  HEARTS_HOUSE,
  (seed, dealer, settings) => newHeartsGame(seed, dealer as HeartsSeat, { ...HOUSE_RULES, ...settings }),
  (s) => ({ ...s.rules }) as RuleSettings,
);

export const schnapsenSpec: TableSpec<SchnapsenState, SchnapsenAction> = {
  seats: 2,
  newGame: (seed, dealer) => newSchnapsenGame(seed, dealer as SchnapsenSeat),
  apply: applySchnapsen,
  replay: ({ seed, dealer, actions }) => replaySchnapsen(seed, dealer as SchnapsenSeat, actions),
  record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, 2), actions: s.actions }),
  dealer: (s) => s.dealer,
  nextDealer: (s) => (s.phase === 'handOver' ? (s.dealer + 1) % 2 : null),
  winners: (s) => (s.phase === 'over' && s.winner !== null ? [s.winner] : []),
  scores: (s) => [...s.score],
};

/** Oh Sh*t at a table of `seats`. Untouched and at other than five, a game's own log hasn't said so yet (`unsaid`). */
const ohShtOf = (seats: number): TableSpec<OhShtState, OhShtAction> => {
  const opening: OhShtRules = seats === OH_SHT_RULES.seats ? OH_SHT_RULES : { ...OH_SHT_RULES, seats, unsaid: true };
  return withHouseRules(
    {
      seats,
      newGame: (seed, dealer) => newOhShtGame(seed, dealer as OhShtSeat, opening),
      apply: applyOhSht,
      replay: ({ seed, dealer, actions }) => replayOhSht(seed, dealer as OhShtSeat, actions, opening),
      record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, s.rules.seats), actions: s.actions }),
      dealer: (s) => s.dealer,
      nextDealer: (s) => (s.phase === 'handOver' ? (s.dealer + 1) % s.rules.seats : null),
      // The highest total wins, and a tie at the top is shared (the owner, 2026-10-18).
      winners: (s) => (s.phase === 'over' ? [...s.winners] : []),
      scores: (s) => [...s.score],
    },
    OH_SHT_HOUSE,
    (seed, dealer, settings) => newOhShtGame(seed, dealer as OhShtSeat, { ...OH_SHT_RULES, ...settings }),
    (s) => (s.rules.unsaid ? {} : { ...s.rules }),
  );
};
const OH_SHT_AT = new Map(OH_SHT_HOUSE.rules[0]!.choices.map((c) => [c.value, ohShtOf(c.value as number)] as const));
export const ohShtSpec: TableSpec<OhShtState, OhShtAction> = { ...OH_SHT_AT.get(OH_SHT_RULES.seats)!, at: (seats) => OH_SHT_AT.get(seats) ?? ohShtSpec };

/** Ocean's Eleven's Dealer only starts each hand, and alternates (docs/rules-oceans-eleven.md). A draw is everyone's. */
export const oceansSpec: TableSpec<OceansState, OceansAction> = withHouseRules(
  {
    seats: 2,
    newGame: (seed, dealer) => newOceansGame(seed, dealer as OceansSeat),
    apply: applyOceans,
    replay: ({ seed, dealer, actions }) => replayOceans(seed, dealer as OceansSeat, actions),
    record: (s) => ({ seed: s.seed, dealer: dealerAtStart(s.dealer, s.handIndex, 2), actions: s.actions }),
    dealer: (s) => s.dealer,
    // Nobody deals between hands: both players say they are ready (docs/rules-oceans-eleven.md).
    nextDealer: () => null,
    winners: (s) => (s.phase !== 'over' ? [] : s.winner !== null ? [s.winner] : [0, 1]),
    scores: (s) => [...s.score],
  },
  OCEANS_HOUSE,
  (seed, dealer, settings) => newOceansGame(seed, dealer as OceansSeat, { ...OCEANS_RULES, ...settings }),
  (s) => ({ ...s.rules }) as RuleSettings,
);

/* eslint-disable @typescript-eslint/no-explicit-any */
/** Every game's spec, by key. */
export const SPECS: Record<GameKey, TableSpec<any, any>> = {
  'german-whist': whistSpec,
  euchre: euchreSpec,
  'ninety-nine': ninetyNineSpec,
  hearts: heartsSpec,
  schnapsen: schnapsenSpec,
  'oh-sht': ohShtSpec,
  'oceans-eleven': oceansSpec,
  'knockout-whist': knockoutWhistSpec,
  spades: spadesSpec,
};
/* eslint-enable @typescript-eslint/no-explicit-any */

/** Every game's house rules, by key. A game with none has no entry, and a log that says otherwise is one this build does not know. */
export const HOUSE = Object.fromEntries(Object.entries(SPECS).flatMap(([key, spec]) => (spec.house ? [[key, spec.house]] : []))) as Partial<Record<GameKey, HouseRules>>;

/** A game's spec at the table its log was played at: how many sit may be one of the rules it opens with. Rules not known here are left for the replay to refuse. */
export function specOfLog(game: GameKey, log: readonly unknown[]): (typeof SPECS)[GameKey] {
  const [first] = log;
  if (!isRulesEntry(first) || !knowsRules(HOUSE[game], first)) return SPECS[game];
  return specAt(SPECS[game], Number(settingsOf(HOUSE[game], first)[SEATS_RULE] ?? SPECS[game].seats));
}
