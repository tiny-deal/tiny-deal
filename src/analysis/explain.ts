// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Turn a graded move plus its two principal variations into a beginner's
 * explanation: a headline naming the tactical motif, a few supporting
 * sentences, and the trick where the lines part ways.
 *
 * Everything here is deterministic pattern matching over solver output, so it
 * is always correct about *what* happens; the wording is where the craft is.
 */
import { cardName, rankOf, SUIT_NAME, suitOf, type Card } from '../engine/cards';
import { beats, other, type GameState, type PlayerId, type Trick } from '../engine/germanWhist';
import type { Line } from './lines';

export type Motif =
  | 'win-available'
  | 'should-duck'
  | 'overkill'
  | 'discard'
  | 'ruffed'
  | 'draw-trumps'
  | 'lead-high'
  | 'lead-low'
  | 'cash-winner'
  | 'wrong-suit'
  | 'diverge';

export interface Explanation {
  motif: Motif;
  headline: string;
  details: string[];
  playedLine: Line;
  bestLine: Line;
  /** Index (within the lines) of the first trick whose winner differs, or null. */
  divergeTrick: number | null;
}

export interface Names {
  /** Subject and possessive for each player, e.g. ["You", "your"], ["The AI", "the AI's"]. */
  subject: [string, string];
  possessive: [string, string];
  /** Verb agreement: "you win" vs "the AI wins". */
  plural: [boolean, boolean];
}

export const DEFAULT_NAMES: Names = {
  subject: ['You', 'The AI'],
  possessive: ['your', "the AI's"],
  plural: [true, false],
};

interface Ctx {
  state: GameState;
  me: PlayerId;
  opp: PlayerId;
  played: Card;
  best: Card;
  playedLine: Line;
  bestLine: Line;
  names: Names;
}

function verb(ctx: Ctx, p: PlayerId, base: string, s: string): string {
  return ctx.names.plural[p] ? base : s;
}
function subj(ctx: Ctx, p: PlayerId, lower = false): string {
  const s = ctx.names.subject[p];
  return lower ? s.charAt(0).toLowerCase() + s.slice(1) : s;
}
function poss(ctx: Ctx, p: PlayerId): string {
  return ctx.names.possessive[p];
}
const n = cardName;
const suitName = (c: Card) => SUIT_NAME[suitOf(c)];

/** First trick in a line won by `p` by trumping a non-trump lead by the other player. */
function firstRuff(line: Line, p: PlayerId, trump: GameState['trump']): { index: number; trick: Trick } | null {
  for (let i = 0; i < line.tricks.length; i++) {
    const t = line.tricks[i]!;
    if (t.winner !== p) continue;
    const mine = t.leader === p ? t.cards[0] : t.cards[1];
    const theirs = t.leader === p ? t.cards[1] : t.cards[0];
    if (suitOf(mine) === trump && suitOf(theirs) !== trump) return { index: i, trick: t };
  }
  return null;
}

/** Does `card` (held by `p`) win a trick somewhere in the line? */
function winsWith(line: Line, p: PlayerId, card: Card): number | null {
  for (let i = 0; i < line.tricks.length; i++) {
    const t = line.tricks[i]!;
    const mine = t.leader === p ? t.cards[0] : t.cards[1];
    if (mine === card && t.winner === p) return i;
  }
  return null;
}

function divergence(ctx: Ctx): { index: number; sentence: string } | null {
  const a = ctx.playedLine.tricks;
  const b = ctx.bestLine.tricks;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const ta = a[i]!;
    const tb = b[i]!;
    if (ta.winner !== tb.winner) {
      const trickNo = ctx.state.tricks.length + i + 1;
      const w = tb.winner;
      const l = ta.winner;
      const bestCard = tb.leader === w ? tb.cards[0] : tb.cards[1];
      const playedCard = ta.leader === l ? ta.cards[0] : ta.cards[1];
      return {
        index: i,
        sentence:
          `The lines part at trick ${trickNo}: in the best line ${subj(ctx, w, true)} ${verb(ctx, w, 'win', 'wins')} it with ${n(bestCard)}, ` +
          `but after ${n(ctx.played)} ${subj(ctx, l, true)} ${verb(ctx, l, 'take', 'takes')} it with ${n(playedCard)}.`,
      };
    }
  }
  return null;
}

function detect(ctx: Ctx): { motif: Motif; headline: string; details: string[] } {
  const { state, me, opp, played, best, playedLine, bestLine } = ctx;
  const trump = state.trump;
  const led = state.trick[0];
  const details: string[] = [];
  const oppHand = state.hands[opp];
  const oppTrumps = oppHand.filter((c) => suitOf(c) === trump).length;
  const You = subj(ctx, me);
  const you = subj(ctx, me, true);
  const opponent = subj(ctx, opp, true);
  const Opponent = subj(ctx, opp);
  const oppHas = verb(ctx, opp, 'have', 'has');

  // ---------------------------------------------------------------- following
  if (led !== undefined) {
    const playedWins = beats(played, led, trump);
    const bestWins = beats(best, led, trump);

    if (!playedWins && bestWins) {
      details.push(`${n(played)} lets ${opponent} keep the lead and dictate what comes next.`);
      return {
        motif: 'win-available',
        headline: `${You} could ${verb(ctx, me, 'have', 'have')} won this trick with ${n(best)}.`,
        details,
      };
    }
    if (playedWins && !bestWins) {
      const later = winsWith(bestLine, me, played);
      if (later !== null) {
        details.push(`In the best line ${n(played)} wins trick ${state.tricks.length + later + 1} instead, when it matters more.`);
      }
      return {
        motif: 'should-duck',
        headline: `Winning now with ${n(played)} costs more than it gains. Duck with ${n(best)} and keep ${n(played)} for later.`,
        details,
      };
    }
    if (playedWins && bestWins) {
      const later = winsWith(bestLine, me, played);
      if (later !== null) details.push(`Saved, ${n(played)} wins trick ${state.tricks.length + later + 1} in the best line.`);
      return {
        motif: 'overkill',
        headline: `${n(best)} wins this trick just as well. Playing ${n(played)} wastes a card ${you} ${verb(ctx, me, 'need', 'needs')} later.`,
        details,
      };
    }
    // Both lose: it is a discard problem.
    const later = winsWith(bestLine, me, played);
    if (later !== null) {
      details.push(`Kept, ${n(played)} wins trick ${state.tricks.length + later + 1} in the best line.`);
    } else if (suitOf(played) === trump) {
      details.push(`Trumps are for winning tricks; throw a loser instead.`);
    } else {
      details.push(`Keeping ${suitName(played)} protects ${poss(ctx, me)} later tricks in that suit.`);
    }
    return {
      motif: 'discard',
      headline: `This trick is lost either way, but throwing ${n(played)} costs later. Discard ${n(best)} instead.`,
      details,
    };
  }

  // ------------------------------------------------------------------ leading
  const oppVoid = !oppHand.some((c) => suitOf(c) === suitOf(played));
  const firstTrick = playedLine.tricks[0];

  if (suitOf(played) !== trump && oppVoid && oppTrumps > 0 && firstTrick && firstTrick.winner === opp && suitOf(firstTrick.cards[1]) === trump) {
    if (suitOf(best) === trump) {
      details.push(`${Opponent} ${oppHas} ${oppTrumps} trump${oppTrumps === 1 ? '' : 's'} left. Lead ${n(best)} to draw ${oppTrumps === 1 ? 'it' : 'them'} first.`);
    } else {
      details.push(`${n(best)} is safe to lead now; come back to ${suitName(played)} once the trumps are gone.`);
    }
    return {
      motif: 'ruffed',
      headline: `${Opponent} ${oppHas} no ${suitName(played)} left and ${verb(ctx, opp, 'trump', 'trumps')} ${n(played)}.`,
      details,
    };
  }

  if (suitOf(best) === trump && suitOf(played) !== trump && oppTrumps > 0) {
    const ruff = firstRuff(playedLine, opp, trump);
    if (ruff) {
      const mine = ruff.trick.leader === me ? ruff.trick.cards[0] : ruff.trick.cards[1];
      details.push(
        `After ${n(played)}, ${opponent} still ${oppHas} ${oppTrumps} trump${oppTrumps === 1 ? '' : 's'} and ${verb(ctx, opp, 'use', 'uses')} one to take ${n(mine)} at trick ${state.tricks.length + ruff.index + 1}.`,
      );
      return {
        motif: 'draw-trumps',
        headline: `Draw ${poss(ctx, opp)} trumps first with ${n(best)}, so ${poss(ctx, me)} winners can't be trumped.`,
        details,
      };
    }
  }

  if (suitOf(best) === suitOf(played)) {
    const bestHigher = rankOf(best) > rankOf(played);
    if (bestHigher) {
      const oppCard = firstTrick && firstTrick.winner === opp ? firstTrick.cards[1] : null;
      if (oppCard) details.push(`Leading ${n(played)} lets ${opponent} win with ${n(oppCard)} for free while ${n(best)} sits waiting.`);
      const later = winsWith(bestLine, me, played);
      if (later !== null) details.push(`Lead ${n(best)} first and ${n(played)} still wins trick ${state.tricks.length + later + 1} later.`);
      return { motif: 'lead-high', headline: `From ${suitName(played)}, lead ${n(best)} first, not ${n(played)}.`, details };
    }
    const later = winsWith(bestLine, me, played);
    if (later !== null) details.push(`Kept back, ${n(played)} wins trick ${state.tricks.length + later + 1} in the best line.`);
    return { motif: 'lead-low', headline: `Lead low from ${suitName(played)} with ${n(best)} and keep ${n(played)} as a winner.`, details };
  }

  // Different suit. Is `best` a winner that goes stale in the played line?
  const bestWinsFirst = bestLine.tricks[0]?.winner === me;
  const bestLater = winsWith(playedLine, me, best);
  if (bestWinsFirst && bestLater === null) {
    details.push(`After ${n(played)}, ${n(best)} never wins a trick: ${opponent} ${verb(ctx, opp, 'get', 'gets')} to trump it or throw it away.`);
    return { motif: 'cash-winner', headline: `Cash ${n(best)} now while it is a sure winner.`, details };
  }

  return {
    motif: 'wrong-suit',
    headline: `Lead ${n(best)} (${suitName(best)}) rather than ${n(played)} (${suitName(played)}).`,
    details: [],
  };
}

export function explainMove(
  state: GameState,
  played: Card,
  bestCards: readonly Card[],
  playedLine: Line,
  bestLine: Line,
  names: Names = DEFAULT_NAMES,
): Explanation {
  const me = state.turn;
  // Prefer a best card in the same suit as the played one: the comparison reads more naturally.
  const best = bestCards.find((c) => suitOf(c) === suitOf(played)) ?? bestCards[0]!;
  const ctx: Ctx = { state, me, opp: other(me), played, best, playedLine, bestLine, names };
  const d = detect(ctx);
  const div = divergence(ctx);
  const details = [...d.details];
  if (div) details.push(div.sentence);
  const lower = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
  const score = (l: Line) => `${lower(names.subject[0])} ${l.finalScore[0]} – ${lower(names.subject[1])} ${l.finalScore[1]}`;
  details.push(`With best play from here the deal ends ${score(playedLine)} after ${n(played)}, ${score(bestLine)} after ${n(best)}.`);
  return { motif: d.motif, headline: d.headline, details, playedLine, bestLine, divergeTrick: div?.index ?? null };
}
