// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A German Whist game as a trick log, a trick a row, from one player's side
 * (the owner's convention, 2026-10-12): that player is South, in the middle
 * column; a card played before South's in the trick sits to the left, one
 * played after it to the right. So the row starts where the trick was led
 * (the jagged left edge is who led), and South's own card is always in one
 * column. With two players North has two columns, before and after; with
 * four, each other seat would have two, in play order either side. German
 * Whist keeps the card on offer at the left.
 *
 * The marks (CardChip): a trump is filled gold; the card that won the trick
 * has a light ring (in German Whist the winner takes the card on offer). Shared
 * by Analysis (each move a button to step to) and the Factory's cards off the
 * line (one button for the whole card, so the moves are plain).
 */
import type { ReactNode } from 'react';
import { newGame, playCard, type GameState, type PlayerId } from '../../engine/germanWhist';
import type { Card } from '../../engine/cards';
import { CardChip } from './CardChip';
import type { VaultGame } from './live';
import { useName } from './names';

/** Every position of the game, from its seed and moves on the real engine; null if they do not replay (never trusted to). */
export function replay(g: VaultGame): GameState[] | null {
  try {
    const out: GameState[] = [newGame(g.seed, 0)];
    for (const a of g.actions) out.push(playCard(out.at(-1)!, (a.action as { card: Card }).card));
    return out;
  } catch (e) {
    console.error('lab: a game that does not replay', g.id, e);
    return null;
  }
}

/** Where a seat sits, seen from `south`: the compass letter the log's headers use. Two players: South and North. */
export const compass = (seat: number, south: number) => (seat === south ? 'S' : 'N');

/** A player's name with where they sit beside it. */
export function Who({ pos, children }: { pos: string; children: ReactNode }) {
  return (
    <span className="who">
      <span className="who__pos">{pos}</span>
      {children}
    </span>
  );
}

export function TrickLog({ game: g, states, at, onPick, legend = true, south = 0 }: { game: VaultGame; states: readonly GameState[] | null; at?: number; onPick?(n: number): void; legend?: boolean; south?: PlayerId }) {
  const name = useName();
  const trump = states?.[0]?.trump;
  const rows = Array.from({ length: Math.ceil(g.actions.length / 2) }, (_, k) => k);
  const north = (1 - south) as PlayerId;
  const cell = (i: number, won: boolean, key: string) => {
    const a = g.actions[i];
    if (!a) return <span key={key} className={key === 's' ? 'amoves__s' : ''} />;
    const chip = <CardChip card={(a.action as { card: Card }).card} size="sm" trump={trump} won={won} />;
    const state = at === undefined ? '' : `${i === at ? 'amoves__move--on' : ''} ${i < at ? 'amoves__move--past' : ''}`;
    const cls = `amoves__move ${key === 's' ? 'amoves__s' : ''}`;
    return onPick ? (
      <button key={key} type="button" className={`${cls} ${state}`} onClick={() => onPick(i)} title={`${name(a.by)}${a.eval ? ', evaluated' : ''}`}>
        {chip}
      </button>
    ) : (
      <span key={key} className={`${cls} amoves__move--plain`}>
        {chip}
      </span>
    );
  };
  return (
    <div className="amoves" aria-label="Moves">
      {legend && (
        <div className="amoves__legend">
          <Who pos="S">{name(g.seats[south]!.agent)}</Who> · <Who pos="N">{name(g.seats[north]!.agent)}</Who>
        </div>
      )}
      <div className="amoves__head">
        <span />
        <span>Offer</span>
        <span title="North, when North played first">N</span>
        <span className="amoves__s" title="South">S</span>
        <span title="North, when North played second">N</span>
        <span />
      </div>
      {rows.map((k) => {
        const before = states?.[2 * k];
        const after = states?.[Math.min(states.length - 1, 2 * k + 2)];
        const winner = after?.tricks[k]?.winner;
        const offer = k < 13 ? before?.stock[0] : undefined;
        const first = g.actions[2 * k];
        const southLed = first?.seat === south;
        // South's card is the trick's first if South led, else its second; North's is the other, before or after.
        const southAt = southLed ? 2 * k : 2 * k + 1;
        const northAt = southLed ? 2 * k + 1 : 2 * k;
        const evals = [2 * k, 2 * k + 1].filter((i) => g.actions[i]?.eval).length;
        return (
          <div key={k} className={`amoves__row ${k === 13 ? 'amoves__row--scoring' : ''} ${at !== undefined && Math.floor(at / 2) === k ? 'amoves__row--on' : ''}`}>
            <span className="amoves__no hint">{k < 13 ? k + 1 : `S${k - 12}`}</span>
            <span className="amoves__offer" title={offer && winner !== undefined ? `taken by ${name(g.seats[winner]!.agent)}` : undefined}>
              {offer ? <CardChip card={offer} size="sm" trump={trump} /> : null}
            </span>
            {southLed ? <span /> : cell(northAt, winner === north, 'nb')}
            {cell(southAt, winner === south, 's')}
            {southLed ? cell(northAt, winner === north, 'na') : <span />}
            <span className="amoves__info">{evals > 0 && <span className="amoves__eval" title={`${evals} evaluated decision${evals > 1 ? 's' : ''}`} />}</span>
          </div>
        );
      })}
    </div>
  );
}
