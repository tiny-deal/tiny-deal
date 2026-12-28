// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Playing the league's games: one duplicate pair at a time, pure and
 * reproducible. A pair is one deal played twice with the agents swapped,
 * so each sits once in each seat with each hand: what the cards gave one
 * game, they gave the other side in the next, and most of the luck cancels.
 */
import { mulberry32 } from '../engine/rng';
import { probed } from '../ai/probe';
import type { AnyAgent, AnyGame, GameLog, League, Matchup, PairResult } from './types';

/** A well-mixed 32-bit hash of a few integers (for seeds). */
export function mix(...xs: number[]): number {
  let h = 0x811c9dc5;
  for (const x of xs) {
    h = Math.imul(h ^ (x >>> 0), 0x01000193) >>> 0;
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0;
    h = (h ^ (h >>> 13)) >>> 0;
  }
  return h >>> 0;
}

/** The deal behind pair `i` of a league run. Every matchup in a run plays the same deals. */
export const dealSeed = (leagueSeed: number, i: number) => mix(leagueSeed, i);

const MOVE_GUARD = 2000;

/**
 * Which deals keep each decision's evaluation in the Vault (docs/lab-dashboard.md): one in `every`, chosen by a
 * hash of the deal's seed alone. So the sample is fixed before play, blind to the engines and to how the game
 * goes, and the same deals in every matchup of a run: each pairing is evaluated on identical cards.
 */
export const EVAL_SALT = 0x5eed_e7a1;
export const evaluated = (seed: number, every: number) => every > 0 && mix(seed, EVAL_SALT) % every === 0;

/** One game: `seated[s]` plays seat `s`. Returns the result, and the log if asked (with each decision's evaluation if `evals`). */
export function playGame(game: AnyGame, seated: readonly AnyAgent[], seed: number, gameNo: number, log: boolean, evals = false) {
  let s = game.deal(seed);
  const rngs = seated.map((_, seat) => mulberry32(mix(seed, gameNo, seat)));
  const actions: GameLog['actions'] = [];
  const t0 = performance.now();
  for (let n = 0; !game.over(s); n++) {
    if (n > MOVE_GUARD) throw new Error(`${game.key}: game ${seed}/${gameNo} never ended`);
    const seat = game.turn(s);
    const agent = seated[seat]!;
    const input = { view: game.view(s, seat), state: agent.privileged ? s : null, seat, rng: rngs[seat]! };
    const t = performance.now();
    const { result: a, evaluation } = evals ? probed(() => agent.act(input)) : { result: agent.act(input), evaluation: null };
    if (log) actions.push({ seat, action: game.record(a), by: agent.id, ms: Math.round((performance.now() - t) * 10) / 10, ...(evaluation ? { eval: evaluation } : {}) });
    s = game.apply(s, a);
  }
  const result = game.result(s);
  const entry: GameLog | undefined = log
    ? { id: `league-${seed}-${gameNo}`, game: game.key, seed, seats: seated.map((x) => ({ kind: 'ai', agent: x.id })), actions, result, ms: Math.round(performance.now() - t0), ...(evals ? { evals: true } : {}) }
    : undefined;
  return { result, log: entry };
}

/**
 * Pair `i` of matchup `m`: `a` at seat 0 then at seat 1, on the same deal. In a game of two teams (four seats,
 * partners across: Euchre) a team is one agent in both its seats, `a` taking the even seats first and the odd
 * ones second, so each side holds each set of hands once.
 */
export function playPair(league: League, matchups: readonly Matchup[], m: number, i: number, leagueSeed: number, log = false, evalsEvery = 0): PairResult {
  const { game, agents } = league;
  if (game.seats === 3 || game.seats === 5) return playSet(league, matchups, m, i, leagueSeed, log, evalsEvery);
  if (game.seats !== 2 && game.seats !== 4) throw new Error('the league plays two seats, three, five, or two teams of two');
  const { a, b } = matchups[m]!;
  const A = agents[a];
  const B = agents[b];
  if (!A || !B) throw new Error(`no such agent: ${!A ? a : b} (the roster: ${Object.keys(agents).join(', ')})`);
  const seed = dealSeed(leagueSeed, i);
  const t0 = performance.now();
  const evals = log && evaluated(seed, evalsEvery);
  const seating = (first: AnyAgent, second: AnyAgent) => Array.from({ length: game.seats }, (_, s) => (s % 2 === 0 ? first : second));
  const one = playGame(game, seating(A, B), seed, 0, log, evals);
  const two = playGame(game, seating(B, A), seed, 1, log, evals);
  // Where each game sits in the run: its matchup, its pair, which of the pair.
  if (log) [one.log!, two.log!].forEach((g, k) => Object.assign(g, { matchup: m, pair: i, gameNo: k }));
  return {
    m,
    i,
    seed,
    points: [one.result.points[0]!, two.result.points[1]!],
    margins: [one.result.margin[0]!, two.result.margin[1]!],
    ms: performance.now() - t0,
    ...(log ? { logs: [one.log!, two.log!] } : {}),
  };
}

/**
 * A game of individual seats' duplicate unit, three seats (Ninety-Nine, docs/notebook.md entry 152) or five (Oh Sh*t):
 * the same deal in 2n seatings, `a` alone against n − 1 `b`s in each seat, then `b` alone against n − 1 `a`s in each,
 * so each agent holds every hand from every seat. Kept in a pair's shape: the first number is `a` alone (its seat's
 * points, the mean over the n; fair is 1/n), the second `a` in the crowd (its n − 1 seats' points together, the mean
 * over n; fair is (n − 1)/n). Their mean, which the statistics read, is ½ between equals. Margins likewise, each `a`
 * seat's own.
 */
function playSet(league: League, matchups: readonly Matchup[], m: number, i: number, leagueSeed: number, log: boolean, evalsEvery: number): PairResult {
  const { game, agents } = league;
  const { a, b } = matchups[m]!;
  const A = agents[a];
  const B = agents[b];
  if (!A || !B) throw new Error(`no such agent: ${!A ? a : b} (the roster: ${Object.keys(agents).join(', ')})`);
  const seed = dealSeed(leagueSeed, i);
  const t0 = performance.now();
  const evals = log && evaluated(seed, evalsEvery);
  const games: ReturnType<typeof playGame>[] = [];
  const n = game.seats;
  const seats = Array.from({ length: n }, (_, s) => s);
  const half = (lone: AnyAgent, rest: AnyAgent, mine: (seat: number, odd: number) => boolean) => {
    let points = 0;
    let margin = 0;
    for (let odd = 0; odd < n; odd++) {
      const seated = seats.map((s) => (s === odd ? lone : rest));
      const g = playGame(game, seated, seed, games.length, log, evals);
      games.push(g);
      const ours = seats.filter((s) => mine(s, odd));
      points += ours.reduce((t, s) => t + g.result.points[s]!, 0);
      margin += ours.reduce((t, s) => t + g.result.margin[s]!, 0) / ours.length;
    }
    return { points: points / n, margin: margin / n };
  };
  const alone = half(A, B, (s, odd) => s === odd);
  const paired = half(B, A, (s, odd) => s !== odd);
  if (log) games.forEach((g, k) => Object.assign(g.log!, { matchup: m, pair: i, gameNo: k }));
  return {
    m,
    i,
    seed,
    points: [alone.points, paired.points],
    margins: [alone.margin, paired.margin],
    ms: performance.now() - t0,
    ...(log ? { logs: games.map((g) => g.log!) } : {}),
  };
}
