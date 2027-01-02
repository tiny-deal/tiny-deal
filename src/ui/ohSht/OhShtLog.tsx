// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Oh Sh*t log sheet: the score sheet the owner's table keeps on paper (docs/plans/20-oh-sht.md), then the whole
 * game, hand by hand (events/EventLog.tsx).
 *
 * Plain (the owner, 2026-10-24: the paper sheet's 1 in front of a made bid and its struck-through misses were
 * *"too cute"*): a row a hand, its size and trump on the left, each seat's bid with its running total beside it, a
 * made bid a little brighter than a missed one. The hand being played shows its bids so far.
 */
import type { CSSProperties } from 'react';
import { SUIT_SYMBOL, type Suit } from '../../engine/cards';
import { handSizes, trumpOf, type OhShtState } from '../../engine/ohSht';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { SEAT_NAME, seatsOf } from './useOhSht';

export function OhShtLog({ game, story, names, settled }: { game: OhShtState; story: Story; names: readonly string[]; settled: boolean }) {
  const sizes = handSizes(game.rules);
  return (
    <>
      <OhShtSheet game={game} settled={settled} />
      <EventLog
        story={story}
        names={names}
        seats={game.rules.seats}
        after={
          <p className="hint">
            Bid how many tricks you will take, then take exactly that many:{' '}
            {game.rules.scoring === 'glassman'
              ? 'every trick scores 1, and a made bid 10 more, or for a made zero, 5 plus the cards dealt.'
              : 'a made bid scores 10 plus the bid, a missed one nothing.'}{' '}
            The Dealer bids last and may not
            make the bids add up to the tricks. {sizes[0] === 1 ? 'One card' : 'Three cards'} each, up to {WORDS[sizes[sizes.length - 1]!]}: {sizes.length} hands.{sizes[sizes.length - 1]! * game.rules.seats === 52 && ' The last deals the whole pack, so it has no trump.'}
          </p>
        }
      />
    </>
  );
}

/** The most cards a hand has, in words. */
const WORDS: Readonly<Record<number, string>> = { 8: 'eight', 10: 'ten', 13: 'thirteen' };

const total = (n: number) => (n < 0 ? `−${-n}` : String(n));

function OhShtSheet({ game, settled }: { game: OhShtState; settled: boolean }) {
  const seats = seatsOf(game);
  const run = seats.map(() => 0);
  // A hand's result is written in once its last trick has swept (rule 3): until then it is the hand being played.
  const shownResults = game.phase === 'handOver' || game.phase === 'over' ? (settled ? game.results : game.results.slice(0, -1)) : game.results;
  const live = !(game.phase === 'over' && settled);
  return (
    <section>
      <h3 className="sheet__section-title">Score · {handSizes(game.rules).length} hands</h3>
      <div className="scoresheet ossheet" style={{ '--cols': seats.length } as CSSProperties} role="table" aria-label="Score by hand">
        <span className="scoresheet__hd" role="columnheader" aria-label="Cards and trump" />
        {seats.map((s) => (
          <span key={s} className={`scoresheet__hd ${s === 0 ? 'scoresheet__hd--me' : ''}`} role="columnheader">
            {SEAT_NAME[s]}
          </span>
        ))}
        {shownResults.map((r) => (
          <Row
            key={r.handIndex}
            size={r.size}
            trump={trumpOf(r)}
            cells={r.seats.map((x, i) => ({ bid: x.bid, made: x.made, total: (run[i] = run[i]! + x.points) }))}
          />
        ))}
        {live && (
          <Row
            size={game.size}
            trump={trumpOf(game)}
            cells={seats.map((s) => ({ bid: game.bids[s], made: null, total: null }))}
          />
        )}
      </div>
    </section>
  );
}

function Row({ size, trump, cells }: { size: number; trump: Suit | null; cells: readonly { bid: number | null; made: boolean | null; total: number | null }[] }) {
  return (
    <>
      <span className="scoresheet__n ossheet__n" role="rowheader" aria-label={`${size} cards, ${trump ? SUIT_SYMBOL[trump] : 'no'} trump`}>
        {size}
        <span className={`ossheet__trump ${trump === 'H' || trump === 'D' ? 'ossheet__trump--red' : ''}`}>{trump ? SUIT_SYMBOL[trump] : '–'}</span>
      </span>
      {cells.map((c, i) => (
        <span key={i} className="scoresheet__cell ossheet__cell" role="cell">
          <span
            className={`ossheet__bid ${c.made === true ? 'ossheet__bid--made' : c.made === false ? 'ossheet__bid--missed' : ''}`}
            aria-label={c.bid === null ? undefined : c.made === null ? `bid ${c.bid}` : c.made ? `made ${c.bid}` : `missed ${c.bid}`}
          >
            {c.bid ?? ''}
          </span>
          <span className="ossheet__total">{c.total === null ? '' : total(c.total)}</span>
        </span>
      ))}
    </>
  );
}
