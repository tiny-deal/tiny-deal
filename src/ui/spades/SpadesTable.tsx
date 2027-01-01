// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Spades table, on the kit's four seats: each seat's hand, its tricks on the line from it to the middle, and the
 * trick. What only Spades has:
 *
 * - **A bid is a number, said out loud**: fourteen of them, Nil first, in the action row, on two lines where one is too
 *   narrow for a finger. The second line rises over the empty place in front of you, so nothing moves for it (rule 1).
 *   Once said it is the chip on the seat's place, and its tricks count over it there once play starts (*Bid 3*, then *0 / 3*).
 * - **Whether spades are broken** is a chip at your tricks' left, as Hearts' is.
 */
import { displaySorted, suitOf } from '../../engine/cards';
import { HAND_SIZE, needed, PACK, SEATS, TRUMP, type Seat } from '../../engine/spades';
import { bidChip } from '../kit/bidChip';
import { PhaseLabel, Tallies, Tally, TrickPile, TrumpChip } from '../kit/Kit';
import { FourSeatTable } from '../kit/TableShell';
import { CROSS_POSITION as POSITION, TrickCross } from '../kit/TrickCross';
import { cardsPlayed, trickView, wonTricks } from '../kit/trickView';
import { useTrickEvents, useTrickTable, useWholePack } from '../kit/useTrickTable';
import { bidWord } from './narration';
import { SEAT_NAME, YOU, type SpadesController } from './useSpades';

export function SpadesTable({ c, confirm }: { c: SpadesController; confirm: boolean }) {
  const { game, shownTrick, event, undealt, dealing } = c;
  // Before the Dealer deals, nothing dealt is on the table.
  const hand = displaySorted(undealt ? [] : game.hands[YOU], TRUMP);
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand });
  const pack = useWholePack(t, c, PACK.length);
  const { rect } = t.table;

  const swept = event?.event.kind === 'sweep' ? event.event : null;
  const trick = trickView(game.handIndex, game.trick, shownTrick, swept?.plays);

  // A bid has no movement: the chip says it.
  useTrickEvents(t, {
    event,
    view: trick,
    swept,
    pile: (winner) => `place-${winner}`,
    deal: (e) => ({ perSeat: HAND_SIZE, mine: hand, from: () => rect('pack') ?? rect(`place-${e.dealer}`), ...pack.plan() }),
  });

  const seatName = (seat: Seat) => t.seatName(seat, { chips: null });
  /** A seat's place: the tricks it has won, and its tricks over its bid; or, at the Dealer's before the deal, the pack. */
  const place = (seat: Seat, className: string) => {
    const won = t.gathered ? [] : wonTricks(game.tricks, cardsPlayed, shownTrick && cardsPlayed(shownTrick), seat);
    const bid = undealt || t.gathered ? null : game.bids[seat];
    const chip = bid === null ? null : bidChip(bidWord(bid), won.length, t.counting);
    return (
      <div key={seat} className={className} data-anchor={`place-${seat}`} aria-label={`${SEAT_NAME[seat]} tricks`}>
        <TrickPile tricks={won} hidden={t.hidden} />
        {chip && (
          <div data-bid={seat}>
            <Tallies on={won}>
              <Tally value={chip.text} label={chip.title} />
            </Tallies>
          </div>
        )}
        {pack.at(seat)}
      </div>
    );
  };

  // Spades are broken once one has landed: the engine knows on the play, the felt once its flight is down (rule 3). One
  // in a finished trick had landed, wherever it is flying now.
  const isSpade = (p: { card: string }) => suitOf(p.card as never) === TRUMP;
  const broken = game.broken && (game.tricks.some((x) => x !== shownTrick && x.plays.some(isSpade)) || [...(shownTrick?.plays ?? []), ...game.trick].some((p) => isSpade(p) && !t.hidden.has(p.card)));

  const said = game.bids.reduce<number>((n, b) => n + (b ?? 0), 0);
  const bidding = game.phase === 'bid' && !dealing && !undealt;
  const bids =
    c.bids.length === 0 ? null : (
      <div className="spades-bids" role="group" aria-label="Your bid">
        {c.bids.map((n) => (
          <button key={n} type="button" className="btn btn--pass spades-bids__n" data-n={n} aria-label={`Bid ${bidWord(n)}`} title={n === 0 ? 'Nil: take no trick at all, for 100' : `Bid ${n}`} onClick={() => c.bid(n)}>
            {bidWord(n)}
          </button>
        ))}
      </div>
    );

  /** What your turn is to do: your own nil to keep, else what you and your partner still need. */
  const note = () => {
    if (game.bids[YOU] === 0 && game.tricksWon[YOU] === 0) return 'take none';
    const need = needed(0, game);
    if (need <= 0) return 'bid made';
    return <>You &amp; <span className="spades-partner">{SEAT_NAME[2]}</span> need {need}</>;
  };

  return (
    <FourSeatTable
      root={t.root}
      className="spades-table"
      label="Spades table"
      top={{ children: <>{seatName(2)}{t.backFan(2, 'across', 3)}</> }}
      left={{ children: <><div className="spades-label">{seatName(1)}</div>{t.backFan(1, { side: 'left' }, 3)}</> }}
      middle={
        <>
          {bidding && <PhaseLabel main="Bidding" note="Bid how many tricks you will take" more={`${said} of ${HAND_SIZE} bid so far`} />}
          {SEATS.map((seat) => place(seat, `kit4__place kit4__place--${POSITION[seat]}`))}
          <div className="spades-broken" data-anchor="broken" data-broken={broken}>
            {!undealt && (game.phase === 'play' || shownTrick !== null) && <TrumpChip suit={TRUMP} word={broken ? 'Broken' : 'Not Broken'} className={broken ? '' : 'spades-broken--not'} />}
          </div>
          <TrickCross view={trick} hidden={t.hidden} order={SEATS} className="spades-trick" slotClass="spades-slot" />
        </>
      }
      right={{ children: <><div className="spades-label">{seatName(3)}</div>{t.backFan(3, { side: 'right' }, 3)}</> }}
      actions={{ children: t.action(bids, note) }}
      you={{ children: <>{seatName(YOU)}{t.yourHand({ className: 'hand spades-hand' })}</> }}
    />
  );
}
