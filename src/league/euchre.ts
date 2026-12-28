// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Euchre in the league (docs/backlog.md, phase 2; docs/notebook.md, entry 135): a game is a whole **match** to 10
 * (the owner's word, 2026-10-14), its result the match won, its margin the points between the sides. Seats 0 and 2
 * are one team, 1 and 3 the other; a duplicate pair plays the same deals twice with the teams swapped (play.ts).
 * The first Dealer is drawn by the seed. Every agent here is frozen, its play held by its fingerprint.
 */
import { onPhoneBeat } from './beat';
import { applyAction, euchreView, newEuchreGame, type Action, type EuchreState, type EuchreView, type Seat } from '../engine/euchre';
import type { EuchreAgent } from '../ai/euchre/agent';
import { euchreAgentFor } from '../ai/euchre/agent';
import { elNetAgent, euchreHardTwo } from '../ai/euchre/elAgent';
import { elSearchAgent } from '../ai/euchre/elSearch';
import { elNet8FromFile, elNetFromFile, studentFromFile, winTableFromFile } from '../ai/euchre/elnetFile';
import { studentAgent } from '../ai/euchre/student';
import { EUCHRE } from '../ai/euchre/knobs';
import { euchrePlayer } from '../ai/euchre/player';
import type { League, LeagueAgent, LeagueGame } from './types';

export const euchreGame: LeagueGame<EuchreState, EuchreView, Action> = {
  key: 'euchre',
  seats: 4,
  deal: (seed) => newEuchreGame(seed, (seed % 4) as Seat),
  turn: (s) => s.turn,
  over: (s) => s.phase === 'over',
  view: (s, seat) => euchreView(s, seat as Seat),
  // Between hands nobody decides anything: the next hand is dealt at once.
  apply: (s, a) => {
    let t = applyAction(s, a);
    while (t.phase === 'handOver') t = applyAction(t, { type: 'next' });
    return t;
  },
  result: (s) => ({
    points: [0, 1, 2, 3].map((seat) => (s.winner === seat % 2 ? 1 : 0)),
    margin: [0, 1, 2, 3].map((seat) => s.score[seat % 2]! - s.score[1 - (seat % 2)]!),
  }),
  record: (a) => a,
};

function agent(id: string, about: string, a: EuchreAgent, fingerprintPairs?: number, fingerprintMs?: number, frozen = true): LeagueAgent<EuchreState, EuchreView, Action> {
  return { id, about, frozen, privileged: false, fingerprintPairs, fingerprintMs, act: ({ view, rng }) => a.act(view, rng) };
}

function euchreOnBeat(): EuchreAgent {
  const pick = onPhoneBeat<EuchreView, EuchreAgent>(
    (thinkMs) => euchrePlayer('beat@1', { ...EUCHRE.presets.hard!, thinkMs }),
    (view) => (view.phase === 'play' ? 'play' : view.phase === 'discard' ? 'discard' : 'bid'),
  );
  return { name: 'beat@1', act: (view, rng) => pick(view).act(view, rng) };
}

export const euchreLeague: League = {
  game: euchreGame,
  agents: Object.fromEntries(
    [
      agent('random@1', 'Bare-Random-1: bids, goes alone and plays at random, within the rules.', euchreAgentFor('random')),
      agent('easy@1', "The app's Easy: point-count bidding, simple rules, a random card a quarter of the time.", euchreAgentFor('easy')),
      agent('medium@1', "The app's Medium: PIMC, 8 imagined deals a bid and a card, each solved double-dummy.", euchreAgentFor('medium'), 2),
      agent('hard@1', "The app's Hard until phase 2: PIMC, 24 imagined deals a bid and 32 a card, each solved double-dummy, the bid against a fixed threshold, the card for the most tricks.", euchreAgentFor('hard'), 1),
      agent('engine@1', "The shared engine (engine/pimc.ts) at Euchre's Hard preset (euchre/knobs.ts): hard@1 re-expressed on it (docs/plans/19-one-engine.md).", euchrePlayer('engine@1', EUCHRE.presets.hard!), 1),
      // Phase A, turn 3: Easy and Medium as presets of the same knobs, frozen: a change to a preset ships as a new version.
      agent('easy@2', 'Easy on the shared engine (euchre/knobs.ts): calls by counting its hand, 2 deals a card each solved, the table forgotten, slips.', euchrePlayer('easy@2', EUCHRE.presets.easy!)),
      agent('medium@2', 'Medium on the shared engine: 6 deals a card and 8 a call, each solved, the table remembered, a rare slip.', euchrePlayer('medium@2', EUCHRE.presets.medium!)),
      // The app's Hard as a 4× slower phone plays it, at Normal (beat.ts; notebook 180). Clocked, so never frozen.
      agent('beat@1', "engine@1 on the app's clock: each decision in the time the app gives it at Normal (onBeat.ts), on a phone 4× slower than here.", euchreOnBeat(), undefined, undefined, false),
      agent('elnet@1', "euchre-lab's network (Michael Skupien, MIT): self-play Deep Monte-Carlo Q-learning, the points head (the hand's expected point differential).", elNetAgent('elnet', elNetFromFile), 2),
      agent('elnet+match@1', "euchre-lab's network playing to win the match: its outcome head and win table (ScoreAwareAgent).", elNetAgent('elnet+match', elNetFromFile, winTableFromFile), 2),
      // The attempts to beat it (notebook 136).
      agent('elnet+search@1', "elnet+match@1 with decision-time search at close card plays (its two best within 0.05): 16 consistent deals, each played out by the network in every seat, judged by the win table.", elSearchAgent('elnet+search', elNetFromFile, winTableFromFile, { worlds: 16, gate: 0.05 }), 1, 240_000),
      agent('elnet+match+conv@1', 'elnet+match@1 keeping two near-universal conventions: never trump a partner who is winning when last to play; lead trump on the first lead when partner named it.', elNetAgent('elnet+match+conv', elNetFromFile, winTableFromFile, ['partner-winner', 'lead-trump']), 2),
      agent('hard@2', "The app's Hard from phase 2: elnet+match+conv@1, calling any lay-down loner it can prove first (every AI level does).", euchreHardTwo(elNetFromFile, winTableFromFile)),
      agent('hard@2/i8', 'hard@2 with int8 weights, a float16 scale a row: half the download (2.7 MB).', euchreHardTwo(elNet8FromFile, winTableFromFile)),
      agent('student256@1', "A 256×256 network distilled from euchre-lab's points head (0.6 MB), played as elnet@1 plays the teacher.", studentAgent('student256', studentFromFile)),
    ].map((a) => [a.id, a]),
  ),
};
