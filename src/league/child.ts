// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A league child process: reads its share of a run on stdin, plays it, and
 * prints one JSON line per finished pair (run.ts gathers them).
 */
import { runHere, type Run } from './run';

let input = '';
process.stdin.on('data', (d: Buffer) => (input += d.toString()));
process.stdin.on('end', () => {
  const { run, todo } = JSON.parse(input) as { run: Run; todo: [number, number][] };
  runHere(run, todo, (r) => {
    process.stdout.write(JSON.stringify(r) + '\n');
  });
});
