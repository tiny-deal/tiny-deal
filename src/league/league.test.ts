// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFile } from 'node:child_process';
import { beforeEach, describe, expect, it } from 'vitest';
import { mulberry32 } from '../engine/rng';
import { fingerprintOf } from './fingerprint';
import committed from './fingerprints.json';
import { oracleView, twinOf } from './oracles';
import { dealSeed, playPair } from './play';
import { LEAGUES } from './roster';
import { runHere, units, type Run } from './run';
import { bradleyTerry, eloOf, matchStats, pairedStats, ratings, scoreOf, Sprt } from './stats';
import type { League, LeagueAgent } from './types';
import { whistGame, whistLeague } from './whist';

describe('the league: duplicate pairs', () => {
  it('plays each pair as one deal twice, the agents swapping seats', () => {
    const r = playPair(whistLeague, [{ a: 'hard@1', b: 'chart@1' }], 0, 3, 42, true);
    const [one, two] = r.logs!;
    expect(one!.seed).toBe(two!.seed);
    expect(one!.seed).toBe(dealSeed(42, 3));
    expect(one!.seats.map((s) => s.agent)).toEqual(['hard@1', 'chart@1']);
    expect(two!.seats.map((s) => s.agent)).toEqual(['chart@1', 'hard@1']);
    // The same seat is dealt the same thirteen cards in both games.
    expect(whistGame.deal(one!.seed).hands).toEqual(whistGame.deal(two!.seed).hands);
    // Every move is the agent's in that seat.
    for (const g of [one!, two!]) for (const a of g.actions) expect(a.by).toBe(g.seats[a.seat]!.agent);
    // The scores are the first-named agent's, from whichever seat it sat in.
    expect(r.points).toEqual([one!.result.points[0], two!.result.points[1]]);
  });

  it('is reproducible from its seed, whatever order the pairs are played in', () => {
    const run: Run = { game: 'german-whist', matchups: [{ a: 'medium@1', b: 'easy@1' }, { a: 'chart@1', b: 'random@1' }], pairs: 8, seed: 7, log: false };
    const strip = (rs: ReturnType<typeof runHere>) => rs.map(({ ms: _, ...x }) => x);
    const forward = strip(runHere(run));
    const backward = strip(runHere(run, [...units(run)].reverse()));
    expect(backward).toEqual(forward);
    expect(strip(runHere({ ...run, seed: 8 }))).not.toEqual(forward);
  });

  it('hands the whole state only to a privileged agent', () => {
    const seen: (boolean | null)[] = [];
    const spy = (id: string, privileged: boolean): LeagueAgent<unknown, unknown, unknown> => ({
      id,
      about: 'a test agent',
      frozen: false,
      privileged,
      act: (input) => {
        seen.push(privileged ? input.state !== null : input.state === null);
        return whistLeague.agents['random@1']!.act(input);
      },
    });
    const league: League = { game: whistGame, agents: { 'fair@0': spy('fair@0', false), 'oracle@0': spy('oracle@0', true) } };
    playPair(league, [{ a: 'fair@0', b: 'oracle@0' }], 0, 0, 1);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });

  it('finds an agent level with itself, and Hard above Random', () => {
    const run: Run = {
      game: 'german-whist',
      matchups: [{ a: 'medium@1', b: 'medium@1' }, { a: 'hard@1', b: 'random@1' }],
      pairs: 24,
      seed: 3,
      log: false,
    };
    const rs = runHere(run);
    // A deterministic agent against itself mirrors exactly on duplicate deals: every pair splits, with no spread at all.
    const mirror = matchStats(rs.filter((r) => r.m === 0));
    expect(mirror.score).toBe(0.5);
    expect(mirror.split).toBe(1);
    expect(mirror.verdict).toBe('unresolved');
    expect(matchStats(rs.filter((r) => r.m === 1)).verdict).toBe('a');
    // One that rolls dice does not mirror, but stays level within its interval (at enough pairs: at a few dozen,
    // one seed in twenty separates two copies of one agent by chance, as a 95% interval should).
    const dice = matchStats(runHere({ game: 'german-whist', matchups: [{ a: 'easy@1', b: 'easy@1' }], pairs: 400, seed: 3, log: false }));
    expect(dice.split).toBeLessThan(1);
    expect(dice.verdict).toBe('unresolved');
  }, 30_000);
});

describe('the league: statistics', () => {
  it('measures a match by its pairs', () => {
    // 3 pairs won outright, 1 lost outright, 4 split: 5/8 of the points.
    const pairs = [...Array(3).fill([1, 1]), [0, 0], ...Array(4).fill([1, 0])].map((p) => ({ points: p as number[], margins: [1, -1] }));
    const s = matchStats(pairs);
    expect(s.pairs).toBe(8);
    expect(s.score).toBeCloseTo(0.625);
    expect(s.split).toBeCloseTo(0.5);
    expect(s.ci[0]).toBeLessThan(0.625);
    expect(s.ci[1]).toBeGreaterThan(0.625);
    expect(s.margin).toBeCloseTo(0);
  });

  it('compares two runs deal by deal, matched by seed', () => {
    const base = [1, 2, 3, 4].map((seed) => ({ seed, points: [1, 0], margins: [1, -1] }));
    // The second run wins one more game on deals 1 and 2, and loses one more on deal 4; deal 9 is not in the base.
    const next = [
      { seed: 1, points: [1, 1], margins: [1, 1] },
      { seed: 2, points: [1, 1], margins: [1, 1] },
      { seed: 3, points: [1, 0], margins: [1, -1] },
      { seed: 4, points: [0, 0], margins: [-1, -1] },
      { seed: 9, points: [1, 1], margins: [1, 1] },
    ];
    const p = pairedStats(base, next);
    expect(p.deals).toBe(4);
    expect(p.changed).toBe(3);
    expect(p.diff).toBeCloseTo((0.5 + 0.5 + 0 - 0.5) / 4);
    expect(p.verdict).toBe('unresolved');
  });

  it('stops a sequential test as soon as the evidence is strong enough, and not before', () => {
    const rng = mulberry32(11);
    // Pairs scoring 0, ½ or 1 around a true mean, as duplicate pairs do.
    const pair = (mean: number) => {
      const x = rng();
      return x < mean - 0.25 ? 1 : x < mean + 0.25 ? 0.5 : 0;
    };
    const verdicts = (elo: number, trials: number) => {
      let h1 = 0;
      let pairs = 0;
      for (let k = 0; k < trials; k++) {
        const t = new Sprt(scoreOf(0), scoreOf(30));
        let s;
        do s = t.push(pair(scoreOf(elo)));
        while (s.verdict === 'continue');
        if (s.verdict === 'h1') h1++;
        pairs += s.n;
      }
      return { h1: h1 / trials, pairs: pairs / trials };
    };
    // Its error rates are the ones asked for (5% each way), and a clear difference is settled in far fewer pairs.
    expect(verdicts(0, 400).h1).toBeLessThan(0.1);
    const clear = verdicts(80, 400);
    expect(clear.h1).toBeGreaterThan(0.95);
    expect(clear.pairs).toBeLessThan(150);
    const early = new Sprt(0.5, 0.6);
    for (let n = 0; n < 29; n++) expect(early.push(1).verdict).toBe('continue');
    expect(early.push(1).verdict).toBe('h1');
  });

  it('puts scores on the Elo scale', () => {
    expect(scoreOf(eloOf(0.7))).toBeCloseTo(0.7);
    expect(eloOf(0.5)).toBeCloseTo(0);
    expect(eloOf(0.75)).toBeCloseTo(190.85, 1);
    expect(eloOf(1)).toBeLessThan(2000);
  });

  it('recovers known strengths from games', () => {
    // Three agents 0, 200 and 400 Elo apart, many games each way, played as expected.
    const truth = [0, 200, 400];
    const expect3 = (i: number, j: number) => 1 / (1 + 10 ** ((truth[j]! - truth[i]!) / 400));
    const meetings = [
      [0, 1],
      [0, 2],
      [1, 2],
    ].map(([a, b]) => {
      const p = expect3(a!, b!);
      const n = 4000;
      const won = Math.round(p * n);
      return { a: a!, b: b!, pairs: Array.from({ length: n / 2 }, (_, k) => [k * 2 < won ? 1 : 0, k * 2 + 1 < won ? 1 : 0]) };
    });
    const r = bradleyTerry(3, meetings);
    expect(r[1]! - r[0]!).toBeCloseTo(200, -1);
    expect(r[2]! - r[0]!).toBeCloseTo(400, -1);
    const rated = ratings(3, meetings, 0, 1000, 50);
    expect(rated[0]!.rating).toBe(1000);
    expect(rated[2]!.range[0]).toBeLessThan(rated[2]!.rating);
    expect(rated[2]!.range[1]).toBeGreaterThan(rated[2]!.rating);
  });
});

const fingerprintElsewhere = (game: string, id: string) =>
  new Promise<string>((done, fail) =>
    execFile('node_modules/.bin/tsx', ['src/cli/fingerprintOne.ts', game, id], { maxBuffer: 1 << 20 }, (err, out) => (err ? fail(err) : done(out.trim()))),
  );

// A test an agent, and a turn of the event loop before each: the slow ones (MOISMCTS, near 20 s each) run back to
// back would otherwise keep the worker from answering the runner for over its 60 s timeout.
describe('the league: frozen agents play exactly as they did when frozen (change one, and it must ship as a new version)', () => {
  beforeEach(() => new Promise<void>((done) => setImmediate(done)));
  for (const [game, league] of Object.entries(LEAGUES))
    for (const a of Object.values(league.agents).filter((x) => x.frozen))
      it(`${game}: ${a.id}`, async () => {
        const want = (committed as Record<string, Record<string, string>>)[game]?.[a.id];
        // An agent slower than the runner's own 60 s heartbeat plays in a child process, so this worker can still answer it.
        if ((a.fingerprintMs ?? 0) > 60_000) expect(await fingerprintElsewhere(game, a.id)).toEqual(want);
        else expect(fingerprintOf(league, a.id)).toEqual(want);
      }, a.fingerprintMs ?? 60_000);
});

describe('the league: oracles', () => {
  // A building position some way in, with consolation cards drawn by both sides.
  const midBuild = () => {
    const { game } = whistLeague;
    let s = game.deal(dealSeed(5, 0));
    const fair = whistLeague.agents['medium@1']!;
    const rng = () => 0.5;
    for (let n = 0; n < 16; n++) s = game.apply(s, fair.act({ view: game.view(s, game.turn(s)), state: null, seat: game.turn(s), rng }));
    return s as ReturnType<typeof whistGame.deal>;
  };

  it('see more, in rising order, and nothing false', () => {
    const s = midBuild();
    expect(s.phase).toBe('build');
    const seat = s.turn;
    const theirs = new Set(s.hands[1 - seat]!);
    const fair = whistGame.view(s, seat);
    const views = Object.fromEntries((['consolation', 'stock', 'hand', 'all'] as const).map((k) => [k, oracleView(s, seat, k)]));
    // Everything any oracle claims the opponent holds, they hold.
    for (const v of Object.values(views)) for (const c of v.opponentKnown) expect(theirs.has(c)).toBe(true);
    // The consolation oracle knows each card the opponent drew face down, and still holds.
    const drawn = s.tricks.filter((t) => t.faceDown !== undefined && t.winner === seat && theirs.has(t.faceDown)).map((t) => t.faceDown!);
    expect(drawn.length).toBeGreaterThan(0);
    for (const c of drawn) {
      expect(fair.opponentKnown).not.toContain(c);
      expect(views.consolation!.opponentKnown).toContain(c);
    }
    // The hand oracle knows the whole hand; the stock oracle knows the next draw and that the stock's cards are not in it.
    expect([...views.hand!.opponentKnown].sort()).toEqual([...s.hands[1 - seat]!].sort());
    expect(views.stock!.stockOrder).toEqual(s.stock);
    for (const c of s.stock) expect(views.stock!.unseen).not.toContain(c);
    expect(fair.stockOrder).toBeUndefined();
    // Seeing everything leaves nothing unseen.
    expect(views.all!.unseen).toEqual([]);
    // Each sees no less than the fair view.
    for (const v of Object.values(views)) expect(v.unseen.length).toBeLessThanOrEqual(fair.unseen.length);
  });

  it('are privileged, and each names its fair twin', () => {
    const oracles = Object.values(whistLeague.agents).filter((a) => a.privileged);
    expect(oracles.length).toBeGreaterThanOrEqual(8);
    for (const o of oracles) expect(whistLeague.agents[twinOf(o.id)!]?.privileged).toBe(false);
    expect(twinOf('hard@1')).toBeNull();
  });
});
