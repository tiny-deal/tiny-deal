// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ninety-Nine's imagined deals (docs/notebook.md, entries 152–), shared by the research search (search.ts) and the
 * engine's player (player.ts): the unseen cards dealt to the opponents' hands and, coherently, to their set-asides,
 * so each imagined opponent's bid is what its set-aside spells.
 */
import type { Card, Suit } from '../../engine/cards';
import { PREMIUM, type NinetyNineView } from '../../engine/ninetyNine';
import { shuffle, type Rng } from '../../engine/rng';
import { makeDeal, suitIdx, toIdx, type Deal } from './fast';

export interface World {
  hands: Card[][];
  /** Each opponent's imagined set-aside, where its bid is not public. */
  asides: (Card[] | null)[];
  bids: number[];
  logw: number;
}

/** One imagined deal consistent with the view: hands, set-asides and bids. */
export function drawWorld(view: NinetyNineView, rng: Rng, coherent: boolean): World {
  const me = view.seat;
  const pool = shuffle(view.unseen, rng);
  const hands: Card[][] = [[], [], []];
  hands[me] = [...view.hand];
  const bids = [0, 1, 2].map((s) => (s === me ? (view.myBid ?? 0) : (view.knownBids[s] ?? 3)));
  const shown = view.revealedHand ? view.declarer : null;
  const asides: (Card[] | null)[] = [null, null, null];
  let i = 0;
  for (let s = 0; s < 3; s++) {
    if (s === me) continue;
    if (s === shown) {
      hands[s] = [...view.revealedHand!];
      continue;
    }
    hands[s] = pool.slice(i, i + view.handSizes[s]!);
    i += view.handSizes[s]!;
  }
  if (coherent)
    for (let s = 0; s < 3; s++) {
      if (s === me || view.knownBids[s] !== null) continue;
      const aside = pool.slice(i, i + 3);
      i += 3;
      bids[s] = aside.reduce((n, c) => n + suitIdx(toIdx(c)), 0);
      asides[s] = aside;
    }
  return { hands, asides, bids, logw: 0 };
}

export const toDeal = (view: NinetyNineView, w: World, trump: Suit | null = view.trump, declarer = view.declarer ?? -1, premium = view.declaration ? PREMIUM[view.declaration] : 0): Deal =>
  makeDeal(w.hands, {
    trump,
    leader: view.leader,
    turn: view.phase === 'play' ? view.turn : view.leader,
    trick: view.phase === 'play' ? view.trick.map((p) => p.card) : [],
    won: view.tricksWon,
    bids: w.bids,
    declarer,
    premium,
  });

/** Every three of twelve. */
function triples(n: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) out.push([i, j, k]);
  return out;
}
export const TRIPLES = triples(12);
