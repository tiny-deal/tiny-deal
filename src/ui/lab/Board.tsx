// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The analysis board (docs/lab-dashboard.md, Analysis): one position with both hands open, seen from South (the
 * owner's convention, 2026-10-12): North's hand above, the trump, the stock's face-up card, the trick and the
 * scoring tricks between them, South's hand below. Shared by Analysis and the game books; whatever goes under
 * it (the steps) is its children.
 */
import type { ReactNode } from 'react';
import type { GameState, PlayerId } from '../../engine/germanWhist';
import type { Card } from '../../engine/cards';
import { CardChip, suitGlyph, suitName } from './CardChip';
import { compass, Who } from './TrickLog';

export function Board({ state: s, south, agents, mover, nextCard, over, label, children }: { state: GameState; south: PlayerId; agents: readonly string[]; mover: PlayerId | null; nextCard: Card | null; over: boolean; label: string; children?: ReactNode }) {
  const building = s.phase === 'build';
  const trickNo = s.tricks.length + 1;
  const north = (1 - south) as PlayerId;
  return (
    <div className="aboard" aria-label={label}>
      <Hand seat={north} pos="N" state={s} agent={agents[north]!} mover={mover === north} nextCard={nextCard} />
      <div className="aboard__middle">
        <div className="aboard__cell">
          <span className="aboard__label">Trump</span>
          <span className={`aboard__trump cchip--${suitName(s.trump)}`}>{suitGlyph(s.trump)}</span>
        </div>
        <div className="aboard__cell">
          <span className="aboard__label">{building ? `Stock · ${s.stock.length}` : 'Stock'}</span>
          {s.stock[0] ? <CardChip card={s.stock[0]} trump={s.trump} /> : <span className="hint">gone</span>}
        </div>
        <div className="aboard__cell aboard__cell--trick">
          <span className="aboard__label">{building ? `Building · trick ${Math.min(trickNo, 13)} of 13` : `Scoring · trick ${Math.min(trickNo - 13, 13)} of 13`}</span>
          <span className="aboard__trick">
            {s.trick.length ? (
              <>
                <span className="hint">{compass(s.leader, south)}</span> {s.trick.map((c) => <CardChip key={c} card={c} trump={s.trump} />)}
              </>
            ) : (
              <span className="hint">{over ? 'game over' : 'to lead'}</span>
            )}
          </span>
        </div>
        <div className="aboard__cell">
          <span className="aboard__label">Scoring tricks</span>
          <span className="mono">
            S {s.score[south]} – {s.score[north]} N
          </span>
        </div>
      </div>
      <Hand seat={south} pos="S" state={s} agent={agents[south]!} mover={mover === south} nextCard={nextCard} />
      {children}
    </div>
  );
}

function Hand({ seat, pos, state, agent, mover, nextCard }: { seat: PlayerId; pos: string; state: GameState; agent: string; mover: boolean; nextCard: Card | null }) {
  return (
    <div className={`ahand ${mover ? 'ahand--mover' : ''}`}>
      <span className="ahand__who">
        <span className="mono">
          <Who pos={pos}>{agent}</Who>
        </span>{' '}
        <span className="hint">
          {seat === 0 ? 'led first' : 'followed first'}
          {mover ? ' · to play' : ''}
        </span>
      </span>
      <span className="ahand__cards">
        {state.hands[seat].map((c) => (
          <CardChip key={c} card={c} mark={mover && c === nextCard} trump={state.trump} />
        ))}
      </span>
    </div>
  );
}
