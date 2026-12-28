// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Teacher-labelled German Whist positions for the first pilot network
 * (docs/notebook.md, entry 59). Plays games between players drawn at random
 * per seat, and labels every building decision with a choice in it (for
 * either seat) with Hard v2's win shares and, late, the end search's
 * forcing counts (src/ai/pilot/labels.ts). One JSON line per game: the
 * deal's seed, the moves, and the labels by ply, so positions can be
 * re-encoded from the engine whenever the encoding changes.
 *
 *   npm run pilot-data -- --games 200 --seed 1 --out pilot.jsonl [--shard j/n] [--salt k]
 *
 * `--salt` changes only the labels' random worlds, never the games: the
 * same seed with two salts labels the same positions twice, which is how
 * label noise is measured.
 */
import { appendFileSync } from 'node:fs';
import { labelPosition, type PositionLabels } from '../ai/pilot/labels';
import type { Card } from '../engine/cards';
import { legalPlaysFromView, type PlayerId } from '../engine/germanWhist';
import { mulberry32 } from '../engine/rng';
import { dealSeed, mix } from '../league/play';
import { whistGame, whistLeague } from '../league/whist';

/** Who plays a seat, and how often: the teacher most, weaker players for the positions they reach. */
const PLAYERS: readonly [string, number][] = [
  ['hard@3', 0.4],
  ['hard@2+settled', 0.2],
  ['medium@1', 0.2],
  ['easy@1', 0.1],
  ['chart@1', 0.1],
];

export interface GameRecord {
  v: 1;
  seed: number;
  players: [string, string];
  /** Every card played, in order, two characters each. */
  moves: string;
  winner: PlayerId | null;
  /** By ply (index into the moves): the seat to move, its labels, and the card it played. */
  labels: Record<number, PositionLabels & { seat: PlayerId; played: Card; ms: number }>;
}

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1]! : fallback;
}

function pick(r: number): string {
  let acc = 0;
  for (const [id, p] of PLAYERS) if (r < (acc += p)) return id;
  return PLAYERS[PLAYERS.length - 1]![0];
}

const games = Number(arg('games', '10'));
const seed = Number(arg('seed', '1'));
const salt = Number(arg('salt', '0'));
const out = arg('out', '');
const [j, n] = arg('shard', '1/1').split('/').map(Number) as [number, number];

const t0 = performance.now();
let positions = 0;
let labelMs = 0;
for (let g = j - 1; g < games; g += n) {
  const s0 = dealSeed(seed, g);
  const who = mulberry32(mix(s0, 0xa));
  const players: [string, string] = [pick(who()), pick(who())];
  const seats = players.map((id) => whistLeague.agents[id]!);
  const rngs = seats.map((_, seat) => mulberry32(mix(s0, 1, seat)));
  const rec: GameRecord = { v: 1, seed: s0, players, moves: '', winner: null, labels: {} };
  let s = whistGame.deal(s0);
  for (let ply = 0; !whistGame.over(s); ply++) {
    const seat = whistGame.turn(s) as PlayerId;
    const view = whistGame.view(s, seat);
    let labels: (PositionLabels & { ms: number }) | null = null;
    if (view.phase === 'build' && legalPlaysFromView(view).length > 1) {
      const t = performance.now();
      const l = labelPosition(view, mulberry32(mix(s0, ply, 0x1abe1, salt)));
      labels = { ...l, ms: Math.round(performance.now() - t) };
      labelMs += labels.ms;
      positions++;
    }
    const card = seats[seat]!.act({ view, state: null, seat, rng: rngs[seat]! }) as Card;
    if (labels) rec.labels[ply] = { seat, ...labels, played: card };
    rec.moves += card;
    s = whistGame.apply(s, card);
  }
  rec.winner = s.winner;
  const line = JSON.stringify(rec) + '\n';
  if (out) appendFileSync(out, line);
  else process.stdout.write(line);
  console.error(`game ${g}: ${players.join(' v ')}, ${Object.keys(rec.labels).length} positions; ${positions} in ${((performance.now() - t0) / 1000).toFixed(0)} s (labelling ${(labelMs / Math.max(1, positions)).toFixed(0)} ms a position)`);
}
