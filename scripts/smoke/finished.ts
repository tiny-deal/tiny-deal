// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A finished game of German Whist, as the browser would have saved it, for
 * probes that need the end of a game without playing one out. Prints the
 * save's JSON. Usage: npx tsx scripts/smoke/finished.ts [seed]
 */
import { applyAction, legalPlays, newGame, other, toActions } from '../../src/engine/germanWhist';

const seed = Number(process.argv[2] ?? 42);
const firstLeader = 1;
let game = newGame(seed, firstLeader);
while (game.phase !== 'over') game = applyAction(game, { type: 'play', card: legalPlays(game, game.turn)[0]! });
const tally = game.winner === 0 ? [1, 0] : [0, 1];
console.log(JSON.stringify({ seed, dealer: other(firstLeader), actions: toActions(game.moves), difficulty: 'medium', tally }));
