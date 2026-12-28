// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The app's Hard as a phone plays it, for the league (docs/backlog.md, phase A; notebook 180): the engine at the
 * game's Hard preset, each decision on the clock the app gives it (src/ai/onBeat.ts), at Normal speed, on a phone
 * `slowdown` times slower than the machine the league runs on (the phone bench's 4× is DevTools' mid-tier phone).
 * Its play depends on the machine's speed, so it is never frozen.
 */
import { BEAT_SHARE } from '../ai/onBeat';

/** The beat a decision is asked in at Normal (src/ui/motion/Motion.tsx: aiPlay and aiBid; the discard 0.6 of a card's). */
export const NORMAL_BEATS = { play: 650, bid: 950, discard: 390 } as const;
export type BeatKind = keyof typeof NORMAL_BEATS;

/** The thinking time a decision of this kind gets on a phone `slowdown` times slower than here. */
export const phoneThinkMs = (kind: BeatKind, slowdown = 4): number => Math.max(1, Math.floor((NORMAL_BEATS[kind] * BEAT_SHARE) / slowdown));

/** One player per kind of decision, each on its own clock, chosen by `kindOf` at every decision. */
export function onPhoneBeat<V, A>(make: (thinkMs: number) => A, kindOf: (view: V) => BeatKind, slowdown = 4): (view: V) => A {
  const players = new Map<BeatKind, A>();
  return (view) => {
    const kind = kindOf(view);
    let p = players.get(kind);
    if (!p) players.set(kind, (p = make(phoneThinkMs(kind, slowdown))));
    return p;
  };
}
