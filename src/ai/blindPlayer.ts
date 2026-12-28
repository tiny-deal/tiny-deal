// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Bare(BlindCount) (docs/notebook.md, entries 95–96): a building-phase player
 * that imagines no deals. It prices the position each of its cards would
 * leave by BlindCount (eval/blind.ts): its own hand exactly, the opponent's
 * by expectation over the cards it cannot see.
 *
 * - Following, the led card is known, so each reply's trick is decided.
 * - Leading, the reply is not known. The opponent is taken to answer with the
 *   card worst for this player among those they hold, following suit when
 *   they can, and the chance of each reply is exact under that model: the
 *   opponent's hidden cards a uniform draw from the unseen cards of the suits
 *   they have not shown void in. The lead's worth is the average over replies.
 * - The loser's face-down draw is unknown: it is priced as an average unseen card.
 *
 * Also the blind playout policy: inside an imagined deal, each player decides
 * from their own view of it, as a real player would.
 */
import { suitOf, type Card } from '../engine/cards';
import { beats, legalPlaysFromView, type PlayerView } from '../engine/germanWhist';
import { blindOf, blindValue, cardBit, cardSuit, drawValue, masksOf, type BlindMasks } from './eval/blind';
import { COUNT_WEIGHTS, type Weights } from './eval/model';
import { heuristicChoice } from './heuristic';
import { distinctCards } from './sampling';

const LOG_FACT = new Float64Array(64);
for (let k = 1; k < 64; k++) LOG_FACT[k] = LOG_FACT[k - 1]! + Math.log(k);
const logChoose = (n: number, k: number) => (k < 0 || k > n ? -Infinity : LOG_FACT[n]! - LOG_FACT[k]! - LOG_FACT[n - k]!);
/** P(the `draw` cards drawn from `pool` include a given `hit` cards and avoid a given `miss`). */
const chance = (pool: number, draw: number, hit: number, miss: number) =>
  Math.exp(logChoose(pool - hit - miss, draw - hit) - logChoose(pool, draw));

/** My log-odds once the trick of `mine` and `theirs` is over, `iWin` saying who took it. */
function afterTrick(k: BlindMasks, mine: Card, theirs: Card, where: 'known' | 'hidden' | 'table', iWin: boolean, w: Weights): number {
  const m = k.m.slice();
  m[cardSuit(mine)]! &= ~cardBit(mine);
  let unknown = k.unknown;
  if (where === 'known') m[4 + cardSuit(theirs)]! &= ~cardBit(theirs);
  else if (where === 'hidden') {
    m[8 + cardSuit(theirs)]! &= ~cardBit(theirs);
    unknown--;
  }
  // The face-up card goes to the winner; the loser draws a face-down one; the next face-up is not yet seen.
  let drew = false;
  for (let s = 0; s < 4; s++) {
    const f = m[12 + s]!;
    if (!f) continue;
    m[12 + s] = 0;
    if (iWin) {
      m[s]! |= f;
      unknown++;
    } else {
      m[4 + s]! |= f;
      drew = true;
    }
  }
  const next: BlindMasks = { m, unknown, barred: k.barred, trump: k.trump, leadMine: iWin };
  const v = blindValue(next, w);
  return drew ? v + drawValue(next, w) : v;
}

/**
 * Each candidate's worth to `view.player` by BlindCount, as above. `detail`, if given (the Lab's game books), is
 * told every reply weighed for each candidate: the reply, its chance under the model, and the worth it leaves.
 */
export function rateBlind(view: PlayerView, candidates: readonly Card[], w: Weights = COUNT_WEIGHTS, detail?: (card: Card, reply: Card, p: number, v: number) => void): Map<Card, number> {
  const b = blindOf(view);
  const k = masksOf(b);
  const out = new Map<Card, number>();
  if (view.trick.length === 1) {
    const led = view.trick[0]!;
    for (const c of candidates) {
      out.set(c, afterTrick(k, c, led, 'table', beats(c, led, view.trump), w));
      detail?.(c, led, 1, out.get(c)!);
    }
    return out;
  }
  const open = b.unseen.filter((c) => !b.barred.includes(suitOf(c)));
  const pool = open.length;
  const u = Math.min(b.unknown, pool);
  for (const c of candidates) {
    const s = suitOf(c);
    // Every card they might answer with, and what it would leave me.
    const rank = (cards: readonly Card[], known: boolean) =>
      cards.map((r) => ({ v: afterTrick(k, c, r, known ? 'known' : 'hidden', !beats(r, c, view.trump), w), known, r }));
    const byValue = (xs: { v: number; known: boolean; r: Card }[]) => xs.sort((x, y) => x.v - y.v);
    let total = 0;
    let mass = 0;
    // Following suit: the worst-for-me card of the suit they hold. Known cards are surely held.
    const knownSuited = b.theirs.filter((r) => suitOf(r) === s);
    const suited = byValue([...rank(knownSuited, true), ...rank(open.filter((r) => suitOf(r) === s), false)]);
    let missed = 0;
    for (const { v, known, r } of suited) {
      const p = known ? chance(pool, u, 0, missed) : chance(pool, u, 1, missed);
      total += p * v;
      mass += p;
      detail?.(c, r, p, v);
      if (known) break;
      missed++;
    }
    // Void in the suit (none known, none of the unseen ones held): the worst-for-me card of the rest.
    if (!knownSuited.length) {
      const inSuit = open.filter((r) => suitOf(r) === s).length;
      const pVoid = chance(pool, u, 0, inSuit);
      const rest = pool - inSuit;
      const others = byValue([...rank(b.theirs, true), ...rank(open.filter((r) => suitOf(r) !== s), false)]);
      let miss = 0;
      for (const { v, known, r } of others) {
        const p = pVoid * (known ? chance(rest, u, 0, miss) : chance(rest, u, 1, miss));
        total += p * v;
        mass += p;
        detail?.(c, r, p, v);
        if (known) break;
        miss++;
      }
    }
    out.set(c, mass > 0 ? total / mass : blindValue(k, w));
  }
  return out;
}

/** Bare(BlindCount)'s card while building; Medium's choice where it ties. Outside building, Medium's. */
export function blindChoice(view: PlayerView, w: Weights = COUNT_WEIGHTS): Card {
  const legal = legalPlaysFromView(view);
  const rules = heuristicChoice(view);
  if (legal.length === 1 || view.phase !== 'build') return rules;
  const candidates = distinctCards(view, legal, rules);
  if (candidates.length === 1) return candidates[0]!;
  const rated = rateBlind(view, candidates, w);
  const best = Math.max(...rated.values());
  const tied = candidates.filter((c) => rated.get(c)! >= best - 1e-12);
  return tied.includes(rules) ? rules : tied[0]!;
}
