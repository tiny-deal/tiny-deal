// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * German Whist's oracles (docs/backlog.md, the AI workshop): fair agents
 * handed a view that knows more than their seat may. Each is measured
 * against its fair twin, and the gap is what that information is worth to
 * that agent's way of playing.
 *
 * What each sees, in rising order (the stock's draws and the opponent's hand
 * are two different secrets; *all* is both):
 *
 * - **consolation**: the face-down card the opponent drew each time they lost
 *   a building trick, which their seat sees and yours does not.
 * - **stock**: the whole stock in order. That includes every consolation card
 *   (each was in the stock), and the very next one: what the loser of this
 *   trick will draw (`stockOrder` in the view).
 * - **hand**: the opponent's whole hand.
 * - **all**: the hand and the stock. Nothing is unseen.
 *
 * Once the stock is gone, a fair view with perfect memory already knows the
 * opponent's hand, so every oracle differs from its twin only while building.
 */
import { sortCards, type Card } from '../engine/cards';
import { other, viewFor, type GameState, type PlayerId, type PlayerView } from '../engine/germanWhist';
import type { Agent } from '../ai/types';
import type { LeagueAgent } from './types';

export type Sight = 'consolation' | 'stock' | 'hand' | 'all';
export const SIGHTS: readonly Sight[] = ['consolation', 'stock', 'hand', 'all'];

/** What `seat` would see if it knew what `sight` names. */
export function oracleView(s: GameState, seat: PlayerId, sight: Sight): PlayerView {
  const fair = viewFor(s, seat);
  if (s.phase !== 'build') return fair;
  const opp = other(seat);
  const theirs = new Set(s.hands[opp]);
  const known = new Set(fair.opponentKnown);
  const located = new Set<Card>();
  // The consolation cards: drawn by the opponent each time this seat won a building trick, still in their hand.
  if (sight !== 'hand')
    for (const t of s.tricks) if (t.faceDown !== undefined && t.winner === seat && theirs.has(t.faceDown)) known.add(t.faceDown);
  if (sight === 'hand' || sight === 'all') for (const c of s.hands[opp]) known.add(c);
  // The stock in order: its cards are located (not in the opponent's hand), and the next draw is known.
  const seesStock = sight === 'stock' || sight === 'all';
  if (seesStock) for (const c of s.stock) located.add(c);
  return {
    ...fair,
    opponentKnown: sortCards([...known]),
    unseen: fair.unseen.filter((c) => !known.has(c) && !located.has(c)),
    ...(seesStock ? { stockOrder: s.stock } : {}),
  };
}

/** An oracle: `agent`'s play, from what `sight` lets it see. Its id names its fair twin: `medium@1/sees-hand`. */
export function oracle(twin: string, agent: Agent, sight: Sight, frozen = true): LeagueAgent<GameState, PlayerView, Card> {
  return {
    id: `${twin}/sees-${sight}`,
    about: `${twin}, seeing ${sight === 'all' ? 'everything' : sight === 'hand' ? "the opponent's hand" : sight === 'stock' ? 'the stock in order' : 'the consolation cards'}.`,
    frozen,
    privileged: true,
    act: ({ state, seat, rng }) => agent.chooseCard(oracleView(state!, seat as PlayerId, sight), rng),
  };
}

/** An oracle's fair twin, from its id (`hard@1/sees-hand`, or with tweaks: `hard@2+settled/sees-all+end2`); null for a fair agent. */
export function twinOf(id: string): string | null {
  const m = /^(.+)\/sees-[a-z]+(\+[a-z0-9-]+)*$/.exec(id);
  return m ? m[1]! : null;
}
