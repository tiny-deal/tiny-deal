// SPDX-License-Identifier: AGPL-3.0-or-later
import { MARK_GLYPH, MARK_LABEL, type MoveAnalysis } from '../analysis/analyze';
import { cardName } from '../engine/cards';
import { TRICKS_TO_WIN, type GameState, type Trick } from '../engine/germanWhist';
import { AI, HUMAN } from './useGame';
import type { ScoreColumn, StripParts } from './Strip';

interface Live {
  game: GameState;
  shownTrick: Trick | null;
  thinking: boolean;
  dealing: boolean;
  aiLabel: string;
  /** Nothing has been dealt yet: a room's table is waiting on the Dealer. */
  undealt?: boolean;
}

/** German Whist: what just happened. */
export function whistPrimary({ game, shownTrick, thinking, dealing, aiLabel, undealt = false }: Live): { text: string; tone?: 'you' | 'quiet' } {
  // The non-dealer leads, so the Dealer is the other seat.
  if (undealt) {
    return game.firstLeader === HUMAN ? { text: `Waiting for ${aiLabel} to deal.`, tone: 'quiet' } : { text: 'You deal. Tap Deal to start.', tone: 'you' };
  }
  if (game.phase === 'over') return { text: game.winner === HUMAN ? `You won the deal ${game.score[0]}–${game.score[1]}.` : `${aiLabel} won the deal ${game.score[1]}–${game.score[0]}.` };
  if (shownTrick) {
    const winnerCard = shownTrick.leader === shownTrick.winner ? shownTrick.cards[0] : shownTrick.cards[1];
    const who = shownTrick.winner === HUMAN ? 'You take' : `${aiLabel} takes`;
    const draw = shownTrick.faceUp !== undefined ? ` and ${shownTrick.winner === HUMAN ? 'draw' : 'draws'} ${cardName(shownTrick.faceUp)}` : '';
    return { text: `${who} the trick with ${cardName(winnerCard)}${draw}.` };
  }
  if (dealing) return { text: 'Dealing.', tone: 'quiet' };
  const decided = game.winner === null ? '' : game.winner === HUMAN ? 'You have 7. ' : `${aiLabel} has 7. `;
  if (game.trick.length === 1) {
    const led = cardName(game.trick[0]!);
    if (game.turn === HUMAN) return { text: `${decided}${aiLabel} led ${led}. Your play.`, tone: 'you' };
    return { text: `${decided}You led ${led}. ${aiLabel} is thinking…`, tone: 'quiet' };
  }
  if (game.turn === HUMAN) {
    const first = game.moves.length === 0 ? `${cardName(game.stock[0]!)} is up: ${suitWord(game)} are trumps. ` : '';
    return { text: `${decided}${first}Your lead.`, tone: 'you' };
  }
  return { text: `${decided}${aiLabel}${thinking ? ' is thinking…' : ' to lead.'}`, tone: 'quiet' };
}

function suitWord(game: GameState): string {
  return { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' }[game.trump];
}

/** The scoreboard's target: the scoring phase's tricks. */
const TARGET = [`to ${TRICKS_TO_WIN}`];

/**
 * German Whist: the strip's columns and target. The total is scoring tricks,
 * first to 7; in the build phase it is nothing yet, and the tricks lie face
 * up on the felt. Line 2 is the game's events (events/whist.ts).
 */
export function whistStrip(game: GameState, aiLabel = 'AI'): StripParts {
  const columns: ScoreColumn[] = [
    { name: 'You', total: game.score[HUMAN], me: true },
    { name: aiLabel, total: game.score[AI] },
  ];
  return { columns, target: TARGET };
}

/** German Whist review: the sentence for the position being looked at. */
export function whistReviewPrimary(
  state: GameState,
  shownTrick: Trick | null,
  annotation: MoveAnalysis | null,
  line: { which: 'played' | 'best'; cardsIn: number } | null,
  aiLabel: string,
): string {
  if (shownTrick) {
    const lineTag = line ? (line.which === 'played' ? ' · played line' : ' · best line') : '';
    const ledBy = shownTrick.leader === HUMAN ? 'you led' : `${aiLabel} led`;
    const taker = shownTrick.winner === HUMAN ? 'you take it' : `${aiLabel} takes it`;
    return `Trick ${state.tricks.length}${lineTag} · ${ledBy} ${cardName(shownTrick.cards[0])}, ${cardName(shownTrick.cards[1])} follows · ${taker}`;
  }
  const who = state.turn === HUMAN ? 'your' : `${aiLabel}'s`;
  const what = state.trick.length === 0 ? 'lead' : 'play';
  const trickNo = state.tricks.length + 1;
  if (line && line.cardsIn > 0) {
    const which = line.which === 'played' ? 'played line' : 'best line';
    return `Trick ${trickNo} · ${which} · ${who} ${what}, both sides perfect from here`;
  }
  if (!annotation) return `Trick ${trickNo} · ${who} ${what} (build phase, not graded)`;
  const played = cardName(annotation.played);
  const glyph = MARK_GLYPH[annotation.mark];
  const ends = (f: readonly [number, number]) => `you ${f[0]} – AI ${f[1]}`;
  if (annotation.mark === 'best') return `Trick ${trickNo} · ${who} ${what}: ${played} ends ${ends(annotation.playedFinal)} with best play. Best.`;
  const names = annotation.best.map(cardName);
  const best = names.length > 3 ? `${names.slice(0, 3).join(', ')} or ${names.length - 3} others` : names.join(' or ');
  return `Trick ${trickNo} · ${who} ${what}: ${played}${glyph} ends ${ends(annotation.playedFinal)}; ${best} ends ${ends(annotation.bestFinal)}. ${MARK_LABEL[annotation.mark]}.`;
}
