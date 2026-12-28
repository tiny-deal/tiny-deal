// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Schnapsen's player on the shared engine (docs/backlog.md, phase A; docs/plans/19-one-engine.md), and its first
 * search: each decision put to the engine (engine/pimc.ts) as a problem, driven only by the knobs (knobs.ts).
 *
 * - **The deals**: the unseen cards dealt to the opponent's hand and to the talon, in some order. With `informed`, the
 *   opponent keeps what the table has shown it holds: the trump card it drew, the partner of a marriage it declared.
 * - **The candidates**: every legal card; on a lead, a marriage with either card of each pair it may declare, and
 *   (by the knobs) closing the talon and exchanging the trump Jack.
 * - **The judge**: the hand played out from the candidate by the Medium heuristic for both seats, worth the game
 *   points it wins less those it loses.
 *
 * The best mean is played; ties go to Medium's own choice.
 */
import { rankOf, suitOf, type Card, type Suit } from '../../engine/cards';
import {
  applyAction,
  canCloseFromView,
  canDeclareMarriageFromView,
  canExchangeTrumpFromView,
  legalCardsFromView,
  other,
  schnapsenView,
  type Action,
  type SchnapsenState,
  type SchnapsenView,
} from '../../engine/schnapsen';
import { shuffle, type Rng } from '../../engine/rng';
import { choose, evaluate, now, type Problem } from '../engine/pimc';
import { schnapsenAgentFor, type SchnapsenAgent } from './agent';
import type { SchnapsenKnobs } from './knobs';

const SUITS: readonly Suit[] = ['S', 'H', 'D', 'C'];
/** Medium plays every imagined hand out, for both seats. */
const MEDIUM = schnapsenAgentFor('medium');
/** Medium's own choice, with nothing left to chance (its rates are all or nothing, so a zero roll is its rule). */
const mediumChoice = (view: SchnapsenView): Action => MEDIUM.act(view, () => 0);

/**
 * The cards the opponent is known to hold. The trump card, once drawn, is in a hand: if not mine and not played,
 * theirs, always (it is never among the unseen). With `informed`, also the partner of each marriage they declared,
 * until it is played: a marriage is declared by leading one of the pair.
 */
function knownTheirs(view: SchnapsenView, informed: boolean): Card[] {
  const played = new Set<Card>();
  for (const t of view.tricks) for (const c of t.cards) played.add(c);
  for (const c of view.trick) played.add(c);
  const mine = new Set(view.hand);
  const out = new Set<Card>();
  if (view.trumpDrawn && !mine.has(view.trumpCard) && !played.has(view.trumpCard)) out.add(view.trumpCard);
  if (informed)
    for (const suit of view.marriages[other(view.seat)] ?? [])
      for (const rank of ['K', 'Q'] as const) {
        const c = `${rank}${suit}` as Card;
        if (!mine.has(c) && !played.has(c) && view.unseen.includes(c)) out.add(c);
      }
  return [...out];
}

/** The opponent's known cards, if an imagined deal with them kept adds up to the hand and talon sizes the view shows. */
function placed(view: SchnapsenView, informed: boolean): Card[] | null {
  const known = knownTheirs(view, informed);
  const fromUnseen = known.filter((c) => view.unseen.includes(c)).length;
  const fromPool = view.opponentHandSize - known.length;
  return fromPool >= 0 && view.unseen.length - fromUnseen - fromPool === view.talonSize ? known : null;
}

/** One imagined deal: the whole hand as it could stand, the rest of the opponent's cards and the talon's order drawn. */
function imagine(view: SchnapsenView, rng: Rng, known: readonly Card[]): SchnapsenState {
  const me = view.seat;
  const pool = shuffle(
    view.unseen.filter((c) => !known.includes(c)),
    rng,
  );
  const fromPool = view.opponentHandSize - known.length;
  const theirs = [...known, ...pool.slice(0, fromPool)];
  const talon = pool.slice(fromPool);
  const hands = (me === 0 ? [view.hand, theirs] : [theirs, view.hand]) as unknown as SchnapsenState['hands'];
  return {
    seed: 0,
    handIndex: view.results.length,
    dealer: view.dealer,
    phase: 'play',
    hands,
    talon,
    trumpCard: view.trumpCard,
    trumpDrawn: view.trumpDrawn,
    trumpSuit: view.trumpSuit,
    closed: view.closed,
    closedBy: view.closedBy,
    leader: view.leader,
    turn: view.turn,
    trick: view.trick,
    tricks: view.tricks,
    points: view.points,
    marriages: view.marriages,
    score: view.score,
    results: view.results,
    winner: null,
    actions: [],
  };
}

/** What this seat may do now. */
function candidatesOf(view: SchnapsenView, k: SchnapsenKnobs): Action[] {
  const out: Action[] = [];
  if (view.trick.length === 0) {
    if (k.exchange && canExchangeTrumpFromView(view)) out.push({ type: 'exchangeTrump' });
    if (k.closing && canCloseFromView(view)) out.push({ type: 'close' });
    for (const suit of SUITS)
      if (canDeclareMarriageFromView(view, suit))
        for (const c of view.hand) if (suitOf(c) === suit && (rankOf(c) === 12 || rankOf(c) === 13)) out.push({ type: 'play', card: c, marriage: true });
  }
  for (const card of legalCardsFromView(view)) out.push({ type: 'play', card });
  return out;
}

const key = (a: Action) => JSON.stringify(a);

/** Schnapsen on the engine, at the given knobs (a preset from knobs.ts, or the knob sheet's). */
export function schnapsenPlayer(name: string, k: SchnapsenKnobs): SchnapsenAgent {
  return {
    name,
    act(view, rng) {
      if (view.phase !== 'play') return { type: 'next' };
      const clock = k.thinkMs === null ? null : { deadline: now() + k.thinkMs, minDeals: 8 };
      const medium = mediumChoice(view);
      // What the knobs leave to the heuristic, the heuristic decides.
      if ((medium.type === 'close' && !k.closing) || (medium.type === 'exchangeTrump' && !k.exchange)) return medium;
      const candidates = candidatesOf(view, k);
      if (candidates.length === 1) return candidates[0]!;
      const me = view.seat;
      // What the table has shown is kept where it adds up; the trump card alone otherwise.
      const known = placed(view, k.informed) ?? placed(view, false) ?? [];
      const deals = Array.from({ length: k.deals }, () => imagine(view, rng, known));
      const problem: Problem<SchnapsenState, Action> = {
        candidates,
        deals,
        judge: (world, action, r) => {
          let s = applyAction(world, action);
          while (s.phase === 'play') s = applyAction(s, MEDIUM.act(schnapsenView(s, s.turn), r));
          const gp = s.results[s.results.length - 1]!.gamePoints;
          return gp[me] - gp[other(me)];
        },
      };
      const prefer = candidates.find((c) => key(c) === key(medium));
      return choose(evaluate(problem, rng, { clock })!, rng, k.slips, { prefer });
    },
  };
}
