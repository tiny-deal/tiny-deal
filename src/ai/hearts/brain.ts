// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Hearts' player at every level (docs/decisions/0016): one engine (engine.ts), whose network plays out imagined deals,
 * weakened by the knobs (knobs.ts) the way a person is weaker, not by playing at random:
 *
 * - **It forgets.** Each ordinary card that has gone by is forgotten with a chance, for the rest of the hand: it may
 *   turn up again in the hands it imagines. So may a suit somebody has shown out of. The cards anyone keeps track of
 *   are never forgotten: the Q♠ and the J♦ to the A♦, and the hearts once one seat alone has taken points and enough
 *   of them that a moon is on.
 * - **It misjudges.** Each card's points are jittered, so a card nearly as good as the best is sometimes played, and
 *   one much worse almost never.
 */
import { FULL_DECK, suitOf, type Card, type Suit } from '../../engine/cards';
import { legalCardsFromView, type Action, type HeartsView, type Seat } from '../../engine/hearts';
import { mulberry32, type Rng } from '../../engine/rng';
import { now } from '../engine/pimc';
import type { Assessment } from '../types';
import type { HeartsAgent } from './agent';
import type { Forgotten, HeartsEngine } from './engine';
import type { HeartsKnobs } from './knobs';

const KEPT_IN_MIND: ReadonlySet<Card> = new Set<Card>(['QS', 'JD', 'QD', 'KD', 'AD']);
/** Hearts one seat has taken, with every point so far its own, at which a table starts counting them. */
const MOON_IS_ON = 5;
/** Deals judged between looks at the clock. */
const BATCH = 4;
const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];

/** What this seat has forgotten: the same all hand long, since it is drawn from the hand it was dealt. */
function memory(view: HeartsView, forgets: number): Forgotten | undefined {
  if (forgets <= 0 || view.tricks.length === 0) return undefined;
  let h = 17 + view.results.length;
  const mine = new Set<Card>([...view.hand, ...[...view.tricks.flatMap((t) => t.plays), ...view.trick].filter((p) => p.seat === view.seat).map((p) => p.card)]);
  FULL_DECK.forEach((c, i) => {
    if (mine.has(c)) h = Math.imul(h ^ (i + 1), 0x01000193) >>> 0;
  });
  const rng = mulberry32(h);
  const cards = new Set(FULL_DECK.filter(() => rng() < forgets));
  const outs = new Set([0, 1, 2, 3].flatMap((s) => SUITS.map((x) => `${s}${x}`)).filter(() => rng() < forgets));
  const takers = view.taken.map((t) => t.filter((c) => suitOf(c) === 'H' || c === 'QS').length);
  const moon = takers.filter((n) => n > 0).length === 1 && Math.max(...takers) >= MOON_IS_ON;
  return {
    card: (c) => cards.has(c) && !KEPT_IN_MIND.has(c) && !(moon && suitOf(c) === 'H'),
    out: (seat: Seat, suit: Suit) => outs.has(`${seat}${suit}`),
  };
}

/** A draw from the bell curve. */
const bell = (rng: Rng): number => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());

/** Hearts on its engine at the given knobs: a level's (knobs.ts), or the knob sheet's. */
export function heartsBrain(name: string, engine: () => HeartsEngine, k: HeartsKnobs): HeartsAgent {
  const assess = (view: HeartsView, rng: Rng): Assessment<Action> => {
    const play = (card: Card): Action => ({ type: 'play', card });
    const legal = legalCardsFromView(view);
    if (legal.length === 1) return { pick: play(legal[0]!), scores: null };
    const until = k.thinkMs === null ? Infinity : now() + k.thinkMs;
    const e = engine();
    const cards = e.begin(view, Math.floor(rng() * 2 ** 32), memory(view, k.forgets));
    for (let done = 0; done < k.deals && (done === 0 || now() < until); ) done = e.imagine(Math.min(BATCH, k.deals - done), k.exactTricks);
    const points = e.points().map((p) => (k.jitter > 0 ? p + k.jitter * bell(rng) : p));
    let best = 0;
    points.forEach((p, i) => {
      if (p < points[best]! - 1e-6) best = i;
    });
    return { pick: play(cards[best]!), scores: cards.map((c, i) => ({ action: play(c), value: points[i]! })) };
  };
  return {
    name,
    assess: (view, rng) => (view.phase === 'play' ? assess(view, rng) : { pick: { type: 'next' }, scores: null }),
    act(view, rng) {
      if (view.phase === 'play') return assess(view, rng).pick;
      if (view.phase !== 'pass') return { type: 'next' };
      const e = engine();
      e.begin(view, Math.floor(rng() * 2 ** 32));
      return { type: 'pass', cards: e.pass(k.passJitter) };
    },
  };
}
