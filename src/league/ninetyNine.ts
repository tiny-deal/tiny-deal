// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine in the league (docs/backlog.md, phase 8; docs/notebook.md, entries 152–): a game is a whole **match**,
 * one game to 100 under the owner's house rules (docs/rules-ninety-nine.md). Three individual seats: a duplicate
 * set plays the same deals in six seatings (play.ts), A alone against two Bs in each seat, then B alone against two
 * As in each, so every agent holds every hand from every seat. An agent's result is its seats' share of the match
 * won (a tie at the top is shared), and its margin its seats' mean total less the others' mean. The first Dealer is
 * drawn by the seed.
 */
import {
  applyAction,
  newNinetyNineGame,
  ninetyNineView,
  type Action,
  type NinetyNineState,
  type NinetyNineView,
  type Seat,
} from '../engine/ninetyNine';
import { hardCoherentNinetyNine, hardNinetyNine, hardTwoNinetyNine, ninetyNineAgentFor, type NinetyNineAgent, type NinetyNineSight } from '../ai/ninetyNine/agent';
import { HARD_OPTIONS, hardThreeOptions, searchAgent, SEARCH_DEFAULTS, type SearchOptions } from '../ai/ninetyNine/search';
import { matchTableFromFile, nnetFromFile, nnetPair } from '../ai/ninetyNine/nnetFile';
import { nnetAgent } from '../ai/ninetyNine/nnet';
import { NINETY_NINE } from '../ai/ninetyNine/knobs';
import { ninetyNinePlayer } from '../ai/ninetyNine/player';
import type { League, LeagueAgent, LeagueGame } from './types';

/** Each seat's share of the match (the highest total wins; a tie at the top is shared), and its total less the others' mean. */
export function ninetyNineResult(score: readonly number[]): { points: number[]; margin: number[] } {
  const best = Math.max(...score);
  const winners = score.filter((x) => x === best).length;
  return {
    points: score.map((x) => (x === best ? 1 / winners : 0)),
    margin: score.map((x, s) => x - score.filter((_, t) => t !== s).reduce((a, b) => a + b, 0) / (score.length - 1)),
  };
}

export const ninetyNineGame: LeagueGame<NinetyNineState, NinetyNineView, Action> = {
  key: 'ninety-nine',
  seats: 3,
  deal: (seed) => newNinetyNineGame(seed, (seed % 3) as Seat),
  turn: (s) => s.turn,
  over: (s) => s.phase === 'over',
  view: (s, seat) => ninetyNineView(s, seat as Seat),
  // Between deals nobody decides anything: the next is dealt at once.
  apply: (s, a) => {
    let t = applyAction(s, a);
    while (t.phase === 'handOver') t = applyAction(t, { type: 'next' });
    return t;
  },
  result: (s) => ninetyNineResult(s.score),
  record: (a) => a,
};

function agent(id: string, about: string, a: NinetyNineAgent, fingerprintPairs?: number, fingerprintMs?: number): LeagueAgent<NinetyNineState, NinetyNineView, Action> {
  return { id, about, frozen: true, privileged: false, fingerprintPairs, fingerprintMs, act: ({ view, rng }) => a.act(view, rng) };
}

export function ninetyNineAgents(): LeagueAgent<NinetyNineState, NinetyNineView, Action>[] {
  return [
    agent('random@1', 'Bare-Random-1: three cards at random for its bid, never an offer, any legal card.', ninetyNineAgentFor('random')),
    agent('chart@1', "The app's Chart: sets aside its three lowest cards, never declares, wins tricks until it has its number.", ninetyNineAgentFor('chart')),
    agent('easy@1', "The app's Easy: bids by a static count, plays by need against cards left, slips 18% of the time.", ninetyNineAgentFor('easy')),
    agent('medium@1', "The app's Medium: PIMC, 8 imagined deals a bid and 10 a card, the heuristic playing out each.", ninetyNineAgentFor('medium'), 2),
    agent('hard@1', "The app's Hard until phase 8: PIMC, 20 deals a bid and 28 a card, every unknown bid taken as 3; declares at 0.82, reveals at 0.94.", hardNinetyNine, 2),
    agent('hard@3', "Hard v3 (search.ts, hardThreeOptions): hard@2 with each imagined deal judged a quarter by the value network of iteration 2 (models/nnet-value-2), three quarters by a playout.", searchAgent('hard@3', hardThreeOptions(() => nnetFromFile('nnet-value-2'))), 1, 180_000),
    agent('hard@2', "Hard v2 (search.ts, HARD_OPTIONS): nsearch, coherent deals, its own points over 256 deals a card, bids over all 220 set-asides on 32, 128 and 512 deals; declares at 0.60, reveals at 0.85.", hardTwoNinetyNine, 1),
    agent('engine@1', "The shared engine (engine/pimc.ts) at Ninety-Nine's Hard preset (knobs.ts): Hard v2 re-expressed on it (docs/plans/19-one-engine.md).", ninetyNinePlayer('engine@1', NINETY_NINE.presets.hard!), 1),
    // Phase A, turn 3: Easy and Medium as presets of the same knobs, frozen: a change to a preset ships as a new version.
    agent('easy@2', 'Easy on the shared engine (knobs.ts): 8 deals a card, a one-round bid on 8, unknown bids taken as 3, never an offer, slips.', ninetyNinePlayer('easy@2', NINETY_NINE.presets.easy!)),
    agent('medium@2', 'Medium on the shared engine: 24 deals a card, the bid over two rounds, unknown bids taken as 3, declares at 0.80, never reveals, the odd slip.', ninetyNinePlayer('medium@2', NINETY_NINE.presets.medium!)),
    agent('hard@1+coherent', 'hard@1 with coherent imagined deals: the set-asides dealt too, and each bid what its set-aside spells.', hardCoherentNinetyNine, 2),
    hardOracle('bids'),
    hardOracle('all'),
  ];
}

/**
 * Hard's oracles (entry 152's prediction 4): Hard handed more than its seat may know, each against its fair twin.
 * *bids*: every seat's bid, as though each had declared. *all*: every hand and every bid, from the declaration round
 * on (its bid is still made blind: the seats after it have not chosen their set-asides yet).
 */
function hardOracle(sight: 'bids' | 'all'): LeagueAgent<NinetyNineState, NinetyNineView, Action> {
  return {
    id: `hard@1/sees-${sight}`,
    about: sight === 'bids' ? 'hard@1, seeing every bid.' : 'hard@1, seeing every hand and every bid once the bids are made.',
    frozen: true,
    privileged: true,
    fingerprintPairs: 2,
    act: ({ state, seat, rng }) => {
      const view = ninetyNineView(state!, seat as Seat);
      if (sight === 'bids') return hardNinetyNine.act({ ...view, knownBids: [...state!.bids] }, rng);
      if (state!.phase === 'bid') return hardNinetyNine.act(view, rng);
      const seen: NinetyNineSight = { hands: state!.hands, bids: state!.bids.map((b) => b ?? 0) };
      return hardNinetyNine.act({ ...view, knownBids: [...state!.bids], sight: seen } as NinetyNineView, rng);
    },
  };
}

/**
 * The search being built to replace hard@1 (src/ai/ninetyNine/search.ts), and its variants, each one switch away
 * from the defaults. Not frozen while it is being built.
 */
const SEARCH_VARIANTS: Record<string, [string, Partial<SearchOptions>]> = {
  'nsearch@0': ['the first defaults: coherent worlds with inference (set-asides at β 6, each card off the policy ×0.35), the relative score, max-n over the last three tricks, bids by halving over all 220, declaring at 0.85 and revealing at 0.97', {}],
  'nsearch@0-inf': ['without inference', { inference: null }],
  'nsearch@0+bidinf': ['inferring from the set-asides only', { inference: { oversample: 4, bidBeta: 6, playEps: 1 } }],
  'nsearch@0+soft': ['with softer inference (β 3, each card off the policy ×0.75)', { inference: { oversample: 4, bidBeta: 3, playEps: 0.75 } }],
  'nsearch@0-coh': ['without coherent worlds (every unknown bid 3), so without inference', { coherent: false, inference: null }],
  'nsearch@0+hit': ["valuing hard@1's way, the chance of hitting the bid", { objective: 'hit' }],
  'nsearch@0+points': ['valuing its own points, not relative', { objective: 'points' }],
  'nsearch@0-end': ['without the exact end', { endgame: 0 }],
  'nsearch@0+e4': ['solving the last four tricks', { endgame: 4 }],
  'nsearch@0+w64': ['64 worlds a card', { worlds: 64 }],
  'nsearch@0-decl': ['never offering', { declareAt: 2, revealAt: 2 }],
  'nsearch@0+d80': ['declaring at 0.80', { declareAt: 0.8 }],
  'nsearch@0+d90': ['declaring at 0.90', { declareAt: 0.9 }],
};
// The same switches on the base without inference, which led the first look (entry 165).
const NO_INF: Partial<SearchOptions> = { inference: null };
for (const [suffix, about, o] of [
  ['+hit', "valuing hard@1's way, the chance of hitting the bid", { objective: 'hit' }],
  ['+points', 'valuing its own points', { objective: 'points' }],
  ['-end', 'without the exact end', { endgame: 0 }],
  ['+w64', '64 worlds a card', { worlds: 64 }],
  ['+oldbid', 'bidding as hard@1 does', { bidMode: 'hard1' }],
  ['-decl', 'never offering', { declareAt: 2, revealAt: 2 }],
  ['+d80', 'declaring at 0.80', { declareAt: 0.8 }],
  ['+d90', 'declaring at 0.90', { declareAt: 0.9 }],
  ['-rev', 'never revealing', { revealAt: 2 }],
  ['+spoil', "with the declarer's opponents breaking its bid in the playouts", { policy: { ...SEARCH_DEFAULTS.policy, spoil: true } }],
  ['+m05', 'adding the match equity at weight 0.5', { match: { table: matchTableFromFile, weight: 0.5 } }],
  ['+m1', 'adding the match equity at weight 1', { match: { table: matchTableFromFile, weight: 1 } }],
  ['+m2', 'adding the match equity at weight 2', { match: { table: matchTableFromFile, weight: 2 } }],
] as [string, string, Partial<SearchOptions>][])
  SEARCH_VARIANTS[`nsearch@0-inf${suffix}`] = [`without inference, ${about}`, { ...NO_INF, ...o }];

/** A search variant's options, by its roster id (for self-play and the tools). */
export function nsearchOptions(id: string): SearchOptions {
  const v = SEARCH_VARIANTS[id];
  if (!v) throw new Error(`no such search variant: ${id} (the variants: ${Object.keys(SEARCH_VARIANTS).join(', ')})`);
  return { ...SEARCH_DEFAULTS, ...v[1] };
}

// nsearch@1, from Run N2 (entry 167): no inference, its own points, 64 worlds, declaring at 0.80; and its variants.
const ONE: Partial<SearchOptions> = { inference: null, objective: 'points', worlds: 64, declareAt: 0.8, endgame: 0 };
SEARCH_VARIANTS['nsearch@1'] = ['no inference, valuing its own points, 64 worlds a card, declaring at 0.80, no exact end', ONE];
for (const [suffix, about, o] of [
  ['+d70', 'declaring at 0.70', { declareAt: 0.7 }],
  ['+d60', 'declaring at 0.60', { declareAt: 0.6 }],
  ['+r90', 'revealing at 0.90', { revealAt: 0.9 }],
  ['+rel', 'valuing the relative score', { objective: 'relative' }],
  ['+end', 'solving the last three tricks (max-n on the relative score)', { endgame: 3 }],
  ['+m05', 'adding the match equity at weight 0.5', { match: { table: matchTableFromFile, weight: 0.5 } }],
  ['+m1', 'adding the match equity at weight 1', { match: { table: matchTableFromFile, weight: 1 } }],
  ['+spoil', "with the declarer's opponents breaking its bid in the playouts", { policy: { ...SEARCH_DEFAULTS.policy, spoil: true } }],
  ['+bid2x', 'bidding on twice the deals (32, 128, 512)', { bidRounds: [{ worlds: 32, keep: 24 }, { worlds: 128, keep: 6 }, { worlds: 512, keep: 1 }] }],
  ['+w128', '128 worlds a card', { worlds: 128 }],
  ['+w256', '256 worlds a card', { worlds: 256 }],
] as [string, string, Partial<SearchOptions>][])
  SEARCH_VARIANTS[`nsearch@1${suffix}`] = [`nsearch@1, ${about}`, { ...ONE, ...o }];

// nsearch@2, from Run N3 (entry 168): nsearch@1 declaring at 0.60, revealing at 0.90, 256 worlds, twice the bid's deals.
const BID2X: SearchOptions['bidRounds'] = [{ worlds: 32, keep: 24 }, { worlds: 128, keep: 6 }, { worlds: 512, keep: 1 }];
const TWO: Partial<SearchOptions> = { ...ONE, declareAt: 0.6, revealAt: 0.9, worlds: 256, bidRounds: BID2X };
SEARCH_VARIANTS['nsearch@2'] = ['nsearch@1 declaring at 0.60, revealing at 0.90, 256 worlds a card, bidding on 32, 128 and 512 deals', TWO];
for (const [suffix, about, o] of [
  ['+d50', 'declaring at 0.50', { declareAt: 0.5 }],
  ['+d55', 'declaring at 0.55', { declareAt: 0.55 }],
  ['+d65', 'declaring at 0.65', { declareAt: 0.65 }],
  ['+d80', 'declaring at 0.80', { declareAt: 0.8 }],
  ['+r85', 'revealing at 0.85', { revealAt: 0.85 }],
  ['+r80', 'revealing at 0.80', { revealAt: 0.8 }],
  ['+bid4x', 'bidding on 64, 256 and 1,024 deals', { bidRounds: [{ worlds: 64, keep: 24 }, { worlds: 256, keep: 6 }, { worlds: 1024, keep: 1 }] }],
  ['+w512', '512 worlds a card', { worlds: 512 }],
  ['+end', 'solving the last three tricks', { endgame: 3 }],
] as [string, string, Partial<SearchOptions>][])
  SEARCH_VARIANTS[`nsearch@2${suffix}`] = [`nsearch@2, ${about}`, { ...TWO, ...o }];

// The app's Hard (hard@2, search.ts's HARD_OPTIONS) with one thing taken away: what each of the owner's four is worth
// to it (backlog phase 8: bid selection, bid reading, declaring and revealing, the match); and the heavyweight.
for (const [suffix, about, o] of [
  ['+oldbid', "bidding as hard@1 does (bid selection's worth)", { bidMode: 'hard1' }],
  ['-coh', 'with every unknown bid taken as 3 (bid reading’s worth)', { coherent: false, inference: null }],
  ['-decl', 'never offering (declaring’s worth)', { declareAt: 2, revealAt: 2 }],
  ['-rev', 'never revealing (revealing’s worth)', { revealAt: 2 }],
  ['+m05', 'with the match equity at weight 0.5 (the match’s worth)', { match: { table: matchTableFromFile, weight: 0.5 } }],
  ['+heavy', 'the heavyweight: 1,024 worlds a card, bidding on 64, 256 and 1,024 deals', { worlds: 1024, bidRounds: [{ worlds: 64, keep: 24 }, { worlds: 256, keep: 6 }, { worlds: 1024, keep: 1 }] }],
] as [string, string, Partial<SearchOptions>][])
  SEARCH_VARIANTS[`hard@2${suffix}`] = [`hard@2, ${about}`, { ...HARD_OPTIONS, ...o }];

// With the value network of iteration 2 (trained on Run NT2's real deals): the trick finished by the policy, then the
// deal judged by the network, alone or half and half with a playout.
const VALUE2 = () => nnetFromFile('nnet-value-2');
for (const [suffix, about, o] of [
  ['+val', 'judging each imagined deal by the value network after the trick', { value: { net: VALUE2, mix: 1 } }],
  ['+val05', 'judging each imagined deal half by the value network, half by a playout', { value: { net: VALUE2, mix: 0.5 } }],
  ['+val+w64', 'judging by the value network, on 64 worlds', { value: { net: VALUE2, mix: 1 }, worlds: 64 }],
  ['+vb', "judging the bid's later rounds by the value network (cards as hard@2)", { value: { net: VALUE2, mix: 0, bids: true } }],
  ['+val025', 'judging each imagined deal a quarter by the value network, three quarters by a playout', { value: { net: VALUE2, mix: 0.25 } }],
  ['+val075', 'judging each imagined deal three quarters by the value network, a quarter by a playout', { value: { net: VALUE2, mix: 0.75 } }],
  ['+val05+w128', 'judging each imagined deal half by the value network, half by a playout, on 128 worlds', { value: { net: VALUE2, mix: 0.5 }, worlds: 128 }],
  ['+val+vb', 'judging cards and the bid’s later rounds by the value network', { value: { net: VALUE2, mix: 1, bids: true } }],
  ['+val+vb+w64', 'judging cards (64 worlds) and the bid’s later rounds by the value network', { value: { net: VALUE2, mix: 1, bids: true }, worlds: 64 }],
] as [string, string, Partial<SearchOptions>][])
  SEARCH_VARIANTS[`hard@2${suffix}`] = [`hard@2, ${about}`, { ...HARD_OPTIONS, ...o }];

// With the networks of iteration 1 (entry 168): the bid network proposing set-asides, the play network playing out.
const NETS1 = nnetPair('nnet-play-1', 'nnet-bid-1');
for (const [suffix, about, o] of [
  ['+nb8', "the bid network's best 8 set-asides to the halving", { nets: NETS1, bidTop: 8 }],
  ['+nb16', "the bid network's best 16 set-asides to the halving", { nets: NETS1, bidTop: 16 }],
  ['+nb1', "the bid network's set-aside, unchecked", { nets: NETS1, bidTop: 1, bidRounds: [{ worlds: 1, keep: 1 }] }],
  ['+np16', 'the play network playing out 16 worlds a card', { nets: NETS1, netPlayouts: true, worlds: 16 }],
  ['+np32', 'the play network playing out 32 worlds a card', { nets: NETS1, netPlayouts: true, worlds: 32 }],
  ['+nb8+np16', "the bid network's best 8, and the play network playing out 16 worlds", { nets: NETS1, bidTop: 8, netPlayouts: true, worlds: 16 }],
] as [string, string, Partial<SearchOptions>][])
  SEARCH_VARIANTS[`nsearch@1${suffix}`] = [`nsearch@1, ${about}`, { ...ONE, ...o }];

function searchVariants(): LeagueAgent<NinetyNineState, NinetyNineView, Action>[] {
  return Object.entries(SEARCH_VARIANTS).map(([id, [about, o]]) => ({ ...agent(id, `nsearch, ${about}.`, searchAgent(id, { ...SEARCH_DEFAULTS, ...o })), frozen: false }));
}

/** The networks alone (iteration 1): the bid network's set-aside, the play network's card; offers as nsearch@1 makes them. */
function netAgents(): LeagueAgent<NinetyNineState, NinetyNineView, Action>[] {
  const offers = searchAgent('nsearch@1', nsearchOptions('nsearch@1'));
  const net = nnetAgent('nnet@1', NETS1);
  const both: NinetyNineAgent = { name: 'nnet@1', act: (view, rng) => (view.phase === 'declare' ? offers.act(view, rng) : net.act(view, rng)) };
  return [{ ...agent('nnet@1', "The networks of iteration 1 alone: the bid network's best set-aside and the play network's best card; offers as nsearch@1's.", both), frozen: false }];
}

const byId = (list: LeagueAgent<NinetyNineState, NinetyNineView, Action>[]) => Object.fromEntries(list.map((a) => [a.id, a]));

export const ninetyNineLeague: League = { game: ninetyNineGame, agents: byId([...ninetyNineAgents(), ...searchVariants(), ...netAgents()]) };
