// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Ocean’s Eleven's constructed scenes and its reference match, for its review (src/ui/stage.ts; docs/plans/21-
 * reference-matches.md). Every scene is a real game, played by the app's own AIs: the reference match
 * (scripts/reference-match.mts) at its steps, and its most crowded moment with the longest names a room allows.
 * Seats are local: 0 is you.
 */
import { applyAction, newOceansGame, type Action, type OceansState, type Seat } from '../../engine/oceans';
import reference from './reference.json';

const YOU: Seat = 0;

export interface OceansScene {
  game: OceansState;
  /** The seat the table waits on to start the next hand. */
  toDeal: Seat | null;
  yourTurn: boolean;
  /** Names written over the seats' own: a room's longest. */
  names?: Partial<Record<Seat, string>>;
  /** Seats held by people rather than AIs (a room). */
  people?: readonly Seat[];
}

/** The scenes there are, by name, for the board's script and the tests. */
export const OCEANS_SCENES = ['clutter', 'clutter-room', 'hand-end', 'next-deal', 'rows-20', 'rows-52'] as const;

/**
 * Rows longer than any game is likely to make (a row past twenty cards is about one hand in seven hundred), to show
 * the table holds them: each seat's row its pack's first `n` cards, in play, you behind. Not played: laid out.
 */
function longRows(seed: number, mine: number, theirs: number): OceansScene {
  const g = newOceansGame(seed, 1);
  const take = (seat: Seat, n: number) => g.decks[seat].slice(0, n);
  const game: OceansState = {
    ...g,
    phase: 'play',
    turn: YOU,
    rows: [take(0, mine), take(1, theirs)],
    decks: [g.decks[0].slice(mine), g.decks[1].slice(theirs)],
    score: [3, 4],
  };
  return { game, toDeal: null, yourTurn: true, names: AI_NAMES };
}

const AI_NAMES: Partial<Record<Seat, string>> = { 1: 'Leslie' };
const LONG_NAMES: Partial<Record<Seat, string>> = { 1: 'Christopher Featherstone' };

/** The reference match (scripts/reference-match.mts; docs/plans/21-reference-matches.md). */
export const OCEANS_REFERENCE = reference as { seed: number; dealer: Seat; steps: number; kinds: { kind: string; step: number }[]; crowded: number; actions: Action[] };

/** The reference match after `step` actions, as the table shows it then. */
export function oceansReplay(step: number, long: boolean): OceansScene {
  const { seed, dealer, actions } = OCEANS_REFERENCE;
  const n = Math.max(0, Math.min(step, actions.length));
  let game = newOceansGame(seed, dealer);
  for (let i = 0; i < n; i++) game = applyAction(game, actions[i]!);
  const named = long ? { names: LONG_NAMES, people: [1] as Seat[] } : { names: AI_NAMES };
  const toDeal: Seat | null = null;
  return { game, toDeal, yourTurn: game.phase === 'play' && game.turn === YOU, ...named };
}

/** The first hand's end after `from`, in the reference match: the step whose table is that hand over. */
function handEndStep(): number {
  const { seed, dealer, actions } = OCEANS_REFERENCE;
  let g = newOceansGame(seed, dealer);
  for (let i = 0; i < actions.length; i++) {
    g = applyAction(g, actions[i]!);
    if (g.phase === 'handOver' && g.results.length >= 3 && g.ready[0] === false && g.ready[1] === false) return i + 1;
  }
  return actions.length;
}

export function oceansScene(name: string): OceansScene | null {
  switch (name) {
    case 'clutter':
      return oceansReplay(OCEANS_REFERENCE.crowded, false);
    case 'clutter-room':
      return oceansReplay(OCEANS_REFERENCE.crowded, true);
    case 'hand-end':
      return { ...oceansReplay(handEndStep(), false), toDeal: null };
    case 'next-deal': {
      // Your Flip, the other ready: the hand after a hand.
      const s = oceansReplay(handEndStep(), false);
      return { ...s, game: { ...s.game, ready: [false, true] } };
    }
    case 'rows-20':
      return longRows(5, 20, 17);
    case 'rows-52':
      return longRows(5, 52, 36);
    default:
      return null;
  }
}
