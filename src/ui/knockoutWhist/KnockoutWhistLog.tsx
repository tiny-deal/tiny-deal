// SPDX-License-Identifier: AGPL-3.0-or-later
/** Knockout Whist's log sheet: who took what in each hand and where they went out, then the whole game, hand by hand. */
import type { CSSProperties } from 'react';
import { sizeOf, type KnockoutWhistState, type Seat } from '../../engine/knockoutWhist';
import { SuitMark } from '../CardView';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import type { Suit } from '../../engine/cards';
import { SEAT_NAME, seatsOf } from './useKnockoutWhist';

export function KnockoutWhistLog({ game, story, names }: { game: KnockoutWhistState; story: Story; names: readonly string[] }) {
  return (
    <>
      <Hands game={game} />
      <EventLog
        story={story}
        names={names}
        seats={game.rules.seats}
        after={<p className="hint">Take a trick to stay in: with none, you are out.{DOG[game.rules.dog]} Each hand is a card shorter, and whoever took the most tricks names its trump. The last one in wins.</p>}
      />
    </>
  );
}

/** What the Dog's Life adds, by the table's rule. */
const DOG = {
  off: '',
  card: ' The first to take none gets a dog’s life: one card in the next hand, to play in any trick, and only a trick with it keeps them in.',
  safe: ' Nobody goes out on the first hand.',
};

/** A row a hand: its cards and trump, and each seat's tricks. A seat is *Out* in the hand that knocked it out, and blank after. */
function Hands({ game }: { game: KnockoutWhistState }) {
  return (
    <section>
      <h3 className="sheet__section-title">Tricks · the last one in wins</h3>
      <div className="scoresheet knockout-whist-sheet" style={{ '--cols': game.rules.seats } as CSSProperties} role="table" aria-label="Tricks by hand">
        <span className="scoresheet__hd" role="columnheader" aria-label="Cards and trump" />
        {seatsOf(game).map((s) => (
          <span key={s} className={`scoresheet__hd ${s === 0 ? 'scoresheet__hd--me' : ''}`} role="columnheader">
            {SEAT_NAME[s]}
          </span>
        ))}
        {game.results.map((r) => (
          <Row key={r.handIndex} size={r.size} trump={r.trump} cells={r.tricks.map((n, i) => (n === null ? '' : n === 0 ? (r.spared.includes(i as Seat) ? 'Spared' : 'Out') : String(n)))} />
        ))}
        {(game.phase === 'play' || game.phase === 'trump') && <Row size={sizeOf(game.handIndex)} trump={game.trump} cells={seatsOf(game).map(() => '')} />}
      </div>
    </section>
  );
}

function Row({ size, trump, cells }: { size: number; trump: Suit | null; cells: readonly string[] }) {
  return (
    <>
      <span className="scoresheet__n knockout-whist-sheet__n" role="rowheader">
        {size}
        <span className="knockout-whist-sheet__trump">{trump && <SuitMark suit={trump} />}</span>
      </span>
      {cells.map((c, i) => (
        <span key={i} className={`scoresheet__cell ${c === 'Out' || c === 'Spared' ? 'knockout-whist-sheet__out' : ''}`} role="cell">
          <span className="scoresheet__total">{c}</span>
        </span>
      ))}
    </>
  );
}
