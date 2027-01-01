// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Do the lab (oceans.h) and the app (src/engine, src/ai/oceans/brain.ts) play the same game? Positions from games of
 * every length, by either house rule, judged by both: who is behind, and what drawing and folding are worth.
 *
 *   sh lab/oceans/build.sh && npx tsx lab/oceans/check.mts weights.bin exported.json [none]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { look, readBrain } from '../../src/ai/oceans/brain';
import { rankOf, suitOf, type Card } from '../../src/engine/cards';
import { applyAction, legalActions, newOceansGame, type Action } from '../../src/engine/oceans';
import { mulberry32 } from '../../src/engine/rng';

const [bin = '', json = '', wild = 'twos'] = process.argv.slice(2);
const brain = readBrain(JSON.parse(readFileSync(json, 'utf8')));
const SUITS = { S: 0, H: 1, D: 2, C: 3 };
const numbers = (cards: readonly Card[]) => [...cards.map((c) => rankOf(c) * 4 + SUITS[suitOf(c)]), -1].join(' ');

const lines: string[] = [];
const ours: [number, number][] = [];
let ms = 0;
for (let seed = 1; seed <= 25; seed++) {
  const rng = mulberry32(seed);
  let s = newOceansGame(seed, 0, { wild: wild as 'twos' | 'none' });
  while (s.phase !== 'over') {
    if (s.phase === 'play') {
      const t = performance.now();
      const l = look(brain, s);
      ms += performance.now() - t;
      lines.push([s.turn, ...s.score, ...s.decks.map(numbers), ...s.rows.map(numbers)].join(' '));
      ours.push([l.draw, l.fold ?? -1]);
    }
    const legal = legalActions(s, s.turn);
    s = applyAction(s, { type: legal.length > 1 && rng() < 0.25 ? 'concede' : legal[0]! } as Action);
  }
}
const args = ['look', bin, ...(wild === 'none' ? ['--no-wilds'] : [])];
const theirs = execFileSync(process.env.LAB_OUT ?? '/tmp/oceans-lab', args, { input: lines.join('\n') }).toString().trim().split('\n').map((l) => l.split(' ').map(Number));
let off = 0;
theirs.forEach(([agreed, draw, fold], i) => {
  if (!agreed) throw new Error(`they differ on who is behind: ${lines[i]}`);
  off = Math.max(off, Math.abs(draw! - ours[i]![0]), Math.abs(fold! - ours[i]![1]));
});
console.log(`${ours.length} positions, never more than ${off.toFixed(5)} of a game apart; ${(ms / ours.length).toFixed(1)} ms a look here`);
if (off > 0.002 || theirs.length !== ours.length) process.exit(1);
