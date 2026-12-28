// SPDX-License-Identifier: AGPL-3.0-or-later
/** Spades, told as events (events/model.ts): what the log and the strip's second line are drawn from. Bids are said out loud, so every one is everyone's to see. */
import { BAG_LIMIT, NIL_POINTS, SEAT_COUNT, SEATS, teamOf, type Action, type SpadesState, type Team } from '../../engine/spades';
import { signed, verb, type Chip, type EventModel, type LogEvent, type Part } from '../events/model';
import { bidWord } from './narration';

function heading(s: SpadesState, at: number): LogEvent[] {
  const parts = [`Hand ${s.handIndex + 1}`, ' · ', { seat: s.dealer }, verb(s.dealer, ' deal', ' deals')];
  return [
    { kind: 'hand', at, hand: s.handIndex, parts, brief: parts },
    { kind: 'phase', at, hand: s.handIndex, name: 'Bidding' },
  ];
}

/** A side, by its two seats: *You & Bonnie*. */
const side = (t: Team): Part[] => [{ seat: t }, ' & ', { seat: t + 2 }];
const bags = (n: number) => `${n} bag${n === 1 ? '' : 's'}`;

/** What each side came to: its contract, its bags, its nils and its penalty, then the points. */
function scored(s: SpadesState, at: number): LogEvent {
  const r = s.results[s.results.length - 1]!;
  const chips: Chip[] = [];
  for (const t of [0, 1] as const) {
    const x = r.teams[t];
    const parts = [...side(t), ` took ${x.tricks} of ${x.bid}`];
    if (x.bags > 0) parts.push(` · ${bags(x.bags)}`);
    chips.push({ parts: [...parts, ` · ${signed(x.points)}`], tone: 'result' });
    for (const seat of SEATS)
      if (teamOf(seat) === t && r.bids[seat] === 0) chips.push({ seat, parts: [r.tricks[seat] === 0 ? `nil made ${signed(NIL_POINTS)}` : `nil broken ${signed(-NIL_POINTS)}`], tone: 'result' });
    if (x.penalty > 0) chips.push({ parts: [...side(t), ` · ${BAG_LIMIT} bags ${signed(-x.penalty)}`], tone: 'result' });
  }
  if (s.phase === 'over') chips.push({ parts: [...side(teamOf(s.winners[0]!)), ' win the game'], tone: 'result' });
  return { kind: 'scored', at, hand: r.handIndex, chips };
}

export const spadesEvents: EventModel<SpadesState, Action> = {
  seats: SEAT_COUNT,
  opening: (s) => heading(s, -1),
  actor: (before, action, after) => (action.type === 'next' ? after.dealer : before.turn),
  describe(before, action, after, at) {
    if (action.type === 'next') return heading(after, at);
    const hand = before.handIndex;
    const seat = before.turn;
    if (action.type === 'bid') {
      const out: LogEvent[] = [{ kind: 'chip', at, hand, chip: { seat, parts: [verb(seat, 'bid ', 'bids '), bidWord(action.bid).toLowerCase()] } }];
      if (after.phase === 'play') out.push({ kind: 'phase', at, hand, name: 'Play' });
      return out;
    }
    const trick = before.tricks.length;
    const out: LogEvent[] = [{ kind: 'play', at, hand, trick, seat, card: action.card }];
    if (after.broken && !before.broken) out.push({ kind: 'chip', at, hand, chip: { parts: [{ suit: 'S' }, ' broken'], tone: 'quiet' }, line2Only: true });
    const done = after.tricks[trick];
    if (done) out.push({ kind: 'trick', at, hand, trick, leader: done.leader, plays: done.plays, winner: done.winner });
    if (after.results.length > before.results.length) out.push(scored(after, at));
    return out;
  },
};
