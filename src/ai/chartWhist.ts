// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Chart's German Whist (chart.ts): while building, a trick is worth winning
 * only for a court card or a trump on offer; while scoring, every trick is.
 * From a seat's own view, so it is also a blind playout player (notebook 95).
 */
import { rankOf, suitOf, type Card } from '../engine/cards';
import { beats, legalPlaysFromView, type PlayerView } from '../engine/germanWhist';
import { chartPlay } from './chart';

export function chartChoice(view: PlayerView): Card {
  const trump = view.trump;
  const up = view.faceUp;
  const want = view.phase !== 'build' || (up !== null && (rankOf(up) >= 11 || suitOf(up) === trump));
  const led = view.trick[0];
  return chartPlay({
    legal: legalPlaysFromView(view),
    leading: led === undefined,
    want,
    strength: (c) => rankOf(c) + (suitOf(c) === trump ? 20 : 0),
    wins: (c) => led !== undefined && beats(c, led, trump),
    isTrump: (c) => suitOf(c) === trump,
  });
}
