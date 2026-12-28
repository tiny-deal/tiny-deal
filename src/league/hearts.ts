// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts in the league (docs/backlog.md, phase 7; docs/notebook.md, entry 141): a game is a whole **match** (the
 * owner's word), to 50 with the J♦ under the house rules, or to 100 without it under the standard rules that the
 * outside players know. Four individual seats: a duplicate pair seats the two agents A B A B, then B A B A, on the
 * same deals (play.ts), so each agent's result is its side's: its share of the win (the lowest total wins, a tie is
 * shared among the tied), and its margin the other side's mean total less its own (positive is good). The first
 * Dealer is drawn by the seed.
 */
import { phoneThinkMs } from './beat';
import { applyAction, heartsView, HOUSE_RULES, newHeartsGame, STANDARD_RULES, type Action, type HeartsRules, type HeartsState, type HeartsView, type Seat } from '../engine/hearts';
import { hardHeartsUnclocked, heartsAgentFor, heartsTeacher, type HeartsAgent } from '../ai/hearts/agent';
import { hnetAgent } from '../ai/hearts/hnet';
import { hnetFromFile } from '../ai/hearts/hnetFile';
import { hsearchAgent } from '../ai/hearts/hsearch';
import { HEURISTIC } from '../ai/hearts/heuristicKnobs';
import { heartsBrain } from '../ai/hearts/brain';
import { engineFromFile } from '../ai/hearts/engineFile';
import { HEARTS } from '../ai/hearts/knobs';
import { heartsPlayer } from '../ai/hearts/player';
import type { League, LeagueAgent, LeagueGame } from './types';
import { externalAgent } from './external';

/** Each seat's share of the win, by side (seat parity), and its side's margin: what play.ts reads from seats 0 and 1. */
export function heartsResult(score: readonly number[]): { points: number[]; margin: number[] } {
  const best = Math.min(...score);
  const winners = score.filter((x) => x === best).length;
  const share = score.map((x) => (x === best ? 1 / winners : 0));
  const side = (p: number) => share.filter((_, s) => s % 2 === p).reduce((a, b) => a + b, 0);
  const mean = (p: number) => score.filter((_, s) => s % 2 === p).reduce((a, b) => a + b, 0) / 2;
  return {
    points: [0, 1, 2, 3].map((s) => side(s % 2)),
    margin: [0, 1, 2, 3].map((s) => mean(1 - (s % 2)) - mean(s % 2)),
  };
}

function heartsGame(key: string, rules: HeartsRules): LeagueGame<HeartsState, HeartsView, Action> {
  return {
    key,
    seats: 4,
    deal: (seed) => newHeartsGame(seed, (seed % 4) as Seat, rules),
    turn: (s) => s.turn,
    over: (s) => s.phase === 'over',
    view: (s, seat) => heartsView(s, seat as Seat),
    // Between hands nobody decides anything: the next hand is dealt at once.
    apply: (s, a) => {
      let t = applyAction(s, a);
      while (t.phase === 'handOver') t = applyAction(t, { type: 'next' });
      return t;
    },
    result: (s) => heartsResult(s.score),
    record: (a) => a,
  };
}

export const heartsGameHouse = heartsGame('hearts', HOUSE_RULES);
export const heartsGameStandard = heartsGame('hearts-standard', STANDARD_RULES);

function agent(id: string, about: string, a: HeartsAgent, fingerprintPairs?: number, fingerprintMs?: number, frozen = true): LeagueAgent<HeartsState, HeartsView, Action> {
  return { id, about, frozen, privileged: false, fingerprintPairs, fingerprintMs, act: ({ view, rng }) => a.act(view, rng) };
}

/** The roster, shared by both rule sets (an agent is the same player under either; its fingerprint is the house's). */
export function heartsAgents(): LeagueAgent<HeartsState, HeartsView, Action>[] {
  return [
    agent('random@1', 'Bare-Random-1: passes and plays legal cards at random.', heartsAgentFor('random')),
    agent('easy@1', "The app's Easy: the heuristic policy, a random card 16% of the time.", heartsAgentFor('easy')),
    agent('medium@1', "The app's Medium: PIMC, 8 imagined deals a card, each played out by the heuristic policy.", heartsAgentFor('medium'), 2),
    agent('hard@1', "The app's Hard until phase 7: PIMC, 24 imagined deals a card played out by the heuristic, an exact endgame (on node budgets alone, so the same on any machine), and a pass simulated over 6 deals.", hardHeartsUnclocked, 1),
    agent('hard@1/informed', 'hard@1 imagining the unseen cards with what the table has shown kept: the voids, and where its own three went.', heartsTeacher(24, true), 1),
    agent('engine@1', "The shared engine (engine/pimc.ts) at Hearts' Hard preset (hearts/heuristicKnobs.ts), its clock off: hard@1/informed re-expressed on it (docs/plans/19-one-engine.md).", heartsPlayer('engine@1', { ...HEURISTIC.hard, clocked: false }), 1),
    // Phase A, turn 3: Easy and Medium as presets of the same knobs, frozen: a change to a preset ships as a new version.
    agent('easy@2', 'Easy on the shared engine (hearts/heuristicKnobs.ts): 2 deals a card played out by the heuristic, the table forgotten, the pass by the heuristic, slips.', heartsPlayer('easy@2', HEURISTIC.easy)),
    agent('medium@2', 'Medium on the shared engine: 6 deals a card, the table remembered, the pass by the heuristic, no exact end, the odd slip.', heartsPlayer('medium@2', HEURISTIC.medium)),
    // Our own network, by iteration (notebook 142–).
    agent('hnet@1', "Hearts' own network, iteration 1: Deep Monte-Carlo on 36,000 matches of Easy in self-play; the points head.", hnetAgent('hnet@1', hnetFromFile('hnet-i1'))),
    agent('hnet@1+match', 'hnet@1 weighing its match head equally with its points head.', hnetAgent('hnet@1+match', hnetFromFile('hnet-i1'), { matchWeight: 0.5 })),
    agent('hnet@2', "Iteration 2: distilled from Hard's search (every legal card valued over 24 deals, 11,800 matches); the points head.", hnetAgent('hnet@2', hnetFromFile('hnet-i2'))),
    agent('hnet-s@2', 'hnet@2 distilled into 128 × 128 (0.24 MB), for playouts and the phone.', hnetAgent('hnet-s@2', hnetFromFile('hnet-s2'))),
    agent('hsearch@2', "Hard's search with informed deals and the playouts played by hnet-s@2 in every seat: 16 deals a card.", hsearchAgent('hsearch@2', hnetFromFile('hnet-s2'), { worlds: 16 }), 1, 240_000),
    agent('hsearch@2b', 'hsearch@2 with the big network (hnet@2) playing the playouts, 8 deals a card: a heavyweight.', hsearchAgent('hsearch@2b', hnetFromFile('hnet-i2'), { worlds: 8 }), 1, 600_000),
    agent('hnet-s@3', "Iteration 3, small: hnet-s@2 fine-tuned on hsearch@2's own values (expert iteration's second step).", hnetAgent('hnet-s@3', hnetFromFile('hnet-s3'))),
    agent('hsearch@3', 'hsearch@2 with hnet-s@3 playing the playouts: 16 informed deals a card.', hsearchAgent('hsearch@3', hnetFromFile('hnet-s3'), { worlds: 16 }), 1, 240_000),
    // hsearch@3 as a 4× slower phone would play it at Normal, on the app's clock (beat.ts; notebook 180). Never frozen.
    agent('beat@1', "hsearch@3 on the app's clock: each card in the time the app gives it at Normal (onBeat.ts), on a phone 4× slower than here.", hsearchAgent('beat@1', hnetFromFile('hnet-s3'), { worlds: 16, timeLimitMs: phoneThinkMs('play') }), undefined, undefined, false),
    // The app's levels (docs/decisions/0016): one engine and one network, Medium and Easy made to forget and misjudge.
    agent('hard@2', "The app's Hard: Hearts' own engine with hnet@4 playing the playouts, up to 128 informed deals a card, the last four tricks exact.", heartsBrain('hard@2', engineFromFile('hnet-4'), HEARTS.presets.hard!), 1, 240_000),
    agent('medium@3', "The app's Medium for its first day (2026-12-28): hard@2 with fewer deals, 60% of ordinary cards forgotten, and choices misjudged by 0.4 points.", heartsBrain('medium@3', engineFromFile('hnet-4'), { ...HEARTS.presets.medium!, forgets: 0.6, jitter: 0.4, passJitter: 0.01 }), 2),
    agent('easy@3', "The app's Easy for its first day: medium@3 with only the big cards remembered, and choices misjudged by 1.6 points.", heartsBrain('easy@3', engineFromFile('hnet-4'), { ...HEARTS.presets.easy!, forgets: 1, jitter: 1.6, passJitter: 0.04 }), 2),
    // Set against people as well as the old levels (notebook 201): too strong at @3.
    agent('medium@4', "The app's Medium: medium@3 misjudging twice as much, by 0.8 points.", heartsBrain('medium@4', engineFromFile('hnet-4'), HEARTS.presets.medium!), 2),
    agent('easy@4', "The app's Easy: easy@3 misjudging by 3 points.", heartsBrain('easy@4', engineFromFile('hnet-4'), HEARTS.presets.easy!), 2),
    agent('hsearch@2+match', 'hsearch@2 playing for the match: a playout that ends it counts a won match as 26 points (a lost one as 26 against), against an even quarter.', hsearchAgent('hsearch@2+match', hnetFromFile('hnet-s2'), { worlds: 16, matchWeight: 26 }), 1, 240_000),
  ];
}

const byId = (list: LeagueAgent<HeartsState, HeartsView, Action>[]) => Object.fromEntries(list.map((a) => [a.id, a]));

export const heartsLeague: League = { game: heartsGameHouse, agents: byId(heartsAgents()) };
/**
 * An outside program, when `XINXIN_BIN` names its one-shot driver (external.ts has the protocol; the program and
 * its driver live outside this repository). Absent the variable the roster is exactly the house's. `XINXIN_ARGS`
 * is space-separated extra arguments for the driver.
 */
function outsiders(): LeagueAgent<HeartsState, HeartsView, Action>[] {
  const bin = typeof process !== 'undefined' ? process.env.XINXIN_BIN : undefined;
  if (!bin) return [];
  const args = (process.env.XINXIN_ARGS ?? '').split(/\s+/).filter(Boolean);
  return [externalAgent('xinxin', `xinxin (Sturtevant's PIMC + UCT Hearts program), one process per decision: ${[bin, ...args].join(' ')}`, bin, args)];
}

/** The standard rules, for the outside yardstick; its agents are not fingerprinted apart (they are the house's). */
export const heartsStandardLeague: League = { game: heartsGameStandard, agents: byId([...heartsAgents().map((a) => ({ ...a, frozen: false })), ...outsiders()]) };
