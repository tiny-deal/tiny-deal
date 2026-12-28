// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The AIs' names (docs/flows.md: AI personas), here beside the rooms rather
 * than in the UI so the server can name the AIs in the seating it shows
 * before a game is dealt, exactly as the game will name them.
 */
import { mulberry32, shuffle } from '../engine/rng';
import type { GameView } from './protocol';

/**
 * The AIs' names at a table. Compass names are relative — your West is your
 * partner's East — so at a real card night "East is going to shoot the moon"
 * meant a different seat on each phone. An AI seat is named from this pool
 * instead, by the game's seed and its real seat, so every screen agrees.
 *
 * Jim is in the pool twice, so it comes up twice as often. A table never
 * seats the same name twice.
 */
export const AI_PERSONAS: readonly { readonly name: string }[] = [
  { name: 'Chuck' },
  { name: 'Joey' },
  { name: 'Brenda' },
  { name: 'Julie' },
  { name: 'Theresa' },
  { name: 'Chris' },
  { name: 'Leslie' },
  { name: 'Jim' },
  { name: 'Jim' },
  { name: 'Bonnie' },
  { name: 'Lori' },
  { name: 'Gary' },
  { name: 'Lynn' },
];

/** Every name in the pool once, in the order a seed draws them. */
function drawOrder(seed: number): string[] {
  const drawn = shuffle(
    AI_PERSONAS.map((p) => p.name),
    mulberry32(seed),
  );
  return drawn.filter((name, i) => drawn.indexOf(name) === i);
}

/**
 * The name of the AI at real `seat` of `game`: the same on every screen. A
 * game names its seats from the table's cast (plan 17); one from before
 * casts is named by its own seed, as it always was.
 */
export function aiName(game: Pick<GameView, 'seed' | 'seats'> & { names?: readonly (string | null)[] }, seat: number): string {
  const named = game.names?.[seat];
  if (named) return named;
  const order = drawOrder(game.seed ^ 0x2545f491);
  const ais = game.seats.map((owner, s) => (owner === null ? s : -1)).filter((s) => s >= 0);
  return order[Math.max(0, ais.indexOf(seat)) % order.length]!;
}


/**
 * The AI that covers a person's `seat` while they are away: a name from the same pool that nobody at the table has,
 * drawn by the game's seed and the seat, so every screen names the same one and it is the same each time they go.
 */
export function coverName(game: Pick<GameView, 'seed' | 'seats'> & { names?: readonly (string | null)[] }, seat: number, people: readonly { id: number; name: string }[]): string {
  const taken = new Set(game.seats.map((owner, s) => (owner === null ? aiName(game, s) : people.find((p) => p.id === owner)?.name)));
  const free = drawOrder(game.seed ^ 0x3c6ef372).filter((name) => !taken.has(name));
  return free[seat % free.length]!;
}
