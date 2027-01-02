// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Oh Sh*t in the league (docs/plans/20-oh-sht.md): a game is a whole **match**, the eight hands a table of
 * five plays by today's rules, three cards up to ten (docs/rules-oh-sht.md). Five individual seats: a duplicate set plays the same deals in ten seatings
 * (play.ts), A alone against four Bs in each seat, then B alone against four As in each, so every agent holds every
 * hand from every seat. An agent's result is its seats' share of the match won (a tie at the top is shared), and its
 * margin its seats' mean total less the others' mean. The first Dealer is drawn by the seed.
 */
import { applyAction, newOhShtGame, OH_SHT_NOW, ohShtView, type Action, type OhShtState, type OhShtView, type Seat } from '../engine/ohSht';
import { ohShtAgentFor, type OhShtAgent } from '../ai/ohSht/agent';
import { OH_SHT } from '../ai/ohSht/knobs';
import { ohShtPlayer } from '../ai/ohSht/player';
import { onPhoneBeat } from './beat';
import type { League, LeagueAgent, LeagueGame } from './types';

/** Each seat's share of the match (the highest total wins; a tie at the top is shared), and its total less the others' mean. */
export function ohShtResult(score: readonly number[]): { points: number[]; margin: number[] } {
  const best = Math.max(...score);
  const winners = score.filter((x) => x === best).length;
  return {
    points: score.map((x) => (x === best ? 1 / winners : 0)),
    margin: score.map((x, s) => x - score.filter((_, t) => t !== s).reduce((a, b) => a + b, 0) / (score.length - 1)),
  };
}

export const ohShtGame: LeagueGame<OhShtState, OhShtView, Action> = {
  key: 'oh-sht',
  seats: 5,
  deal: (seed) => newOhShtGame(seed, (seed % 5) as Seat, OH_SHT_NOW),
  turn: (s) => s.turn,
  over: (s) => s.phase === 'over',
  view: (s, seat) => ohShtView(s, seat as Seat),
  // Between hands nobody decides anything: the next is dealt at once.
  apply: (s, a) => {
    let t = applyAction(s, a);
    while (t.phase === 'handOver') t = applyAction(t, { type: 'next' });
    return t;
  },
  result: (s) => ohShtResult(s.score),
  record: (a) => a,
};

function agent(id: string, about: string, a: OhShtAgent, fingerprintPairs?: number, frozen = true): LeagueAgent<OhShtState, OhShtView, Action> {
  return { id, about, frozen, privileged: false, fingerprintPairs, act: ({ view, rng }) => a.act(view, rng) };
}

/** Hard as a 4× slower phone plays it at Normal: each bid and card in the time the app gives it (onBeat.ts). */
function ohShtOnBeat(): OhShtAgent {
  const pick = onPhoneBeat<OhShtView, OhShtAgent>((thinkMs) => ohShtPlayer('beat@1', { ...OH_SHT.presets.hard!, thinkMs }), (view) => (view.phase === 'bid' ? 'bid' : 'play'));
  return { name: 'beat@1', act: (view, rng) => pick(view).act(view, rng), assess: (view, rng) => pick(view).assess(view, rng) };
}

export const ohShtLeague: League = {
  game: ohShtGame,
  agents: Object.fromEntries(
    [
      agent('random@1', 'Bare-Random-1: bids and plays at random, within the rules.', ohShtAgentFor('random')),
      agent('chart@1', "The app's Chart: bids by the count, plays by the policy (win cheap while it needs tricks, duck once it has them).", ohShtAgentFor('chart')),
      // The app's three levels, the shared engine at its presets (ohSht/knobs.ts), frozen: a change ships as a new version.
      agent('easy@1', 'Easy on the shared engine: bids by the count, 2 deals a card played out by the policy, the table forgotten, slips.', ohShtPlayer('easy@1', OH_SHT.presets.easy!), 2),
      agent('medium@1', 'Medium on the shared engine: 12 deals a bid and 8 a card, each played out by the policy, the table read, the odd slip.', ohShtPlayer('medium@1', OH_SHT.presets.medium!), 2),
      agent('hard@1', 'Hard on the shared engine: 48 deals a bid and 32 a card, each played out by the policy, the table read.', ohShtPlayer('hard@1', OH_SHT.presets.hard!), 1),
      // Hard as a 4× slower phone plays it, at Normal (beat.ts). Clocked, so never frozen.
      agent('beat@1', "hard@1 on the app's clock: each decision in the time the app gives it at Normal (onBeat.ts), on a phone 4× slower than here.", ohShtOnBeat(), undefined, false),
    ].map((a) => [a.id, a]),
  ),
};
