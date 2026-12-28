/**
 * The __Label__ table, on the kit: each seat's hand, its tricks on the line from it to the middle, and the trick.
 * Everything here is every trick game's; what only __Label__ has goes in the middle, the action slot or a chip by a
 * name, in classes of its own (__key__.css; CLAUDE.md, *The rules that keep getting broken*).
 */
import { displaySorted } from '../../engine/cards';
import { HAND_SIZE, PACK, SEATS, TRUMP, type Seat } from '../../engine/__name__';
import { Tallies, Tally, TrickPile, TrumpChip } from '../kit/Kit';
//#seats 2
import { TwoSeatTable } from '../kit/TableShell';
import { TrickSlots } from '../kit/TrickCross';
//#end
//#seats 3
import { TrickSlots } from '../kit/TrickCross';
//#end
//#seats 4
import { FourSeatTable } from '../kit/TableShell';
import { CROSS_POSITION as POSITION, TrickCross } from '../kit/TrickCross';
//#end
import { cardsPlayed, trickView, wonTricks } from '../kit/trickView';
import { useTrickEvents, useTrickTable, useWholePack } from '../kit/useTrickTable';
import { SEAT_NAME, YOU, type __Name__Controller } from './use__Name__';

//#seats 3
/** You at the bottom; play goes to your left. */
const POSITION = { 0: 'bottom', 1: 'left', 2: 'right' } as const;
//#end

export function __Name__Table({ c, confirm }: { c: __Name__Controller; confirm: boolean }) {
  const { game, shownTrick, event, undealt } = c;
  // Before the Dealer deals, nothing dealt is on the table.
  const hand = displaySorted(undealt ? [] : game.hands[YOU], TRUMP);
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand });
  const pack = useWholePack(t, c, PACK.length);
  const { rect } = t.table;

  const swept = event?.event.kind === 'sweep' ? event.event : null;
  const trick = trickView(game.handIndex, game.trick, shownTrick, swept?.plays);

  // Every movement there is: a play, a trick taken, a deal. An event of the game's own goes in `own` (Hearts' pass).
  useTrickEvents(t, {
    event,
    view: trick,
    swept,
    pile: (winner) => `place-${winner}`,
    deal: (e) => ({ perSeat: HAND_SIZE, mine: hand, from: () => rect('pack') ?? rect(`place-${e.dealer}`), ...pack.plan() }),
  });

//#seats 3,4
  /** A seat's name. A bid goes in `chips`: a line held under the name. */
  const seatName = (seat: Seat) => t.seatName(seat, { chips: null });
//#end
  /** A seat's place: the tricks it has won and how many, or, at the Dealer's before the deal, the pack. */
  const place = (seat: Seat, className: string) => {
    const won = t.gathered ? [] : wonTricks(game.tricks, cardsPlayed, shownTrick && cardsPlayed(shownTrick), seat);
    return (
      <div key={seat} className={className} data-anchor={`place-${seat}`} aria-label={`${SEAT_NAME[seat]} tricks`}>
        <TrickPile tricks={won} hidden={t.hidden} />
        {won.length > 0 && (
          <Tallies lift={won.length}>
            <Tally value={won.length} label={`${won.length} trick${won.length === 1 ? '' : 's'}`} />
          </Tallies>
        )}
        {pack.at(seat)}
      </div>
    );
  };

  /** Trump, where it can always be seen; held even when there is none to show, so nothing moves. */
  const trump = (
    <div className="kit-trumpspot __key__-trump" data-anchor="trump">
      {TRUMP && !undealt && <TrumpChip suit={TRUMP} word="Trump" />}
    </div>
  );

  /** The action slot holds what is wanted of you, one thing at a time. A bid's or a pass's buttons are `t.action(…)`'s first argument; choosing cards to pass is `pickOf` (kit/pick.tsx). */
  const action = t.action();
  const yourHand = t.yourHand({ className: 'hand __key__-hand' });

//#seats 2
  return (
    <TwoSeatTable
      root={t.root}
      className="__key__-table"
      label="__Label__ table"
      across={{ children: <>{t.seatName(1)}{t.backFan(1, 'across', 3)}</> }}
      acrossPlace={place(1, 'kit__place kit__place--across')}
      middle={{
        children: (
          <>
            <div className="kit__stock">{trump}</div>
            {/* The follower's card lies on the leader's: the plays' order. */}
            <TrickSlots view={trick} hidden={t.hidden} order={[...SEATS].reverse()} className="kit-trick" slotClass={(seat) => `kit-trick__slot kit-trick__slot--${seat === YOU ? 'you' : 'across'}`} />
          </>
        ),
      }}
      yourPlace={place(YOU, 'kit__place kit__place--you')}
      actions={{ children: action }}
      you={{ children: <>{t.seatName(YOU)}{yourHand}</> }}
    />
  );
//#end
//#seats 3
  return (
    <section ref={t.root} className="table kit kit--3 __key__-table" aria-label="__Label__ table">
      <div className="kit3__names">
        <div className="kit3__name kit3__name--left">{seatName(1)}</div>
        <div className="kit3__name kit3__name--right">{seatName(2)}</div>
      </div>
      <div className="kit3__side __key__-side--left">{t.backFan(1, { side: 'left' }, 3)}</div>
      <div className="kit3__middle">
        {SEATS.map((seat) => place(seat, `__key__-place __key__-place--${POSITION[seat]}`))}
        {trump}
        <TrickSlots view={trick} hidden={t.hidden} order={SEATS} className="__key__-trick" slotClass={(seat) => `__key__-slot __key__-slot--${POSITION[seat]}`} />
      </div>
      <div className="kit3__side __key__-side--right">{t.backFan(2, { side: 'right' }, 3)}</div>
      <div className="kit__actions">{action}</div>
      <div className="kit__seat kit3__you">
        {seatName(YOU)}
        {yourHand}
      </div>
    </section>
  );
//#end
//#seats 4
  return (
    <FourSeatTable
      root={t.root}
      className="__key__-table"
      label="__Label__ table"
      top={{ children: <>{seatName(2)}{t.backFan(2, 'across', 3)}</> }}
      left={{ children: <><div className="__key__-label">{seatName(1)}</div>{t.backFan(1, { side: 'left' }, 3)}</> }}
      middle={
        <>
          {SEATS.map((seat) => place(seat, `kit4__place kit4__place--${POSITION[seat]}`))}
          {trump}
          <TrickCross view={trick} hidden={t.hidden} order={SEATS} className="__key__-trick" slotClass="__key__-slot" />
        </>
      }
      right={{ children: <><div className="__key__-label">{seatName(3)}</div>{t.backFan(3, { side: 'right' }, 3)}</> }}
      actions={{ children: action }}
      you={{ children: <>{seatName(YOU)}{yourHand}</> }}
    />
  );
//#end
}
