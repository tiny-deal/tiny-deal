// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Knockout Whist table. Four sit at the kit's four seats: each seat's hand, its tricks on the line from it to the
 * middle, and the trick. Five or six sit at its arc of seats, as at Oh Sh*t: the others in columns across the top, the
 * trick a pile in the middle. Three things are its own, at either:
 *
 * - **What is left of the pack goes aside** once a hand is dealt, to the middle's bottom-right corner, and trump's chip
 *   lies on it all hand: under the card turned for it on the first hand, on a plain back after, once it is named. One
 *   place for trump, whoever chose it. The engine knows the turned card as the hand is dealt; the table turns it once
 *   the last dealt card has landed (rule 3).
 * - **Naming trump** is four suits in the action row, for whoever took the most tricks; the felt says why it is them.
 * - **How a seat stands**, when it is anything but simply in, is a chip in front of it. *Dog's Life* lies on the one card
 *   it is about, in the seat's hand, from the hand that spared them until the card is lost or takes a trick. *Out*, and
 *   *Pass* for as long as that trick is on the table, lie where the seat's tricks would. A Dealer's pack makes way.
 *   (*Pass* is the engine's `knock`: records keep the older word.)
 */
import { useEffect, useState } from 'react';
import { displaySorted, SUIT_NAME, SUIT_SYMBOL, SUITS } from '../../engine/cards';
import { PACK, sizeOf, sizes, type Seat } from '../../engine/knockoutWhist';
import { CardView } from '../CardView';
import { useTrumpFirst } from '../handSort';
import { ArcColumn, ArcTable, ArcTrick } from '../kit/ArcTable';
import { Pack, PhaseLabel, Tallies, Tally, TrickPile, TrumpChip, WordChip } from '../kit/Kit';
import { FourSeatTable } from '../kit/TableShell';
import { angleAt } from '../kit/trickMotion';
import { CROSS_POSITION as POSITION, TrickCross } from '../kit/TrickCross';
import { cardsPlayed, trickView, wonTricks } from '../kit/trickView';
import { useTrickEvents, useTrickTable } from '../kit/useTrickTable';
import { DOGS_LIFE, passed, standing } from './narration';
import { SEAT_NAME, seatsOf, TRUMP_TURN_MS, YOU, type KnockoutWhistController } from './useKnockoutWhist';

/** A seat at a table of four. */
type Quarter = keyof typeof POSITION;

export function KnockoutWhistTable({ c, confirm }: { c: KnockoutWhistController; confirm: boolean }) {
  const { game, shownTrick, event, dealing, toDeal, undealt } = c;
  const seats = seatsOf(game);
  /** Four seats round the table, or an arc of them. */
  const arc = seats.length > 4;
  const trumpFirst = useTrumpFirst();
  // Before the Dealer deals, nothing dealt is on the table.
  const hand = displaySorted(undealt ? [] : game.hands[YOU], game.trump, trumpFirst);
  /** The turned card: face down until the deal has landed, then turning, then up for the hand. */
  const [turned, setTurned] = useState<'down' | 'turning' | 'up'>('up');
  /** What is left of the pack: with the Dealer while they deal, then flying to its place aside. */
  const [packAt, setPackAt] = useState<'dealer' | 'moving' | 'aside'>('aside');
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand });
  const { motion, hidden, gathered, dealer, handover } = t;
  const { rect } = t.table;
  const { thrown, setThrown } = t.deal;

  // However the deal ended (a room's jump cuts its flights short), once it has the pack is aside and its card up.
  useEffect(() => {
    if (dealing || undealt) return;
    setTurned((was) => (was === 'down' ? 'up' : was));
    setPackAt('aside');
  }, [dealing, undealt]);

  const swept = event?.event.kind === 'sweep' ? event.event : null;
  const trick = arc ? trickView(0, game.trick, shownTrick) : trickView(game.handIndex, game.trick, shownTrick, swept?.plays);

  useTrickEvents(t, {
    event,
    view: trick,
    // The arc's pile carries each card's whole pose (arcPile.ts): no paper pose on top.
    posed: !arc,
    swept,
    pile: (winner) => `place-${winner}`,
    deal: (e, seq) => {
      setTurned('down');
      setPackAt('dealer');
      setThrown(0);
      return {
        perSeat: sizeOf(game.handIndex),
        sizes: sizes(game),
        mine: hand,
        from: () => rect('pack') ?? rect(`place-${e.dealer}`),
        onThrown: setThrown,
        // Everything dealt: the rest of the pack goes aside, and on the first hand the next card is turned on it.
        onAllDealt: () => {
          const from = rect('pack');
          const to = rect('aside');
          const down = () => {
            setPackAt('aside');
            setTurned('turning');
            window.setTimeout(() => setTurned('up'), TRUMP_TURN_MS);
          };
          if (!from || !to) return down();
          setPackAt('moving');
          // A side Dealer's pack lies across, and turns upright on its way.
          void motion.fly({ card: 'back', pack: PACK.length - sizes(game).reduce((n, x) => n + x, 0), from, to, fromAngle: angleAt(t.root.current, 'pack'), fromElev: 'flat', kind: 'gather', seed: seq + 99 }).then(down);
        },
      };
    },
  });

  const left = PACK.length - (thrown ?? sizes(game).reduce((n, x) => n + x, 0));

  /** The pack at the Dealer's: whole while the table waits on them (filling as the last hand gathers), thinning as they deal. */
  const pack = (seat: Seat) => {
    if (toDeal === seat) return <Pack count={PACK.length} anchor="pack" fill={handover.packFill} />;
    if (toDeal !== null || dealer !== seat) return null;
    if (undealt) return <Pack count={PACK.length} anchor="pack" />;
    if (packAt === 'aside') return null;
    return <Pack count={left} anchor={packAt === 'dealer' ? 'pack' : undefined} hidden={packAt === 'moving'} />;
  };

  /** What lies aside: the pack, the first hand's turned card on it, and trump. Its place is held all game. */
  const shown = !undealt && packAt !== 'dealer' && !(toDeal !== null && gathered);
  const aside = (
    <div className={arc ? 'kit5__aside' : 'knockout-whist-aside'} data-anchor="aside">
      {shown && (
        <div className={arc ? 'kit5__deck' : 'knockout-whist-aside__pack'} style={packAt === 'moving' ? { visibility: 'hidden' } : undefined}>
          <Pack count={left} anchor={toDeal === null && packAt === 'aside' ? 'pack' : undefined}>
            {game.turned && turned !== 'down' && (
              <div className="stock__faceup kit-lying" data-card={game.turned}>
                <CardView card={game.turned} size="table" arriveDelay={turned === 'turning' ? 0 : undefined} />
              </div>
            )}
          </Pack>
        </div>
      )}
      {shown && packAt === 'aside' && turned !== 'down' && game.trump && (
        <span className={arc ? 'kit5__trump' : 'knockout-whist-trump'} data-anchor="trump">
          <TrumpChip suit={game.trump} word="Trump" />
        </span>
      )}
    </div>
  );

  /** A seat's name, laid out as at the other four-seat tables: its chips' line, kept empty here, holds a side seat's puck. */
  const seatName = (seat: Seat) => t.seatName(seat, { chips: null });

  /** *Dog's Life*, on the seat's hand, and there still while its one card is in the trick. */
  const dogsLife = (seat: Seat) =>
    standing(game, seat, shownTrick) === DOGS_LIFE && (
      <div className={`knockout-whist-dog knockout-whist-dog--${seat === YOU ? 'bottom' : arc ? 'column' : POSITION[seat as Quarter]}`} data-stands={seat}>
        <Tallies>
          <WordChip word={DOGS_LIFE} label={`${SEAT_NAME[seat]}: ${DOGS_LIFE}`} />
        </Tallies>
      </div>
    );

  /** What lies in front of a seat: the tricks it has won and how many, and how it stands. */
  const says = (seat: Seat) => {
    const stands = standing(game, seat, shownTrick);
    return passed(game, seat, shownTrick) ? 'Pass' : stands === DOGS_LIFE ? null : stands;
  };
  const inFront = (seat: Seat) => {
    const won = gathered ? [] : wonTricks(game.tricks, cardsPlayed, shownTrick && cardsPlayed(shownTrick), seat);
    const word = says(seat);
    return (
      <>
        <TrickPile tricks={won} hidden={hidden} />
        {won.length > 0 && (
          <Tallies lift={won.length}>
            <Tally value={won.length} label={`${won.length} trick${won.length === 1 ? '' : 's'}`} />
          </Tallies>
        )}
        {!arc && pack(seat)}
        {word && (
          <div data-says={seat}>
            <Tallies>
              <WordChip word={word} label={`${SEAT_NAME[seat]}: ${word}`} />
            </Tallies>
          </div>
        )}
      </>
    );
  };
  /** A seat's place, and, of four, the Dealer's pack in it until the hand is dealt. */
  const place = (seat: Seat) => (
    <div
      key={seat}
      className={arc ? `kit5__pile ${seat === YOU ? 'kit5__pile--you' : ''}` : `${says(seat) ? 'knockout-whist-says' : ''} kit4__place kit4__place--${POSITION[seat as Quarter]}`}
      data-anchor={`place-${seat}`}
      aria-label={`${SEAT_NAME[seat]} tricks`}
    >
      {inFront(seat)}
    </div>
  );

  /** Why it is theirs to name: the most tricks, or the cut for a tie. */
  const why = () => {
    const { seat, tied } = game.chooser!;
    const who = SEAT_NAME[seat];
    if (tied.length > 0) return `Most tricks tied · ${who} won the cut`;
    return `${who} took the most tricks`;
  };

  const suits = (
    <div className="bid" role="group" aria-label="Name trump">
      <div className="bid__suits">
        {SUITS.map((s) => (
          <button key={s} type="button" className={`btn btn--suit btn--suit-${s}`} onClick={() => c.name(s)} title={`Make ${SUIT_NAME[s]} trump`} aria-label={`Make ${SUIT_NAME[s]} trump`}>
            {SUIT_SYMBOL[s]}
          </button>
        ))}
      </div>
    </div>
  );

  /** On a dog's life, playing the card and keeping it side by side: where a play is confirmed, one card is lifted for you and *Play* is there already; else a tap plays it. */
  const knock = (
    <div className="knockout-whist-knock">
      {t.commitAction() ?? <span className="status__text status__text--you">Play it, or</span>}
      <button type="button" className="btn" onClick={c.knock}>
        Pass
      </button>
    </div>
  );
  const asked = c.naming ? suits : c.knocking ? knock : null;

  /** Out, with only AIs left to watch: the way back to the table is there whatever else is going on, in a place of its own (beside *Deal*, in a game begun when whoever was out still dealt). */
  const actions = c.leave && !undealt && game.phase !== 'over' && standing(game, YOU, shownTrick) === 'Out' ? (
    <div className="knockout-whist-leave">
      <div>{t.action()}</div>
      <button type="button" className="btn" data-leaves onClick={c.leave}>
        Back to Table
      </button>
    </div>
  ) : (
    t.action(asked)
  );

  const choosing = game.phase === 'trump' && !dealing && !undealt && <PhaseLabel main="Choosing Trump" note={why()} />;

  if (arc) {
    const deck = (seat: Seat) => {
      const its = pack(seat);
      return its && <div className="kit5__deck">{its}</div>;
    };
    return (
      <ArcTable
        root={t.root}
        className="knockout-whist-table"
        label="Knockout Whist table"
        seats={seats.length}
        middle={
          <>
            {choosing}
            {seats.slice(1).map((seat) => (
              <ArcColumn key={seat} seat={seat} seats={seats.length} name={SEAT_NAME[seat]} waiting={t.waitingOn(seat)} dealer={dealer === seat} backs={t.backFan(seat, { plain: 'kit5__backs' }, 2)} strip={place(seat)}>
                {dogsLife(seat)}
                {deck(seat)}
              </ArcColumn>
            ))}
            <ArcTrick seats={seats.length} game={game} shownTrick={shownTrick} hidden={hidden} />
            {place(YOU)}
            <div className="kit5__deck-you">{deck(YOU)}</div>
            {aside}
          </>
        }
        actions={actions}
        waitingOnYou={t.waitingOnYou}
        you={<>{seatName(YOU)}{t.yourHand({ className: 'hand knockout-whist-hand' })}{dogsLife(YOU)}</>}
      />
    );
  }
  return (
    <FourSeatTable
      root={t.root}
      className="knockout-whist-table"
      label="Knockout Whist table"
      top={{ children: <>{seatName(2)}{t.backFan(2, 'across', 3)}{dogsLife(2)}</> }}
      left={{ children: <><div className="knockout-whist-label">{seatName(1)}</div>{t.backFan(1, { side: 'left' }, 3)}{dogsLife(1)}</> }}
      middle={
        <>
          {choosing}
          {seats.map((seat) => place(seat))}
          {aside}
          <TrickCross view={trick} hidden={hidden} order={seats as readonly Quarter[]} className="knockout-whist-trick" slotClass="knockout-whist-slot" />
        </>
      }
      right={{ children: <><div className="knockout-whist-label">{seatName(3)}</div>{t.backFan(3, { side: 'right' }, 3)}{dogsLife(3)}</> }}
      actions={{ children: actions }}
      you={{ children: <>{seatName(YOU)}{t.yourHand({ className: 'hand knockout-whist-hand' })}{dogsLife(YOU)}</> }}
    />
  );
}
