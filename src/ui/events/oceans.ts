// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven, told as events (events/model.ts). Nothing is hidden at this table but the order of the decks, so
 * every card turned up is told, and every hand's end: who folded, or ran out, and what the winning row made.
 */
import type { Card } from '../../engine/cards';
import { type Action, type HandResult, type OceansState, type Seat } from '../../engine/oceans';
import { rowCaption, type Wild } from '../../engine/poker';
import { verb, type Chip, type EventModel, type LogEvent, type Part } from './model';

function heading(s: OceansState, at: number): LogEvent[] {
  return [{ kind: 'hand', at, hand: s.handIndex, parts: [`Hand ${s.handIndex + 1}`], brief: [`Hand ${s.handIndex + 1}`] }];
}

/** The cards each seat turned up between two states of one hand, a chip a seat. */
function turned(before: readonly (readonly Card[])[], after: OceansState, at: number): LogEvent[] {
  const out: LogEvent[] = [];
  for (const seat of [0, 1] as Seat[]) {
    const cards = after.rows[seat].slice(before[seat]!.length);
    if (cards.length === 0) continue;
    const parts: Part[] = cards.flatMap((card, i) => (i === 0 ? [{ card }] : [' ', { card }]));
    out.push({ kind: 'chip', at, hand: after.handIndex, chip: { seat, parts } });
  }
  return out;
}

/** One finished hand's result; with `over`, the game's too. */
function scored(r: HandResult, at: number, over: OceansState | null, wild: Wild): LogEvent {
  const chips: Chip[] = [];
  if (r.winner === null) {
    chips.push({ parts: ['Both decks are out: nobody wins the hand'], tone: 'result' });
  } else {
    const loser = (1 - r.winner) as Seat;
    const why: Part[] = r.end === 'conceded' ? [{ seat: loser }, verb(loser, ' fold', ' folds')] : [{ seat: loser }, verb(loser, ' are out of cards', ' is out of cards')];
    chips.push({ parts: why, tone: 'result' });
    const made = rowCaption(r.rows[r.winner], r.rows[loser], wild);
    chips.push({ seat: r.winner, parts: [verb(r.winner, 'win', 'wins'), ...(made ? [' · ', made] : [])], tone: 'result' });
  }
  if (over) chips.push(over.winner === null ? { parts: ['A draw'], tone: 'result' } : { seat: over.winner, parts: [verb(over.winner, 'win the game', 'wins the game')], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

/**
 * The hands that ended between two states. Usually one; when a deck runs out, every hand left is decided at once, a
 * single card each from the other deck, so each of those is told whole: its heading, its card, its result.
 */
function ended(b: OceansState, af: OceansState, at: number): LogEvent[] {
  const fresh = af.results.slice(b.results.length);
  return fresh.flatMap((r, i) => {
    const last = i === fresh.length - 1;
    const over = last && af.phase === 'over' ? af : null;
    if (i === 0) return [scored(r, at, over, af.rules.wild)];
    const lone: LogEvent[] = [{ kind: 'hand', at, hand: r.handIndex, parts: [`Hand ${r.handIndex + 1}`], brief: [`Hand ${r.handIndex + 1}`] }];
    for (const seat of [0, 1] as Seat[])
      if (r.rows[seat].length > 0) lone.push({ kind: 'chip', at, hand: r.handIndex, chip: { seat, parts: [{ card: r.rows[seat][0]! }] } });
    return [...lone, scored(r, at, over, af.rules.wild)];
  });
}

export const oceansEvents: EventModel<OceansState, Action> = {
  seats: 2,
  // A new game has turned nothing up: the first hand starts once both players are ready.
  opening: (s) => (s.rows[0].length + s.rows[1].length === 0 ? [] : [...heading(s, -1), ...turned([[], []], s, -1)]),
  actor: (before) => before.turn,
  describe(b, a, af, at) {
    const out: LogEvent[] = [];
    switch (a.type) {
      case 'deal':
        out.push(...turned(b.rows, af, at));
        break;
      case 'concede':
        break;
      case 'flip':
        // Only the second of the two taps turns anything up.
        if (b.phase === 'handOver' && af.phase !== 'handOver') out.push(...heading(af.results.length > b.results.length ? { ...af, handIndex: af.results[b.results.length]!.handIndex } : af, at), ...turned([[], []], af.results.length > b.results.length ? { ...af, rows: af.results[b.results.length]!.rows } : af, at));
        else if (b.phase === 'flip' && af.phase !== 'flip') out.push(...turned(b.rows, af.results.length > b.results.length ? { ...af, rows: af.results[b.results.length]!.rows } : af, at));
        else if (b.phase === 'flip' && af.rows[0].length > b.rows[0].length) out.push(...turned(b.rows, af, at));
        break;
    }
    out.push(...ended(b, af, at));
    return out;
  },
};
