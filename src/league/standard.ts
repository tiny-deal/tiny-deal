// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A new game's league, whole, from its AI (src/ai/<game>/index.ts): random and the app's three levels, frozen at their
 * presets. In roster.ts, a game ready for its ladder is one line: `spades: standardLeague(spades),`. Then its agents'
 * fingerprints (`npm run league -- fingerprint --game spades`) go in fingerprints.json, and it is rated (docs/league.md). A game that grows more engines writes its own file, as
 * the older ones have.
 */
import { levelPlayer, randomPlayer, type AnyGameAi, type Player } from '../ai/engine/gameAi';
import { gameEntry } from '../rooms/protocol';
import { entryToDeal, type RuleSettings } from '../engine/houseRules';
import type { League, LeagueAgent, LeagueGame } from './types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyPlayer = Player<any, any>;

/** A game is a whole match. A seat's points are the share of it won; its margin its score less the others', turned round where low wins. */
function leagueGame(ai: AnyGameAi, rules?: RuleSettings): LeagueGame<any, any, any> {
  const { spec, key } = ai;
  const entry = rules && spec.house ? entryToDeal(spec.house, rules) : null;
  const sign = gameEntry(key).low ? -1 : 1;
  return {
    key,
    seats: spec.seats,
    deal: (seed) => {
      const s = spec.newGame(seed, seed % spec.seats);
      return entry ? spec.apply(s, entry) : s;
    },
    turn: (s) => s.turn,
    over: (s) => s.phase === 'over',
    view: ai.view,
    // Between hands nobody decides anything: the next is dealt at once.
    apply: (s, a) => {
      let t = spec.apply(s, a);
      while (t.phase === 'handOver') t = spec.apply(t, { type: 'next' });
      return t;
    },
    result: (s) => {
      const score = spec.scores(s);
      const won = spec.winners(s);
      // At an even table an agent holds every other seat (play.ts), so a seat's result is its side's, partners or not.
      const side = (seat: number) => score.flatMap((_, t) => (t === seat || (spec.seats % 2 === 0 && t % 2 === seat % 2) ? [t] : []));
      const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
      return {
        points: score.map((_, seat) => side(seat).filter((t) => won.includes(t)).length / won.length),
        margin: score.map((_, seat) => sign * (mean(side(seat).map((t) => score[t]!)) - mean(score.filter((_, t) => !side(seat).includes(t))))),
      };
    },
    record: (a) => a,
  };
}

export const agent = (id: string, about: string, p: AnyPlayer, fingerprintPairs?: number): LeagueAgent<any, any, any> => ({ id, about, frozen: true, privileged: false, fingerprintPairs, act: ({ view, rng }) => p.act(view, rng) });

/** `rules`: play it as a table deals it now, by its newest rules and these choices. Left out, by version 1's, which is what the older ladders are frozen on. */
export function standardLeague(ai: AnyGameAi, rules?: RuleSettings): League {
  const agents = [
    agent('random@1', 'Any legal action, at random.', randomPlayer(ai)),
    agent('easy@1', 'Easy: the shared engine at its preset.', levelPlayer(ai, 'easy'), 2),
    agent('medium@1', 'Medium: the shared engine at its preset.', levelPlayer(ai, 'medium'), 2),
    agent('hard@1', 'Hard: the shared engine at its preset.', levelPlayer(ai, 'hard'), 1),
  ];
  return { game: leagueGame(ai, rules), agents: Object.fromEntries(agents.map((a) => [a.id, a])) };
}
