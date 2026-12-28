// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Pit a game's levels against each other over whole games, for any game made by `npm run new-game` (it finds the
 * game's AI by its folder: src/gameFiles.ts). One level a seat, the last one repeated to fill the table:
 *
 *   npm run game-arena -- spades hard easy easy easy 40
 *   npm run game-arena -- knockout-whist hard easy 400 dog:card     (by a house rule, `key:value`)
 *
 * The seats move round by one each game, so nobody keeps the first deal's luck. Quick and noisy: for ratings on
 * duplicate deals, the league (docs/league.md).
 */
import { levelPlayer, randomPlayer } from '../ai/engine/gameAi';
import { entryToDeal } from '../engine/houseRules';
import { mulberry32 } from '../engine/rng';
import { loadGameAi } from '../gameFiles';
import { APP_LEVEL_KEYS, isGameKey, type AppLevel } from '../rooms/protocol';

const [key, ...rest] = process.argv.slice(2);
const usage = (why: string): never => {
  console.error(`${why}\nusage: npm run game-arena -- <game> <level> [level…] [games] [rule:value…]   (levels: ${APP_LEVEL_KEYS.join(', ')}, random)`);
  process.exit(1);
};
if (!isGameKey(key)) usage(`no game ${key ?? 'named'}`);
const ai = await loadGameAi(key as never);
if (!ai) usage(`${key} has no src/ai/<game>/index.ts: it has an arena of its own (package.json)`);
const { spec } = ai!;
const rules = Object.fromEntries(
  rest
    .filter((a) => a.includes(':'))
    .map((a) => {
      const [name, value] = a.split(':');
      const choice = spec.house?.rules.find((r) => r.key === name)?.choices.find((c) => String(c.value) === value);
      return choice ? [name!, choice.value] : usage(`${key} has no rule ${a}`);
    }),
);
const entry = spec.house ? entryToDeal(spec.house, rules) : null;
rest.splice(0, rest.length, ...rest.filter((a) => !a.includes(':')));
const games = /^\d+$/.test(rest[rest.length - 1] ?? '') ? Number(rest.pop()) : 20;
const names = Array.from({ length: spec.seats }, (_, i) => rest[i] ?? rest[rest.length - 1] ?? 'medium');
for (const n of names) if (n !== 'random' && !(APP_LEVEL_KEYS as readonly string[]).includes(n)) usage(`unknown level ${n}`);
const players = names.map((n) => (n === 'random' ? randomPlayer(ai!) : levelPlayer(ai!, n as AppLevel)));

const wins = names.map(() => 0);
const points = names.map(() => 0);
let decisions = 0;
let spent = 0;
let slowest = 0;
for (let g = 0; g < games; g++) {
  // Player i sits in seat (i + g) round the table.
  const playerAt = (seat: number) => (((seat - g) % spec.seats) + spec.seats) % spec.seats;
  const rng = mulberry32(g + 1);
  let s = spec.newGame((g * 2654435761) >>> 0, g % spec.seats);
  if (entry) s = spec.apply(s, entry);
  while (s.phase !== 'over') {
    if (s.phase === 'handOver') {
      s = spec.apply(s, { type: 'next' });
      continue;
    }
    const t = performance.now();
    const a = players[playerAt(s.turn)]!.act(ai!.view(s, s.turn), rng);
    const ms = performance.now() - t;
    spent += ms;
    slowest = Math.max(slowest, ms);
    decisions++;
    s = spec.apply(s, a);
  }
  const won = spec.winners(s);
  for (const w of won) wins[playerAt(w)]! += 1 / won.length;
  spec.scores(s).forEach((x, seat) => (points[playerAt(seat)]! += x));
}
console.log(`${key}: ${games} games, ${decisions} decisions, ${(spent / decisions).toFixed(1)} ms each, slowest ${slowest.toFixed(0)} ms`);
console.log('player    wins   share   score/game');
names.forEach((n, i) => console.log(`${n.padEnd(8)} ${wins[i]!.toFixed(1).padStart(5)}  ${((100 * wins[i]!) / games).toFixed(0).padStart(4)}%   ${(points[i]! / games).toFixed(1).padStart(6)}`));
