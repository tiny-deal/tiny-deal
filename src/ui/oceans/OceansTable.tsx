// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Ocean’s Eleven table. No hands: each seat has a deck, face down, and a row of the cards it has turned up this
 * hand, laid left to right, each card set down a little askew. A row holds ten cards to a line, then starts a line
 * under it, up to three; past thirty, the three lines share the row out and tighten (a row past twenty is about one
 * hand in seven hundred, and a row can in principle hold all 52). From its first card, the cards that
 * do not show the row's best hand are greyed (the owner, 2026-12-21), and the grey is settled as each card leaves its
 * deck, not when it lands: the card flies already grey or not, and the rows' other cards change with it.
 *
 * The table is laid as two people sitting across from each other lay it (design review round 15): each seat's own
 * things are at its own edge, its deck at its right hand and its two stacks of finished hands at its left (face up the
 * hands it won, face down the hands it lost; the owner, 2026-12-09), its name between them. Its row lies in front of
 * that, centred, the cards closing up to make room as one lands; a row's first line is the one nearest the middle, and
 * a longer row's other lines are laid back towards its owner. Each row's poker hand is written on the felt on the
 * side facing the other row, and how a hand ended between the two. The other seat's pack has a back of another
 * colour, so the two packs read as two. Your choices, draw or fold, are on the felt over your name.
 *
 * Both packs are whole 52s, so the same card can lie in both rows: cards are named here by seat and place in the row,
 * never by the card alone (the kit's hidden set is by card, so this table keeps its own count of what has landed).
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { Card } from '../../engine/cards';
import { bothOwe, other, type Seat } from '../../engine/oceans';
import { compareRows, rowCaption } from '../../engine/poker';
import { CardBack, CardView } from '../CardView';
import { jitter, Pack, SeatName } from '../kit/Kit';
import { gatherPacket } from '../kit/trickMotion';
import { lieOf, useFlipChildren } from '../motion/Motion';
import { useTableMotion } from '../motion/useTableMotion';
import { bestOf, isQuick, SEAT_NAME, YOU, type OceansController, type Rows } from './useOceans';
import { handEnd } from './narration';

const OPP: Seat = 1;
const POSITION: Record<Seat, 'bottom' | 'top'> = { 0: 'bottom', 1: 'top' };

/** How many of each row's cards have landed: null when all have. */
type Landed = readonly [number, number] | null;

/** Cards to a line before a row wraps, and the lines a row has (the CSS reserves both, rule 1). */
const PER_LINE = 10;
const LINES = 3;

/** Where card `i` of a row of `n` sits: its line, its place in the line, and the line's length. */
export function rowPlace(i: number, n: number): { line: number; at: number; per: number } {
  const per = Math.max(PER_LINE, Math.ceil(n / LINES));
  return { line: Math.floor(i / per), at: i % per, per };
}

/** How a card lies once it lands: a small tilt and nudge of its own, steady for that seat's place in the row. */
export function lie(seat: Seat, i: number, hand: number): { tilt: number; dx: number; dy: number } {
  const k = hand * 61 + seat * 29 + i;
  return { tilt: jitter(k, 7) * 2.6, dx: jitter(k, 8) * 2, dy: jitter(k, 9) * 2.5 };
}

export function OceansTable({ c }: { c: OceansController }) {
  const { game, held, yourTurn, canConcede, canFlip, readyShown, event, dealing, toDeal, undealt, settled } = c;
  const root = useRef<HTMLElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const theirRowRef = useRef<HTMLDivElement>(null);
  const { motion, timing, rect } = useTableMotion(root, rowRef);
  // A row is centred, so its cards close up when one more is laid: the other row's slide like yours (the hook above).
  useFlipChildren(theirRowRef, timing.settle + 120);
  const [landed, setLanded] = useState<Landed>(null);
  /** How many of each row's cards have left their deck: the grey is settled as a card leaves, not as it lands. */
  const [departed, setDeparted] = useState<Landed>(null);
  /** The last hand's rows have been swept off: draw them no more, though they are still held. */
  const [swept, setSwept] = useState(false);
  /** A deck ran out: how many of the hands decided at once are still flying to their stack. */
  const [finishing, setFinishing] = useState(0);

  /** Where the hand `h` places up a stack lies: across the one under it, a little higher (oceans.css, .oepile__hand). */
  const onStack = (stack: 'won' | 'lost', seat: Seat, h: number) => {
    const spot = rect(`${stack}-${seat}`);
    return { rect: spot && { ...spot, x: spot.x + h * 1.2, y: spot.y - h * 1.6 }, angle: h % 2 === 1 ? 90 : 0 };
  };

  // Reset first (rule 2): a new game shows everything that is there.
  useLayoutEffect(() => {
    setLanded(null);
    setDeparted(null);
    setSwept(false);
    setFinishing(0);
  }, [game.seed]);

  // Once nothing is moving, everything there is shown: a safety net for a room's jump, which flies nothing.
  useEffect(() => {
    if (settled && held === null) {
      setLanded(null);
      setDeparted(null);
    }
  }, [settled, held]);

  // Layout effect: a card a flight carries must be hidden before the frame that first holds it is painted (rule 4).
  useLayoutEffect(() => {
    if (!event) return;
    const e = event.event;
    switch (e.kind) {
      case 'flips': {
        setSwept(false);
        const from = e.from;
        setLanded(from);
        const step = Math.round(timing.play * 0.7);
        setDeparted(from);
        const delayOf = (seat: Seat, i: number) => (i - from[seat]) * step + (seat === OPP ? 40 : 0);
        const flights: { seat: Seat; i: number; card: Card; delay: number }[] = [];
        for (const seat of [0, 1] as Seat[]) for (let i = from[seat]; i < e.rows[seat].length; i++) flights.push({ seat, i, card: e.rows[seat][i]!, delay: delayOf(seat, i) });
        /** Each row as it stands when a card leaves at `at`: every card whose flight has started by then. */
        const leftBy = (seat: Seat, at: number) => from[seat] + flights.filter((f) => f.seat === seat && f.delay <= at).length;
        // Wait a frame, so the row has laid its new places out to fly to.
        window.requestAnimationFrame(() =>
          flights.forEach((f) => {
            const mine = e.rows[f.seat].slice(0, leftBy(f.seat, f.delay));
            const theirs = e.rows[other(f.seat)].slice(0, leftBy(other(f.seat), f.delay));
            const grey = !bestOf(mine, theirs, game.rules.wild).has(f.i);
            window.setTimeout(
              () =>
                setDeparted((d) => {
                  if (d === null) return null;
                  const next: [number, number] = [d[0], d[1]];
                  next[f.seat] = Math.max(next[f.seat], f.i + 1);
                  return next;
                }),
              f.delay,
            );
            void motion
              .fly({
                card: f.card,
                from: rect(`deck-${f.seat}`),
                to: rect(`row-${f.seat}-${f.i}`),
                kind: 'deal',
                delay: f.delay,
                seed: event.seq * 7 + f.i + f.seat * 3,
                look: [f.seat === OPP ? 'oe-theirs' : '', grey ? 'oe-grey' : ''].join(' ').trim() || undefined,
                fromAngle: 0,
                toAngle: lie(f.seat, f.i, tableHand).tilt,
              })
              .then(() =>
                setLanded((l) => {
                  if (l === null) return null;
                  const next: [number, number] = [l[0], l[1]];
                  next[f.seat] = Math.max(next[f.seat], f.i + 1);
                  return next;
                }),
              );
          }),
        );
        break;
      }
      case 'gather': {
        // Each row onto its own seat's stacks, as every game takes a trick away: the row squares up over the card laid
        // last, turns face down if it lost, and goes as one packet to lie across the hand under it.
        const won = lastPlayed?.winner ?? null;
        const packets = ([0, 1] as Seat[]).map((seat) => {
          const up = won === seat;
          const cards = e.rows[seat].map((card, i) => {
            const slot = root.current?.querySelector<HTMLElement>(`[data-anchor="row-${seat}-${i}"]`);
            const l = lieOf(slot);
            const grey = !!slot && !slot.classList.contains('oerow__slot--best');
            const look = [seat === OPP ? 'oe-theirs' : '', grey ? 'oe-grey' : ''].join(' ').trim() || undefined;
            // Greyed on the row, plain on the stack: it clears on the way.
            return { card, from: l?.rect ?? null, angle: l?.angle ?? 0, look, toFace: grey && up ? ('table' as const) : undefined };
          });
          const last = cards[cards.length - 1];
          const to = onStack(up ? 'won' : 'lost', seat, up ? stacks[seat]!.won.length : stacks[seat]!.lost.length);
          return { cards, via: last?.from ?? null, viaAngle: last?.angle ?? 0, to, up };
        });
        // Everything is measured; now the rows' own cards give way to the ones in the air.
        setSwept(false);
        setLanded([0, 0]);
        setDeparted([0, 0]);
        void Promise.all(
          packets.map((p) => gatherPacket({ motion, cards: p.cards, via: p.via, viaAngle: p.viaAngle, to: () => p.to, turn: !p.up, top: 1, duration: timing.gather, seq: event.seq })),
        ).then(() => setSwept(true));
        break;
      }
      case 'finish': {
        // The hands left once a deck is out: a card each from the other deck, quickly, straight onto its winner's
        // stack, face up.
        setFinishing(e.hands.length);
        const step = Math.round(timing.play * 0.35);
        e.hands.forEach((r, k) => {
          const seat = r.winner!;
          const to = onStack('won', seat, stacks[seat]!.won.length + e.hands.slice(0, k).filter((h) => h.winner === seat).length);
          void motion
            .fly({ card: r.rows[seat][0]!, from: rect(`deck-${seat}`), to: to.rect, kind: 'deal', delay: k * step, seed: event.seq + k, look: seat === OPP ? 'oe-theirs' : undefined, fromAngle: 0, toAngle: to.angle })
            .then(() => setFinishing((n) => Math.max(0, n - 1)));
        });
        break;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.seq]);

  // The hands decided at once when a deck ran out never lie on the rows: the table keeps the hand that ran it out.
  const played = game.results.filter((r) => !isQuick(r));
  const lastPlayed = played[played.length - 1];
  const finished = (game.phase === 'handOver' || game.phase === 'over') && lastPlayed !== undefined;
  const rows: Rows = held ?? (finished ? lastPlayed.rows : game.rows);
  /** The hand whose cards are on the rows, for how each one lies. */
  const tableHand = held !== null ? game.handIndex - 1 : finished ? lastPlayed.handIndex : game.handIndex;
  const shown = (seat: Seat) => (undealt || (held !== null && swept) ? 0 : landed === null ? rows[seat].length : Math.min(landed[seat], rows[seat].length));
  /** Cards that have left a deck but not yet landed in a row are still in the deck, as far as the table shows. */
  // The hands decided at once when a deck ran out: never on the rows, and on the stacks only once flown there.
  const quick = game.results.filter(isQuick);
  const quickFlying = (seat: Seat) => quick.slice(quick.length - finishing).filter((r) => r.winner === seat).length;
  const inFlight = (seat: Seat) => (held !== null ? game.rows[seat].length : rows[seat].length - shown(seat)) + quickFlying(seat);
  const deckCount = (seat: Seat) => (undealt ? 52 : game.decks[seat].length + inFlight(seat));
  // The finished hands on each seat's stacks. A hand's rows reach them only once swept: the hand just over is still
  // on the table, and so is the one being swept off.
  const stacked = played.length - (finished ? 1 : 0) - (held !== null && !swept ? 1 : 0);
  const stacks = useMemo(() => {
    // Hand by hand: a won hand by its cards (the last laid is on top), a lost one by how many.
    const out = [0, 1].map(() => ({ won: [] as (readonly Card[])[], lost: [] as number[] }));
    const onStacks = [...played.slice(0, Math.max(0, stacked)), ...quick.slice(0, quick.length - finishing)];
    for (const r of onStacks)
      for (const seat of [0, 1] as Seat[]) {
        if (r.winner === seat) out[seat]!.won.push(r.rows[seat]);
        else if (r.rows[seat].length > 0) out[seat]!.lost.push(r.rows[seat].length);
      }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.results, stacked, finishing]);

  // What each row shows of itself: only the cards landed count, so a caption never tells before the card has.
  const visible = (seat: Seat) => rows[seat].slice(0, shown(seat));
  const leaving = (seat: Seat) => (departed === null ? visible(seat) : rows[seat].slice(0, Math.max(shown(seat), Math.min(departed[seat], rows[seat].length))));
  const v0 = visible(0);
  const v1 = visible(1);
  const ahead: Seat | null = v0.length === 0 || v1.length === 0 ? null : (() => {
    const cmp = compareRows(v0, v1, game.rules.wild);
    return cmp > 0 ? 0 : cmp < 0 ? 1 : null;
  })();
  const owe = bothOwe(game.phase) && settled && !undealt && toDeal === null && game.phase !== 'over';
  const waitingOn = (seat: Seat) => toDeal === seat || (toDeal === null && !dealing && settled && ((game.phase === 'play' && game.turn === seat) || (owe && !readyShown[seat])));

  const seatName = (seat: Seat) => (
    <SeatName
      name={seat === YOU ? 'You' : SEAT_NAME[seat]}
      seat={seat}
      dealer={toDeal === seat}
      waiting={waitingOn(seat)}
    >
    </SeatName>
  );

  /** One stack of finished hands, each hand a bundle lying across the one under it, as tricks do in Euchre. */
  const stack = (anchor: string, label: string, hands: readonly (Card | null)[]) => (
    <div className="oepile" aria-label={label}>
      <div className="oepile__spot" data-anchor={anchor} />
      {hands.length === 0 ? (
        <div className="slot" />
      ) : (
        hands.map((top, h) => (
          <span key={h} className={`oepile__hand ${h < hands.length - 1 ? 'kit-flat' : ''}`} style={{ '--h': h, '--cross': h % 2 } as CSSProperties}>
            {top ? <CardView card={top} size="table" /> : <CardBack size="table" />}
          </span>
        ))
      )}
    </div>
  );

  const piles = (seat: Seat) => {
    const { won, lost } = stacks[seat]!;
    const whose = seat === YOU ? 'Your' : `${SEAT_NAME[seat]}’s`;
    const cards = (hands: readonly number[]) => hands.reduce((a, b) => a + b, 0);
    return (
      <div className={`oepiles ${seat === OPP ? 'oe-theirs' : ''}`}>
        {stack(
          `won-${seat}`,
          `${whose} hands won: ${won.length} hands, ${cards(won.map((h) => h.length))} cards, face up`,
          won.map((h) => h[h.length - 1] ?? null),
        )}
        {stack(`lost-${seat}`, `${whose} hands lost: ${lost.length} hands, ${cards(lost)} cards, face down`, lost.map(() => null))}
      </div>
    );
  };

  /** A seat's deck, and beside it, written on the felt, what is left in it and whether its owner is ready to turn one. */
  const deck = (seat: Seat) => {
    const count = deckCount(seat);
    const ready = owe && readyShown[seat];
    return (
      <div className="oedeckcol">
        <div
          className={`oedeck ${ready ? 'oedeck--ready' : ''} ${seat === OPP ? 'oe-theirs' : ''}`}
          data-anchor={`deck-${seat}`}
          aria-label={`${seat === YOU ? 'Your' : `${SEAT_NAME[seat]}’s`} deck: ${count} cards${ready ? ', ready' : ''}`}
        >
          {count > 0 ? (
            <Pack count={count}>
              {/* The top card, under its owner's thumb: turned a little off the pack once they are ready. */}
              <span className="oedeck__top kit-flat" aria-hidden="true">
                <CardBack size="table" />
              </span>
            </Pack>
          ) : (
            <div className="slot" />
          )}
          <span className="oedeck__tell">
            <span className="oedeck__count">{count}</span>
            {/* Its line is held whether or not it is said, so saying it moves nothing (rule 1). */}
            <span className={`oedeck__ready ${ready ? 'oeready' : ''}`} aria-hidden={!ready}>
              ready
            </span>
          </span>
        </div>
      </div>
    );
  };

  /** A seat's own edge of the table: its deck at its right hand, its name, its finished hands at its left. */
  const home = (seat: Seat) => (
    <div className={`oehome oehome--${POSITION[seat]}`}>
      {deck(seat)}
      <div className="oeseat">{seatName(seat)}</div>
      {piles(seat)}
    </div>
  );

  const band = (seat: Seat) => {
    const cards = rows[seat];
    const n = shown(seat);
    const mine = visible(seat);
    // The grey is the rows as they stand once each card has left its deck (`departed`), not as they have landed.
    const best = bestOf(leaving(seat), leaving(other(seat)), game.rules.wild);
    const caption = mine.length > 0 ? rowCaption(mine, visible(other(seat)), game.rules.wild) : '';
    const { per } = rowPlace(0, cards.length);
    return (
      <div className={`oeband oeband--${POSITION[seat]}`}>
        <div
          ref={seat === YOU ? rowRef : theirRowRef}
          className="oerow"
          data-anchor={`row-${seat}`}
          style={{ '--per': per, '--cols': Math.max(1, Math.min(cards.length, per)), '--lines': Math.max(1, Math.ceil(cards.length / per)) } as CSSProperties}
          aria-label={`${seat === YOU ? 'Your' : `${SEAT_NAME[seat]}’s`} row`}
        >
          {cards.map((card, i) => {
            const at = rowPlace(i, cards.length);
            const l = lie(seat, i, tableHand);
            return (
              <div
                key={i}
                className={`oerow__slot ${best.has(i) ? 'oerow__slot--best' : ''}`}
                data-anchor={`row-${seat}-${i}`}
                // By hand as well as place: the next hand's first card is a new card, not this one sliding over.
                data-flip-key={`${tableHand}-${i}`}
                style={{ '--at': at.at, '--line': at.line, '--tilt': `${l.tilt.toFixed(2)}deg`, '--dx': `${l.dx.toFixed(1)}px`, '--dy': `${l.dy.toFixed(1)}px` } as CSSProperties}
              >
                <CardView card={card} size="table" ghost={i >= n} />
              </div>
            );
          })}
        </div>
        <div className={`oecaption ${ahead === seat ? 'oecaption--ahead' : ''}`} aria-live="polite">
          {caption}
        </div>
      </div>
    );
  };

  const over = game.phase === 'over';
  // How the hand ended, in the middle of the felt: only once nothing moves (the last card has landed) and until the
  // rows are swept off for the next hand.
  const ending = finished && held === null && settled && !undealt ? handEnd(game) : null;
  return (
    <section ref={root} className="table kit oetable" aria-label="Ocean’s Eleven table">
      {home(OPP)}
      {band(OPP)}
      <div className="oemiddle">
        <div className="oenote" aria-live="polite">
          {ending && (
            <>
              <span className="oenote__what">{ending.what}</span>
              {ending.who && <span className="oenote__who">{ending.who}</span>}
            </>
          )}
        </div>
      </div>
      {band(YOU)}
      <div className="oeactions">
        {over || held !== null || toDeal !== null ? null : owe ? (
          canFlip && (
            <button type="button" className="btn btn--primary btn--play" onClick={c.flip}>
              Flip
            </button>
          )
        ) : yourTurn ? (
          <>
            <button type="button" className="btn btn--primary btn--play" onClick={c.dealCard}>
              Draw
            </button>
            {canConcede && (
              <button type="button" className="btn" onClick={c.concede}>
                Fold
              </button>
            )}
          </>
        ) : null}
      </div>
      {home(YOU)}
    </section>
  );
}

