// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The evaluation lab (docs/notebook.md, entries 68–69): how well static
 * evaluations predict who wins, where the truth is known exactly.
 *
 *   npm run eval-lab -- stage1 [--n 10000] [--seed 1] [--pilot a.jsonl,b.jsonl]
 *
 * Stage 1 is the end of the building phase: both hands fixed and known, the
 * solver's verdict the truth. Three populations: endgames reached by fast,
 * varied players; Hard's own, replayed from the pilot's games; and
 * hands dealt at random (13 each, a random trump and leader).
 */
import { readFileSync } from 'node:fs';
import { fit, readable, score, type Model } from '../ai/eval/logistic';
import { COUNT_WEIGHTS, countChance, countLogOdds, type Weights } from '../ai/eval/model';
import { contextPrice, faceFeatures, features, leadOnly, priceSum, richFeatures, trumpCount, winnerCount, type Evaluator, type Table } from '../ai/eval/static';
import { EndSearch } from '../ai/endSearch';
import { FastSolver } from '../ai/fastSolver';
import { heuristicChoice } from '../ai/heuristic';
import { cardValue, solvedValue, spsaValue } from '../ai/knowledge';
import { FULL_DECK, SUITS, type Card } from '../engine/cards';
import { legalPlays, newGame, playCard, viewFor, type GameState, type PlayerId } from '../engine/germanWhist';
import { mulberry32, shuffle, type Rng } from '../engine/rng';
import { dealSeed, mix } from '../league/play';
import { whistLeague } from '../league/whist';

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : fallback;
}

interface Labelled {
  t: Table;
  /** Scoring tricks seat 0 takes under perfect play by both. */
  tricks: number;
}

const FAST = ['random@1', 'easy@1', 'chart@1', 'medium@1', 'medium@1+spsa'];

/** The table at the end of `s`'s building phase. */
const tableOf = (s: GameState): Table => ({ hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: s.leader });

function solve(t: Table): number {
  const leaderTricks = new FastSolver(t.trump, 5_000_000).solve(t.hands, t.leader);
  if (leaderTricks === null) throw new Error('solver over budget');
  return t.leader === 0 ? leaderTricks : 13 - leaderTricks;
}

/** Build a deal out with players drawn per seat from `ids`; the table once the stock is gone. */
function playedOut(seed: number, ids: readonly string[], rng: Rng): Table {
  const seats = [0, 1].map(() => whistLeague.agents[ids[Math.floor(rng() * ids.length)]!]!);
  const rngs = [mulberry32(mix(seed, 1)), mulberry32(mix(seed, 2))];
  let s = newGame(seed, (seed & 1) as PlayerId);
  while (s.phase === 'build') s = playCard(s, seats[s.turn]!.act({ view: viewFor(s, s.turn), state: null, seat: s.turn, rng: rngs[s.turn]! }) as Card);
  return tableOf(s);
}

function randomTable(rng: Rng): Table {
  const deck = shuffle(FULL_DECK, rng);
  return { hands: [deck.slice(0, 13), deck.slice(13, 26)], trump: SUITS[Math.floor(rng() * 4)]!, leader: (rng() < 0.5 ? 0 : 1) as PlayerId };
}

function pilotTables(files: readonly string[]): Table[] {
  const out: Table[] = [];
  for (const f of files)
    for (const line of readFileSync(f, 'utf8').trim().split('\n')) {
      const g = JSON.parse(line) as { seed: number; moves: string };
      let s = newGame(g.seed, 0);
      for (const c of g.moves.match(/../g)!.slice(0, 26)) s = playCard(s, c as Card);
      out.push(tableOf(s));
    }
  return out;
}

/** Accuracy (ties count half), the same on close deals (7–6 either way), and the correlation with the solved tricks. */
function grade(scores: readonly number[], data: readonly Labelled[]) {
  let right = 0;
  let closeRight = 0;
  let close = 0;
  for (let i = 0; i < data.length; i++) {
    const won = data[i]!.tricks >= 7;
    const r = scores[i]! === 0 ? 0.5 : scores[i]! > 0 === won ? 1 : 0;
    right += r;
    if (data[i]!.tricks === 6 || data[i]!.tricks === 7) {
      close++;
      closeRight += r;
    }
  }
  const n = data.length;
  const ms = scores.reduce((a, b) => a + b, 0) / n;
  const mt = data.reduce((a, d) => a + d.tricks, 0) / n;
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < n; i++) {
    sxy += (scores[i]! - ms) * (data[i]!.tricks - mt);
    sxx += (scores[i]! - ms) ** 2;
    syy += (data[i]!.tricks - mt) ** 2;
  }
  return { acc: right / n, close: closeRight / Math.max(1, close), closeN: close, r: sxx > 0 ? sxy / Math.sqrt(sxx * syy) : 0 };
}

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

function stage1(): void {
  const n = Number(arg('n', '10000'));
  const seed = Number(arg('seed', '1'));
  const rng = mulberry32(seed);
  const t0 = performance.now();
  const label = (ts: Table[]): Labelled[] => ts.map((t) => ({ t, tricks: solve(t) }));
  const pops: Record<string, Labelled[]> = {
    'real (fast, varied players)': label(Array.from({ length: n }, (_, i) => playedOut(dealSeed(seed, i), FAST, rng))),
    'random deals': label(Array.from({ length: n }, () => randomTable(rng))),
  };
  const pilot = arg('pilot', '');
  if (pilot) pops["Hard's (pilot games)"] = label(pilotTables(pilot.split(',')));
  console.error(`positions solved in ${((performance.now() - t0) / 1000).toFixed(0)} s`);

  const fixed: [string, Evaluator][] = [
    ['who leads', leadOnly],
    ['trump count', trumpCount],
    ["price sum, Medium's table", priceSum(cardValue)],
    ['price sum, SPSA table', priceSum(spsaValue)],
    ['price sum, solved-value table', priceSum(solvedValue)],
    ['context price (hand-set)', contextPrice],
    ['winner count', winnerCount],
  ];
  // Fitted on the even positions of a population, scored on its odd ones.
  type Rows = (t: Table) => Record<string, number>;
  const ctx: Rows = (t) => {
    const f = features(t, 0);
    return Object.fromEntries(Object.entries(f).filter(([k]) => k === 'lead' || /^(trump|side)\d$/.test(k)));
  };
  const fitted: [string, Rows][] = [
    ['fitted face-rank prices (26 cells)', (t) => faceFeatures(t, 0)],
    ['fitted context prices (trump/side × higher against)', ctx],
    ['fitted context prices + trump length, voids, longest suit', (t) => features(t, 0)],
  ];
  const models: Record<string, Record<string, Model>> = {};
  for (const [pop, data] of Object.entries(pops)) {
    const train = data.filter((_, i) => i % 2 === 0);
    const test = data.filter((_, i) => i % 2 === 1);
    const won = (d: Labelled) => (d.tricks >= 7 ? 1 : 0);
    console.log(`\n### ${pop}: ${data.length} positions; seat 0 wins ${pct(data.filter((d) => d.tricks >= 7).length / data.length)}; close (7–6) ${pct(data.filter((d) => d.tricks === 6 || d.tricks === 7).length / data.length)}\n`);
    console.log('| evaluator | predicts the winner | on close deals | correlation with tricks |');
    console.log('|---|---|---|---|');
    for (const [name, e] of fixed) {
      const g = grade(test.map((d) => e(d.t, 0)), test);
      console.log(`| ${name} | ${pct(g.acc)} | ${pct(g.close)} | ${g.r.toFixed(2)} |`);
    }
    models[pop] = {};
    for (const [name, rows] of fitted) {
      const m = fit(train.map((d) => rows(d.t)), train.map(won));
      models[pop]![name] = m;
      const g = grade(test.map((d) => score(m, rows(d.t))), test);
      console.log(`| ${name} | ${pct(g.acc)} | ${pct(g.close)} | ${g.r.toFixed(2)} |`);
    }
  }
  // Transfer: fitted on random deals, scored on real endgames, and the other way.
  const full = fitted[2]!;
  for (const [from, to] of [['random deals', 'real (fast, varied players)'], ['real (fast, varied players)', 'random deals'], ['real (fast, varied players)', "Hard's (pilot games)"]] as const) {
    if (!pops[to] || !models[from]) continue;
    const test = pops[to]!.filter((_, i) => i % 2 === 1 || to === "Hard's (pilot games)");
    const g = grade(test.map((d) => score(models[from]![full[0]]!, full[1](d.t))), test);
    console.log(`\ntransfer, ${full[0]}: fitted on ${from}, scored on ${to}: ${pct(g.acc)} (close ${pct(g.close)})`);
  }
  console.log('\nweights (per unit), fitted context + extras, real endgames:');
  console.log(JSON.stringify(Object.fromEntries(Object.entries(readable(models['real (fast, varied players)']![full[0]]!)).map(([k, v]) => [k, Number(v.toFixed(3))]))));
}

/**
 * Stage 2: `depth` building tricks before the end, everything known. The
 * truth is the exact end search (can the side to move force a won scoring
 * phase?); the static evaluators see both hands with the stock as live
 * cards; the playout evaluator lets Medium play the rest of the building
 * phase for both sides, then solves. One JSON line per position.
 */
function stage2(): void {
  const depth = Number(arg('depth', '1'));
  const n = Number(arg('n', '100'));
  const seed = Number(arg('seed', '1'));
  const [j, k] = arg('shard', '1/1').split('/').map(Number) as [number, number];
  for (let i = j - 1; i < n; i += k) {
    const s0 = dealSeed(mix(seed, depth), i);
    const rng = mulberry32(s0);
    const seats = [0, 1].map(() => whistLeague.agents[FAST[Math.floor(rng() * FAST.length)]!]!);
    const rngs = [mulberry32(mix(s0, 1)), mulberry32(mix(s0, 2))];
    let s = newGame(s0, (s0 & 1) as PlayerId);
    while (!(s.stock.length === 2 * depth && s.trick.length === 0)) s = playCard(s, seats[s.turn]!.act({ view: viewFor(s, s.turn), state: null, seat: s.turn, rng: rngs[s.turn]! }) as Card);
    const me = s.turn;
    const t0 = performance.now();
    const search = new EndSearch(me, 2_000_000);
    const verdicts = [...new Set(legalPlays(s, me))].map((c) => search.forces(s, c));
    const truth = verdicts.some((v) => v === true) ? 1 : verdicts.every((v) => v === false) ? 0 : null;
    const ms = Math.round(performance.now() - t0);
    let p = s;
    while (p.phase === 'build') p = playCard(p, heuristicChoice(viewFor(p, p.turn)));
    const playout = solve(tableOf(p));
    const playoutWins = (me === 0 ? playout : 13 - playout) >= 7 ? 1 : 0;
    const t: Table = { hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: me, others: s.stock };
    console.log(JSON.stringify({ depth, i, me, truth, ms, playoutWins, table: t }));
  }
}

/** Grade stage 2's lines: each evaluator against the end search's truth, by depth; the fitted model from a fresh stage-1 sample. */
function grade2(): void {
  const files = process.argv.slice(3).filter((a) => !a.startsWith('--'));
  const rows = files.flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { depth: number; me: PlayerId; truth: 0 | 1 | null; ms: number; playoutWins: number; table: Table }));
  const rng = mulberry32(99);
  const endgames = Array.from({ length: 6000 }, (_, i) => playedOut(dealSeed(98, i), FAST, rng)).map((t) => ({ t, tricks: solve(t) }));
  const m = fit(endgames.map((d) => features(d.t, 0)), endgames.map((d) => (d.tricks >= 7 ? 1 : 0)));
  const evals: [string, (t: Table, me: PlayerId) => number][] = [
    ['who leads', leadOnly],
    ['trump count', trumpCount],
    ["price sum, Medium's table", priceSum(cardValue)],
    ['price sum, solved-value table', priceSum(solvedValue)],
    ['context price (hand-set)', contextPrice],
    ['fitted context + extras (fitted at the end of building)', (t, me) => score(m, features(t, me))],
  ];
  const depths = [...new Set(rows.map((r) => r.depth))].sort((a, b) => a - b);
  console.log(`| evaluator | ${depths.map((d) => `${d} trick${d > 1 ? 's' : ''} out`).join(' | ')} |`);
  console.log(`|---|${depths.map(() => '---').join('|')}|`);
  const known = (d: number) => rows.filter((r) => r.depth === d && r.truth !== null);
  console.log(`| positions (unknown) | ${depths.map((d) => `${known(d).length} (${rows.filter((r) => r.depth === d && r.truth === null).length})`).join(' | ')} |`);
  console.log(`| side to move can force a win | ${depths.map((d) => pct(known(d).filter((r) => r.truth === 1).length / known(d).length)).join(' | ')} |`);
  for (const [name, e] of evals) {
    const cells = depths.map((d) => {
      const ks = known(d);
      const right = ks.reduce((a, r) => {
        const v = e(r.table, r.me);
        return a + (v === 0 ? 0.5 : (v > 0 ? 1 : 0) === r.truth ? 1 : 0);
      }, 0);
      return pct(right / ks.length);
    });
    console.log(`| ${name} | ${cells.join(' | ')} |`);
  }
  console.log(`| Medium plays it out, then the solver | ${depths.map((d) => pct(known(d).filter((r) => r.playoutWins === r.truth).length / known(d).length)).join(' | ')} |`);
  console.log(`| end search, median ms | ${depths.map((d) => { const ms = known(d).map((r) => r.ms).sort((a, b) => a - b); return String(ms[Math.floor(ms.length / 2)] ?? '-'); }).join(' | ')} |`);
}

/**
 * DAgger for the count (docs/notebook.md, entry 74): positions that `count`
 * itself reaches, in games against count, Hard v2 and the fast players,
 * labelled exactly: at the end of building by the solver, and one to four
 * tricks before it by the end search. One JSON line per position.
 */
const DAGGER_OPPONENTS = ['count', 'hard@2+settled', 'medium@1', 'hard@1', 'chart@1'];
function dagger(): void {
  const games = Number(arg('games', '100'));
  const seed = Number(arg('seed', '1'));
  const [j, k] = arg('shard', '1/1').split('/').map(Number) as [number, number];
  const player = arg('agent', 'count');
  for (let g = j - 1; g < games; g += k) {
    const s0 = dealSeed(mix(seed, 0xda), g);
    const mine = (g & 1) as PlayerId;
    const seats = mine === 0 ? [player, DAGGER_OPPONENTS[g % DAGGER_OPPONENTS.length]!] : [DAGGER_OPPONENTS[g % DAGGER_OPPONENTS.length]!, player];
    const agents = seats.map((id) => whistLeague.agents[id]!);
    const rngs = [mulberry32(mix(s0, 1)), mulberry32(mix(s0, 2))];
    let s = newGame(s0, (s0 & 1) as PlayerId);
    while (s.phase === 'build') {
      const tricksLeft = s.stock.length / 2;
      if (s.trick.length === 0 && tricksLeft >= 1 && tricksLeft <= 4) {
        const me = s.turn;
        const search = new EndSearch(me, 2_000_000);
        const verdicts = [...new Set(legalPlays(s, me))].map((c) => search.forces(s, c));
        const truth = verdicts.some((v) => v === true) ? 1 : verdicts.every((v) => v === false) ? 0 : null;
        if (truth !== null) console.log(JSON.stringify({ g, kind: 'mid', k: tricksLeft, opponent: seats[1 - mine], mover: me, moverWins: truth, table: { hands: [s.hands[0], s.hands[1]], trump: s.trump, leader: me, others: s.stock } }));
      }
      s = playCard(s, agents[s.turn]!.act({ view: viewFor(s, s.turn), state: null, seat: s.turn, rng: rngs[s.turn]! }) as Card);
    }
    const t = tableOf(s);
    const tricks0 = solve(t);
    console.log(JSON.stringify({ g, kind: 'end', k: 0, opponent: seats[1 - mine], mover: 0, moverWins: tricks0 >= 7 ? 1 : 0, countSeat: mine, table: t }));
  }
}

/**
 * Refit the count on dagger's positions plus fresh fast-player endgames, with the plain features and with the rich
 * ones (Entry 78); report every model on held-out games: accuracy, and the gap between the count's chance for
 * count's seat and the solver's verdict at the end of building, overall and by opponent.
 */
function refit(): void {
  const files = process.argv.slice(3).filter((a) => !a.startsWith('--') && a.endsWith('.jsonl'));
  type Row = { g: number; kind: string; k: number; opponent: string; mover: PlayerId; moverWins: number; table: Table; countSeat?: PlayerId };
  const rows = files.flatMap((f) => readFileSync(f, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as Row));
  const train = rows.filter((r) => r.g % 2 === 0);
  const test = rows.filter((r) => r.g % 2 === 1);
  const rng = mulberry32(11);
  const fast = Array.from({ length: Number(arg('fast', '20000')) }, (_, i) => playedOut(dealSeed(11, i), FAST, rng)).map((t) => ({ t, tricks0: solve(t) }));
  const fitWith = (feat: (t: Table, me: PlayerId) => Record<string, number>): Weights => {
    const all = [
      ...fast.flatMap(({ t, tricks0 }) => [0, 1].map((me) => ({ f: feat(t, me as PlayerId), won: (me === 0 ? tricks0 : 13 - tricks0) >= 7 ? 1 : 0 }))),
      ...train.flatMap((r) => [0, 1].map((me) => ({ f: feat(r.table, me as PlayerId), won: me === r.mover ? r.moverWins : 1 - r.moverWins }))),
    ];
    const m = fit(all.map((r) => r.f), all.map((r) => r.won), { epochs: 600 });
    return Object.fromEntries(m.names.map((n, j) => [n, Number((m.weights[j]! / m.scale[j]!).toFixed(4))]));
  };
  const accuracy = (weights: Weights, sel: (r: Row) => boolean) => {
    const rs = test.filter(sel);
    const right = rs.reduce((a, r) => a + ((countLogOdds(r.table, r.mover, weights) > 0 ? 1 : 0) === r.moverWins ? 1 : 0), 0);
    return pct(right / rs.length);
  };
  // The gap: on count's end-of-building positions, the count's mean chance for count's seat against the solver's.
  const gap = (weights: Weights, opponent?: string) => {
    const ends = test.filter((r) => r.kind === 'end' && r.countSeat !== undefined && (!opponent || r.opponent === opponent));
    const chance = ends.reduce((a, r) => a + countChance(r.table, r.countSeat!, weights), 0) / ends.length;
    const won = ends.reduce((a, r) => a + (r.countSeat === 0 ? r.moverWins : 1 - r.moverWins), 0) / ends.length;
    return `${pct(chance)} / ${pct(won)}`;
  };
  const models: [string, Weights][] = [['v1 (frozen)', COUNT_WEIGHTS], ['plain features, refitted', fitWith(features)], ['rich features', fitWith(richFeatures)]];
  const opponents = [...new Set(test.map((r) => r.opponent))].sort();
  console.log(`training: ${fast.length * 2} fast-player rows, ${train.length * 2} from count's games; held out: ${test.length} positions`);
  console.log(`\n| model | end of building | 1–4 tricks out | rated / solver, all | ${opponents.join(' | ')} |`);
  console.log(`|---|---|---|---|${opponents.map(() => '---').join('|')}|`);
  for (const [name, w] of models)
    console.log(`| ${name} | ${accuracy(w, (r) => r.kind === 'end')} | ${accuracy(w, (r) => r.kind === 'mid')} | ${gap(w)} | ${opponents.map((o) => gap(w, o)).join(' | ')} |`);
  for (const [name, w] of models.slice(1)) console.log(`\n${name}:`, JSON.stringify(w));
}

/**
 * Games for refitting the count by trick, and BlindCount on its own positions (docs/notebook.md, entry 107): fresh
 * games between fast, strong players, drawn per seat from TRICK_PLAYERS, kept as seed, first leader and the
 * building moves, with the Solve verdict once the stock is gone (the owner's convention: the game is decided at
 * the end of building). Every trick-start position can be rebuilt from them. One JSON line per game.
 *
 *   npm run eval-lab -- trickgames [--games 20000] [--seed 107] [--shard j/n]
 */
const TRICK_PLAYERS = ['hard@4', 'bare/blind', 'hard@2+settled', 'medium@1', 'chart@1'];
function trickGames(): void {
  const games = Number(arg('games', '20000'));
  const base = Number(arg('seed', '107'));
  const [j, n] = arg('shard', '0/1').split('/').map(Number) as [number, number];
  for (let g = j; g < games; g += n) {
    const seed = dealSeed(base, g);
    const pick = mulberry32(mix(seed, 3));
    const seats = [0, 1].map(() => TRICK_PLAYERS[Math.floor(pick() * TRICK_PLAYERS.length)]!);
    const agents = seats.map((id) => whistLeague.agents[id]!);
    const rngs = [mulberry32(mix(seed, 1)), mulberry32(mix(seed, 2))];
    const firstLeader = (seed & 1) as PlayerId;
    let s = newGame(seed, firstLeader);
    while (s.phase === 'build') s = playCard(s, agents[s.turn]!.act({ view: viewFor(s, s.turn), state: null, seat: s.turn, rng: rngs[s.turn]! }) as Card);
    const tricks0 = solve(tableOf(s));
    console.log(JSON.stringify({ g, seed, firstLeader, seats, moves: s.moves, tricks0 }));
  }
}

const command = process.argv[2];
if (command === 'stage1') stage1();
else if (command === 'dagger') dagger();
else if (command === 'refit') refit();
else if (command === 'stage2') stage2();
else if (command === 'grade2') grade2();
else if (command === 'trickgames') trickGames();
else console.error('usage: npm run eval-lab -- stage1 [--n 10000] [--seed 1] [--pilot files] | stage2 --depth k [--n 100] [--shard j/n] | grade2 files…');
