// SPDX-License-Identifier: AGPL-3.0-or-later
import { useEffect, useState, type CSSProperties } from 'react';
import { displaySorted, SUIT_NAME, SUIT_SYMBOL, suitOf, type Card } from '../../engine/cards';
import { BID_VALUE, bidOf, TRUMP_FOR_MADE, type Declaration, type Seat } from '../../engine/ninetyNine';
import { CardView } from '../CardView';
import { bidChip } from '../kit/bidChip';
import { fanStyle, PhaseLabel, PinnedGroups, Tallies, Tally, TrickPile, TrumpChip } from '../kit/Kit';
import { TrickSlots } from '../kit/TrickCross';
import { cardsPlayed, trickView, wonTricks } from '../kit/trickView';
import { pickOf } from '../kit/pick';
import { useTrickEvents, useTrickTable, useWholePack } from '../kit/useTrickTable';
import { backAngle, lieOf } from '../motion/Motion';
import { SEAT_NAME, YOU, type NinetyNineController } from './useNinetyNine';
import { useTrumpFirst } from '../handSort';
import { bidResult } from './narration';

interface Props {
  c: NinetyNineController;
  confirm: boolean;
  /** The three cards you have tapped to set aside, held by the app. */
  picked: readonly Card[];
  onPick(cards: readonly Card[]): void;
}

/** You at the bottom; play goes to your left, so seat 1 is west and seat 2 east. */
const POSITION: Record<Seat, 'bottom' | 'left' | 'right'> = { 0: 'bottom', 1: 'left', 2: 'right' };

export function NinetyNineTable({ c, confirm, picked, onPick }: Props) {
  const { game, shownTrick, event, dealing, undealt } = c;
  // Before the Dealer deals, nothing dealt is on the table.
  const trumpFirst = useTrumpFirst();
  const hand = displaySorted(undealt ? [] : game.hands[YOU], game.trump, trumpFirst);
  /** A seat's bid while it is still in the air: it shows at the seat's left only once it lands. */
  const [bidAway, setBidAway] = useState<Partial<Record<Seat, boolean>>>({});
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand, choosing: c.choosing || c.deciding, owing: c.owing, onNewHand: () => setBidAway({}) });
  const { motion, timing, hidden, gathered } = t;
  const { hide, rect, lieIn, takeFrom, landing } = t.table;
  const pack = useWholePack(t, c, 36);

  // Setting your three aside is open to you the whole time bidding is, not only on your turn.
  const bidding = c.choosing;
  const deciding = c.deciding;
  // Where premium bids call trump, yours is said in two taps: declare or reveal, then the suit.
  const calls = game.rules.premium === 'calls';
  const [offering, setOffering] = useState<Declaration | null>(null);
  useEffect(() => {
    if (!deciding) setOffering(null);
  }, [deciding]);
  const offer = (declaration: Declaration) => (calls ? setOffering(declaration) : c.act({ type: 'offer', declaration }));

  const swept = event?.event.kind === 'sweep' ? event.event : null;
  // Ninety-Nine keys its poses on hand 0 everywhere: kept as it was in the extraction.
  const trick = trickView(0, game.trick, shownTrick, swept?.plays);

  useTrickEvents(t, {
    event,
    view: trick,
    swept,
    // On the winner's own right.
    pile: (winner) => `pile-${winner}`,
    // The Dealer deals from their own place; every card is dealt, so the pack is gone after.
    deal: (e) => ({ perSeat: 12, mine: displaySorted(game.hands[YOU], game.trump, trumpFirst), from: () => rect('pack') ?? rect(`bid-${e.dealer}`), ...pack.plan() }),
    // The only event of its own.
    own: tossBid,
  });

  function tossBid(e: Extract<NonNullable<typeof event>['event'], { kind: 'bid' }>, seq: number) {
    // The three go together in one toss, thrown and landed as a card played to the trick is, turning face down on
    // the way into the little fan they will lie in (the owner, 2026-12-21). They show there only once they have
    // landed (rule 4).
    const seat = e.seat;
    const cards = game.bidCards[seat];
    const land = landing();
    const spots = cards.map((card) => lieIn(card, `bid-${seat}`));
    // Yours from where they lay in your hand; another seat's from the middle of its fan.
    const backsOf = [...(t.root.current?.querySelectorAll<HTMLElement>(`[data-anchor="seat-${seat}"] [data-deal-slot]`) ?? [])];
    const first = Math.max(0, Math.floor(backsOf.length / 2) - 1);
    const sources = cards.map((card, i) => {
      const own = seat === YOU ? takeFrom(card) : undefined;
      if (own) return own;
      const back = seat === YOU ? null : lieOf(backsOf[first + i]);
      return { rect: back?.rect ?? t.seatRect(seat), angle: backAngle(back?.angle ?? 0), raised: false };
    });
    setBidAway((b) => ({ ...b, [seat]: true }));
    hide(cards);
    const away = cards.map((card, i) =>
      motion
        .fly({
          card: e.cards ? card : 'back',
          turn: e.cards ? 'down' : undefined,
          from: sources[i]!.rect,
          fromAngle: sources[i]!.angle,
          fromElev: sources[i]!.raised ? 'raised' : 'rest',
          to: spots[i]?.rect ?? rect(`bid-${seat}`),
          toAngle: spots[i]?.angle,
          kind: 'play',
          // A little longer than one card's: there is a turn to see.
          duration: Math.round(timing.play * 1.4),
          seed: seq,
        })
        .then(() => land([card])),
    );
    const still = t.table.currentHand();
    void Promise.all(away).then(() => {
      if (still()) setBidAway((b) => ({ ...b, [seat]: false }));
    });
  }

  const pick = pickOf({ count: 3, picked, onPick, table: t.table });

  /** A seat's name on the felt, and whether it has declared. Its bid's number is on its bid cards (bidSpot). */
  const seatName = (seat: Seat) =>
    t.seatName(seat, { chips: game.declarer === seat ? <span className="chip">{game.declaration === 'reveal' ? 'revealed' : 'declared'}</span> : null });

  /**
   * A seat's bid and tricks (docs/plans/18-on-the-line.md): side by side on
   * the line from its hand to the middle, each just across it, the tricks on
   * the seat's left and the bid on its right. The pack waits where the
   * Dealer's bid will go.
   *
   * A bid lies face down, yours included: turning it up is declaring, which
   * is a gutsy thing, so the table rewards it by showing the cards (the owner,
   * 2026-10-03). Instead a chip on the cards says the number: yours to you,
   * and a declarer's to everyone, so nobody has to keep doing the sum.
   */
  const bidSpot = (seat: Seat) => {
    const cards = gathered ? [] : game.bidCards[seat];
    const declared = game.declarer === seat;
    // A declarer's turn up; everyone's turn up once the hand is over.
    const shown = declared || game.phase === 'handOver' || game.phase === 'over';
    const ended = game.phase === 'handOver' || game.phase === 'over';
    const bid = game.bids[seat];
    // Yours to you and a declarer's to everyone; at the hand's end, everyone's result.
    // The pile's chip says the bid until then, from the moment it is laid.
    const number = cards.length === 0 || bid === null || bid === undefined || !ended ? null : bidResult(game.tricksWon[seat], bid);
    return (
      <div className={`nnspot nnspot--bid-${seat}`} data-anchor={`bid-${seat}`} aria-label={`${SEAT_NAME[seat]} bid cards`}>
        {cards.length > 0 && <PinnedGroups groups={[cards]} faceDown={!shown} hidden={hidden} seed={seat * 7} />}
        {number !== null && (
          <span className={`chip chip--bid nnbid__chip ${ended ? 'nnbid__chip--result' : ''}`} title={ended ? 'Tricks over bid' : declared ? 'Declared bid' : 'Your bid'}>
            {number}
          </span>
        )}
        {pack.at(seat)}
      </div>
    );
  };
  /**
   * A seat's tricks, and on them (docs/design.md → pile chips) its bid from the moment it is laid, on the empty
   * place too, and its count over it from the start of play: the number where it is known to you (yours, and a
   * declarer's: *Bid 3*, *2 / 3*), and *?* where it isn't (*Bid ?*, *2 / ?*), so every seat's chip reads alike. At the hand's end the bid
   * cards' own chip says the result.
   */
  const pileSpot = (seat: Seat) => {
    const pile = gathered ? [] : wonTricks(game.tricks, cardsPlayed, shownTrick && cardsPlayed(shownTrick), seat);
    const laid = game.bids[seat] !== null && game.bids[seat] !== undefined && !bidAway[seat];
    const bid = seat === YOU || game.declarer === seat ? game.bids[seat] : null;
    const ended = game.phase === 'handOver' || game.phase === 'over';
    const chip = bidChip(bid ?? '?', pile.length, t.counting);
    return (
      <div className={`nnspot nnspot--pile-${seat}`} data-anchor={`pile-${seat}`} aria-label={`${SEAT_NAME[seat]} tricks`}>
        {pile.length > 0 && <TrickPile tricks={pile} hidden={hidden} />}
        {!ended && !gathered && (pile.length > 0 || laid) && (
          <Tallies lift={pile.length}>
            <Tally value={chip.text} label={chip.title} />
          </Tallies>
        )}
      </div>
    );
  };

  /** A side seat's hand, held sideways at the edge: one back per card, or the hand itself once revealed. */
  const sideHand = (seat: Seat) => {
    const revealed = game.declaration === 'reveal' && game.declarer === seat;
    if (!revealed) return t.backFan(seat, { side: POSITION[seat] as 'left' | 'right' }, 3);
    const n = game.hands[seat].length;
    return (
      <div role="group"
        className={`kit-side kit-side--${POSITION[seat]}`}
        data-anchor={`seat-${seat}`}
        aria-label={`${SEAT_NAME[seat]} revealed hand`}
        style={{ '--n': n } as CSSProperties}
      >
        {displaySorted(game.hands[seat], game.trump, trumpFirst).map((card, i) => (
          <span key={card} className="kit-side__card" style={{ '--i': i, ...fanStyle(i, n, 3) } as CSSProperties}>
            <CardView card={card} size="mini" />
          </span>
        ))}
      </div>
    );
  };

  /** What the bidding asks of you; null when it asks nothing. */
  const bidAction = () => {
    if (bidding) return pick.buttons(`Bid ${bidOf(picked)}`, c.bid);
    if (deciding && offering) {
      return (
        <div className="bid">
          <div className="bid__suits">
            {/* In the order of the game's own ladder: ♦ 0, ♠ 1, ♥ 2, ♣ 3. */}
            {TRUMP_FOR_MADE.map((s) => (
              <button key={s} type="button" className={`btn btn--suit btn--suit-${s}`} onClick={() => c.act({ type: 'offer', declaration: offering, trump: s })} aria-label={`Call ${SUIT_NAME[s]} trump`}>
                {SUIT_SYMBOL[s]}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn--pass" onClick={() => setOffering(null)}>
            Back
          </button>
        </div>
      );
    }
    if (deciding) {
      return (
        <div className="bid">
          {/* Gold on the ordinary choice, so a newcomer is never nudged into an ultimate. Pass stays last, as in Euchre. */}
          <button type="button" className="btn btn--pass" onClick={() => offer('declare')} title="Show your bid for 30">
            Declare
          </button>
          <button type="button" className="btn btn--pass" onClick={() => offer('reveal')} title="Show your bid and your hand for 60">
            Reveal
          </button>
          <button type="button" className="btn btn--primary" onClick={() => c.act({ type: 'decline' })}>
            Pass
          </button>
        </div>
      );
    }
    return null;
  };

  const waitingClass = (seat: Seat) => (t.waitingOn(seat) ? 'eseat--active' : '');

  return (
    <section ref={t.root} className="table kit kit--3 nntable" aria-label="Ninety-Nine table">
      <div className="kit3__names">
        <div className="kit3__name kit3__name--left">{seatName(1)}</div>
        <div className="kit3__name kit3__name--right">{seatName(2)}</div>
      </div>
      {/* The seats are marked active for the probes; the waiting ring on the name is what the player sees. */}
      <div className={`kit3__side nnseat nnseat--left ${waitingClass(1)}`}>{sideHand(1)}</div>
      <div className="kit3__middle">
        {!undealt && !dealing && (game.phase === 'bid' || game.phase === 'declare') && (
          <PhaseLabel
            {...(game.phase === 'bid'
              ? { main: 'Sealing Bids', note: 'Bid the exact number of tricks you will take' }
              : deciding && offering
                ? { main: 'Call Trump', note: `If your ${offering === 'reveal' ? 'Reveal' : 'Declare'} stands` }
                : { main: 'Premium Bidding', note: `Declare 30 · Reveal 60${calls ? ' · Call trump' : ''}` })}
          />
        )}
        {bidSpot(1)}
        {pileSpot(1)}
        {bidSpot(2)}
        {pileSpot(2)}
        {bidSpot(YOU)}
        {pileSpot(YOU)}
        {/* Trump changes every deal, and a declarer can change it: it sits by the trick, in a spot of its own. */}
        <div className="nntrump" data-anchor="trump">
          {!undealt && <TrumpChip suit={game.trump} word={game.trump === null ? 'No trump' : 'Trump'} />}
        </div>
        <TrickSlots view={trick} hidden={hidden} order={[1, 2, 0] as Seat[]} className="nntrick" slotClass={(seat) => `nntrick__slot nntrick__slot--${POSITION[seat]}`} />
      </div>
      <div className={`kit3__side nnseat nnseat--right ${waitingClass(2)}`}>{sideHand(2)}</div>

      <div className="kit__actions nnaction">{t.action(bidAction(), () => <>need {(game.bids[YOU] ?? 0) - game.tricksWon[YOU]}</>)}</div>

      <div className={`kit__seat kit3__you nnseat nnseat--bottom ${t.waitingOnYou ? 'eseat--active' : ''}`}>
        {seatName(YOU)}
        {t.yourHand({
          className: 'hand nnhand',
          choose: bidding ? pick.tap : null,
          also: (card) => ({
            selected: t.intent.selected === card || pick.has(card),
            badge: bidding && pick.has(card) ? String(BID_VALUE[suitOf(card)]) : undefined,
          }),
        })}
      </div>
    </section>
  );
}
