// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The log: the whole game, hand by hand (docs/design.md → the log). Mixed, as
 * the owner chose (2026-10-05): what was said or done (a pass, a bid, a
 * score) as chips, line 2's own; the tricks as a plain table, a column per
 * seat, you first then round the table, like Bridge's trick table: ▸ on the
 * card led, the winning card underlined. Set accounting-style: the lead mark
 * has a gutter of its own and every card is right-aligned in its column, so
 * no mark ever nudges a card out of line with the cards above it.
 */
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import type { Card } from '../../engine/cards';
import { CardText, SuitMark } from '../CardView';
import type { Chip, LogEvent, Part, Story } from './model';

export function PartText({ parts, names }: { parts: readonly Part[]; names: readonly string[] }) {
  return (
    <>
      {parts.map((p, i) =>
        typeof p === 'string' ? (
          <span key={i}>{p}</span>
        ) : 'card' in p ? (
          <CardText key={i} card={p.card} />
        ) : 'suit' in p ? (
          <SuitMark key={i} suit={p.suit} />
        ) : (
          <span key={i} className="ev__who">
            {names[p.seat] ?? '?'}
          </span>
        ),
      )}
    </>
  );
}

/** One thing that happened, as a chip: who, then what. */
export function ChipView({ chip, names }: { chip: Chip; names: readonly string[] }) {
  return (
    <span className={`ev ${chip.tone ? `ev--${chip.tone}` : ''}`}>
      {chip.seat !== undefined && <span className="ev__who">{names[chip.seat] ?? '?'}</span>}
      <span className="ev__what">
        <PartText parts={chip.parts} names={names} />
      </span>
    </span>
  );
}

interface Row {
  trick: number;
  cells: Map<number, { card: Card; lead: boolean; won: boolean }>;
  note?: readonly Part[];
}
type Block =
  | { kind: 'phase'; name: string }
  | { kind: 'chips'; chips: Chip[] }
  | { kind: 'tricks'; rows: Row[]; head: boolean }
  | { kind: 'scored'; chips: readonly Chip[] };
interface Section {
  hand: number;
  parts: readonly Part[];
  blocks: Block[];
}

/** The events, gathered into hands, each hand's into phases, chips and trick tables. */
function sections(events: readonly LogEvent[]): Section[] {
  const out: Section[] = [];
  let cur: Section | null = null;
  let headed = false;
  const last = () => cur!.blocks[cur!.blocks.length - 1];
  const rowFor = (trick: number): Row => {
    let b = last();
    if (b?.kind !== 'tricks') {
      b = { kind: 'tricks', rows: [], head: !headed };
      headed = true;
      cur!.blocks.push(b);
    }
    let row = b.rows.find((r) => r.trick === trick);
    if (!row) {
      row = { trick, cells: new Map() };
      b.rows.push(row);
    }
    return row;
  };
  for (const e of events) {
    if (e.kind === 'hand') {
      cur = { hand: e.hand, parts: e.parts, blocks: [] };
      headed = false;
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    switch (e.kind) {
      case 'phase':
        cur.blocks.push({ kind: 'phase', name: e.name });
        headed = false;
        break;
      case 'chip': {
        if (e.line2Only) break;
        const b = last();
        if (b?.kind === 'chips') b.chips.push(e.chip);
        else cur.blocks.push({ kind: 'chips', chips: [e.chip] });
        break;
      }
      case 'play':
        rowFor(e.trick).cells.set(e.seat, { card: e.card, lead: false, won: false });
        break;
      case 'trick': {
        const row = rowFor(e.trick);
        for (const p of e.plays) row.cells.set(p.seat, { card: p.card, lead: p.seat === e.leader, won: p.seat === e.winner });
        row.note = e.note;
        break;
      }
      case 'scored':
        cur.blocks.push({ kind: 'scored', chips: e.chips });
        break;
    }
  }
  return out;
}

function Chips({ chips, names }: { chips: readonly Chip[]; names: readonly string[] }) {
  return (
    <div className="evs">
      {chips.map((c, i) => (
        <ChipView key={i} chip={c} names={names} />
      ))}
    </div>
  );
}

function Tricks({ block, names, seats }: { block: Extract<Block, { kind: 'tricks' }>; names: readonly string[]; seats: number }) {
  const cols = Array.from({ length: seats }, (_, s) => s);
  return (
    <div className="tt" role="table" style={{ '--seats': seats } as CSSProperties}>
      {block.head && (
        <div className="tt__row tt__row--head" role="row">
          <span role="columnheader">#</span>
          {cols.map((s) => (
            <span key={s} className="tt__cell" role="columnheader">
              <span className="tt__lead" />
              <span className="tt__card">{names[s]}</span>
            </span>
          ))}
          <span role="columnheader" />
        </div>
      )}
      {block.rows.map((r) => (
        <div key={r.trick} className="tt__row" role="row">
          <span className="tt__n" role="cell">
            {r.trick + 1}
          </span>
          {cols.map((s) => {
            const c = r.cells.get(s);
            return (
              <span key={s} className={`tt__cell ${c?.won ? 'tt__cell--won' : ''}`} role="cell">
                <span className="tt__lead" aria-label={c?.lead ? 'led' : undefined}>
                  {c?.lead ? '▸' : ''}
                </span>
                <span className="tt__card">{c ? <CardText card={c.card} /> : ''}</span>
              </span>
            );
          })}
          <span className="tt__note" role="cell">
            {r.note && <PartText parts={r.note} names={names} />}
          </span>
        </div>
      ))}
    </div>
  );
}

/** One hand's phases, chips and trick tables. */
function HandBody({ sec, names, seats }: { sec: Section; names: readonly string[]; seats: number }) {
  return (
    <>
      {sec.blocks.map((b, j) =>
        b.kind === 'phase' ? (
          <h5 key={j} className="elog__phase">
            {b.name}
          </h5>
        ) : b.kind === 'chips' ? (
          <Chips key={j} chips={b.chips} names={names} />
        ) : b.kind === 'tricks' ? (
          <Tricks key={j} block={b} names={names} seats={seats} />
        ) : (
          <div key={j}>
            <h5 className="elog__phase">Scored</h5>
            <Chips chips={b.chips} names={names} />
          </div>
        ),
      )}
    </>
  );
}

function Legend() {
  return (
    <p className="hint legend">
      <span className="tt__lead">▸</span> led the trick · <span className="legend__won">underlined</span> won it · <span className="ev ev--mine">italic</span> only you
      saw
    </p>
  );
}

/**
 * The whole game's log. Opens on the latest entry: the sheet is scrolled so
 * the last line is in view (docs/design.md: it opens at the bottom).
 */
export function EventLog({ story, names, seats, after }: { story: Story; names: readonly string[]; seats: number; after?: ReactNode }) {
  const end = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, []);
  const all = sections(story.events);
  return (
    <section className="elog" aria-label="The game so far">
      {all.map((sec, i) => (
        <div key={`${sec.hand}:${i}`} className="elog__hand">
          <h4 className="elog__head">
            <PartText parts={sec.parts} names={names} />
          </h4>
          <HandBody sec={sec} names={names} seats={seats} />
        </div>
      ))}
      <Legend />
      {after}
      <div ref={end} />
    </section>
  );
}

/**
 * The log under the scoreboard, on a wide screen (docs/design.md: the strip
 * beside the felt). A whole game is long, so a finished hand is one line, its
 * heading and what it came to, which opens to the hand; the hand being played
 * is shown whole. It keeps to its latest line as the game goes, unless you
 * have scrolled up to read.
 */
export function SideLog({ story, names, seats }: { story: Story; names: readonly string[]; seats: number }) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const all = sections(story.events);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [story]);
  const onScroll = () => {
    const el = box.current;
    if (el) pinned.current = el.scrollHeight - el.clientHeight - el.scrollTop < 24;
  };
  return (
    <div className="sidelog" ref={box} onScroll={onScroll} aria-label="The game so far">
      {all.map((sec, i) => {
        const last = i === all.length - 1;
        const head = (
          <span className="elog__head">
            <PartText parts={sec.parts} names={names} />
          </span>
        );
        if (last) {
          return (
            <div key={`${sec.hand}:${i}`} className="elog__hand sidelog__hand--live">
              {head}
              <HandBody sec={sec} names={names} seats={seats} />
            </div>
          );
        }
        const result = sec.blocks.flatMap((b) => (b.kind === 'scored' ? b.chips : []));
        return (
          <details key={`${sec.hand}:${i}`} className="elog__hand sidelog__hand">
            <summary>
              {head}
              {result.length > 0 && <Chips chips={result} names={names} />}
            </summary>
            <HandBody sec={{ ...sec, blocks: sec.blocks.filter((b) => b.kind !== 'scored') }} names={names} seats={seats} />
          </details>
        );
      })}
      <Legend />
    </div>
  );
}
