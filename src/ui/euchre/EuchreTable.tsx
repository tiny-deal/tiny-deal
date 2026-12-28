// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useState, type CSSProperties } from 'react';
import { displayOrder, rankOf, SPADES_FIRST, SUIT_SYMBOL, suitOf, type Card, type Suit } from '../../engine/cards';
import {
  callableSuits,
  canPass,
  effectiveSuit,
  isLeftBower,
  isRightBower,
  type Action,
  type EuchreState,
  type Seat,
} from '../../engine/euchre';
import { CardBack, CardView } from '../CardView';
import { Confetti } from '../kit/Confetti';
import { fanStyle, Pack, PhaseLabel, Tallies, Tally, TrickPile, TrumpChip } from '../kit/Kit';
import { BackFan } from '../kit/BackFan';
import { FourSeatTable } from '../kit/TableShell';
import { CROSS_POSITION as POSITION, TrickCross } from '../kit/TrickCross';
import { cardsPlayed, trickView, wonTricks } from '../kit/trickView';
import { angleAt } from '../kit/trickMotion';
import { CommitButton, useTrickEvents, useTrickTable } from '../kit/useTrickTable';
import { SEAT_NAME, YOU, type EuchreController } from './useEuchre';
import { howMade } from './narration';
import { useTrumpFirst } from '../handSort';

interface Props {
  c: EuchreController;
  confirm: boolean;
}

/**
 * Sort for display: trump first, then alternating colours; or, *Spades first*,
 * ♠ ♥ ♣ ♦ whatever trump is. Either way the bowers lead the trump suit.
 */
function displaySorted(hand: readonly Card[], trump: Suit | null, trumpFirst = true): Card[] {
  const order: readonly Suit[] = trump && trumpFirst ? displayOrder(trump) : SPADES_FIRST;
  const key = (c: Card): [number, number] => {
    if (trump && isRightBower(c, trump)) return [order.indexOf(trump), -2];
    if (trump && isLeftBower(c, trump)) return [order.indexOf(trump), -1];
    const es = trump ? effectiveSuit(c, trump) : suitOf(c);
    return [order.indexOf(es), 20 - rankOf(c)];
  };
  return [...hand].sort((a, b) => {
    const [sa, ra] = key(a);
    const [sb, rb] = key(b);
    return sa - sb || ra - rb;
  });
}

/** The maker's chip: how they got trump, in a word or two. */
const MADE_WORD = { ordered: 'Ordered', pickedUp: 'Picked Up', called: 'Called' } as const;

/** Where each seat sits on the screen relative to the human at the bottom. */

export function EuchreTable({ c, confirm }: Props) {
  const { game, shownTrick, yourTurn, event, dealing, undealt } = c;
  // Four colours: the left bower wears trump's colour while this hand has a trump (cards.css → data-bower).
  useLayoutEffect(() => {
    const doc = document.documentElement;
    if (game.trump) doc.dataset.bower = game.trump;
    else delete doc.dataset.bower;
    return () => {
      delete doc.dataset.bower;
    };
  }, [game.trump]);
  // Before the Dealer deals, nothing dealt is on the table.
  const trumpFirst = useTrumpFirst();
  const hand = displaySorted(undealt ? [] : game.hands[YOU], game.trump, trumpFirst);
  const [loner, setLoner] = useState(false);
  /**
   * The kitty on offer: once the last dealt card has landed, what is left of
   * the pack moves from the Dealer's edge to their place, and the upcard
   * turns on top of it.
   */
  const [upcardTurn, setUpcardTurn] = useState<'down' | 'flying' | 'turning' | 'up'>('up');
  /** Trump is settled: the kitty is flying home to the edge, and the edge shows it once it lands. */
  const [homing, setHoming] = useState(false);
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand, mayPremove: game.sittingOut !== YOU, onNewHand: () => setLoner(false) });
  const { motion, hidden, gathered, dealer, intent } = t;
  const { hide, rect, lieAt, takeIn, remember, takeFrom, elementFor } = t.table;

  const swept = event?.event.kind === 'sweep' ? event.event : null;
  // Euchre keys its poses on hand 0 everywhere (rendering, play, sweep): kept as it was in the extraction.
  const trick = trickView(0, game.trick, shownTrick, swept?.plays);

  useTrickEvents(t, {
    event,
    view: trick,
    swept,
    // The winner's own place: in a partnership the partner who won it keeps it.
    pile: (winner) => `place-${winner}`,
    deal: (_e, seq) => {
      setUpcardTurn('down');
      return {
        perSeat: 5,
        mine: displaySorted(game.hands[YOU], game.trump, trumpFirst),
        from: () => rect('kitty'),
        onThrown: t.deal.setThrown,
        // Everything dealt: the kitty moves from the edge to the Dealer's place, and the upcard turns on top.
        onAllDealt: () => {
          setUpcardTurn('flying');
          void motion.fly({ card: 'back', pack: game.kitty.length, from: rect('pack'), fromAngle: angleAt(t.root.current, 'pack'), to: rect('offer'), fromElev: 'flat', toElev: 'flat', kind: 'draw', seed: seq }).then(() => {
            setUpcardTurn('turning');
            window.setTimeout(() => setUpcardTurn('up'), 600);
          });
        },
      };
    },
    own: (e, seq) => {
      switch (e.kind) {
        case 'bid': {
          // A bid says nothing for a moment: a pass is a chip that stays until its round of bidding ends, a call leaves
          // its maker's chip ("Ordered", "Called"), both drawn from the game itself (seatLabel).
          // Trump is settled: the kitty leaves the Dealer's place for the edge, the upcard into their hand if ordered up.
          if (e.pickUp === undefined && e.home === undefined) break;
          const from = rect('offer');
          const up = lieAt('.eoffer__up .card', 'offer');
          if (e.pickUp !== undefined) {
            if (e.pickUp === YOU) {
              hide([game.upcard]);
              void takeIn(game.upcard, { from: up, kind: 'pickup', seed: seq });
            } else {
              void motion.fly({ card: game.upcard, from: up?.rect ?? null, fromAngle: up?.angle, to: t.seatRect(e.pickUp), kind: 'pickup', fade: true, seed: seq });
            }
          }
          setHoming(true);
          void motion.fly({ card: 'back', pack: game.kitty.length, from, to: rect('pack'), toAngle: angleAt(t.root.current, 'pack'), fromElev: 'flat', toElev: 'flat', kind: 'discard', delay: e.pickUp !== undefined ? 120 : 0, seed: seq + 1 }).then(() => setHoming(false));
          break;
        }
        case 'discard': {
          const tapped = e.card ? takeFrom(e.card) : undefined;
          const from = tapped?.rect ?? t.seatRect(e.seat);
          void motion.fly({ card: e.card ?? 'back', from, to: rect('kitty'), kind: 'discard', fromAngle: tapped?.angle, fromElev: tapped?.raised ? 'raised' : 'rest', fade: true, seed: seq });
          break;
        }
      }
    },
  });

  const discarding = yourTurn && game.phase === 'discard';
  const yourBid = yourTurn && (game.phase === 'bid1' || game.phase === 'bid2');
  /** A discard is always confirmed: it is once a hand and cannot be taken back. */
  const lift = (card: Card, el: HTMLElement) => {
    remember(card, el);
    intent.setSelected(intent.selected === card ? null : card);
  };
  const discard = (card: Card, button: HTMLElement) => {
    remember(card, elementFor(card) ?? button);
    intent.setSelected(null);
    c.act({ type: 'discard', card });
  };

  // Only a short cue lives on the table; sentences go to the status bar below it.
  const cue = (() => {
    if (dealing) return '';
    if (intent.selected) return null; // replaced by the Play / Premove button
    if (t.premoveCue !== null) return t.premoveCue;
    if (!yourTurn || shownTrick) return '';
    if (discarding) return 'Discard one';
    if (yourBid) return null;
    return t.playCue;
  })();

  // The maker's chip says the suit and how they made it: ordered the upcard
  // into the Dealer's hand, or called a suit in round two.
  const trumpBadge = game.trump ? <TrumpChip suit={game.trump} word={MADE_WORD[howMade(game)]} /> : null;

  // Who has passed in this round of bidding, so that on your turn you can see who has already turned the offer down.
  // Round one's passes go when the upcard turns face down; round two's when trump is settled.
  const passRound = game.phase === 'bid1' ? 1 : game.phase === 'bid2' ? 2 : null;
  const passed = new Set(game.bids.filter((b) => b.action === 'pass' && b.round === passRound).map((b) => b.seat));

  const seatLabel = (seat: Seat) => (
    <div className="eseat__label">
      {t.seatName(seat, {
        textClass: 'eseat__name',
        chips: (
          <>
            {game.maker === seat && trumpBadge}
            {game.maker === seat && game.alone && <span className="chip">alone</span>}
            {game.sittingOut === seat && <span className="chip chip--quiet">{seat === YOU ? 'sit out' : 'sits out'}</span>}
            {passed.has(seat) && <span className="chip chip--quiet">Pass</span>}
          </>
        ),
        children: laidDown && lastResult!.maker === seat && <Confetti key={game.handIndex} />,
      })}
    </div>
  );
  const seatClass = (seat: Seat) => `eseat eseat--${POSITION[seat]} ${t.waitingOn(seat) ? 'eseat--active' : ''} ${game.sittingOut === seat ? 'eseat--out' : ''}`;

  /**
   * A seat's place (docs/plans/18-on-the-line.md): the tricks it has won, on
   * the line from its hand to the middle, so whose they are is never a
   * question.
   */
  const bidding = game.phase === 'bid1' || game.phase === 'bid2';
  const pileOf = (seat: Seat) => wonTricks(game.tricks, cardsPlayed, shownTrick && cardsPlayed(shownTrick), seat);
  // Each pile counts its own tricks (docs/design.md → pile chips): the team's three is the sum of two piles.
  const place = (seat: Seat) => {
    const pile = gathered ? [] : pileOf(seat);
    return (
      <div className={`kit4__place kit4__place--${POSITION[seat]}`} data-anchor={`place-${seat}`} aria-label={`${SEAT_NAME[seat]} tricks`}>
        {pile.length > 0 && <TrickPile tricks={pile} hidden={hidden} />}
        {pile.length > 0 && (
          <Tallies lift={pile.length}>
            <Tally value={pile.length} label={`${pile.length} trick${pile.length === 1 ? '' : 's'}`} />
          </Tallies>
        )}
        {offer(seat)}
      </div>
    );
  };

  /**
   * The upcard on offer (the owner, 2026-10-03): on the Dealer's place, near
   * the middle, while the table decides whether to take it. Once trump is
   * settled it goes into the Dealer's hand or home to the kitty. The spot is
   * always there, so a flight always has somewhere to start or land.
   */
  const onOffer = !undealt && bidding && upcardTurn !== 'down';
  const offer = (seat: Seat) =>
    dealer === seat ? (
      <div className="eoffer" data-anchor="offer">
        {onOffer && (upcardTurn === 'turning' || upcardTurn === 'up') && (
          <Pack count={game.kitty.length - 1}>
            <div className="eoffer__up">
              {game.upcardTurnedDown ? <CardBack size="table" /> : <CardView card={game.upcard} size="table" arriveDelay={upcardTurn === 'turning' ? 0 : undefined} />}
            </div>
          </Pack>
        )}
      </div>
    ) : null;

  /**
   * The kitty, at the Dealer's: all the way at the edge by their hand (plan
   * 18), never in the middle. The pack waits there to be dealt, and what is
   * left of it after the deal is the kitty, with the upcard almost centred
   * on it while the table bids.
   */
  const kitty = (seat: Seat) =>
    dealer === seat ? (
      <div className={`ekitty ekitty--${POSITION[seat]}`} data-anchor="kitty">
        {/* Empty while the kitty is on offer at the Dealer's place, and until it has flown home. */}
        <Pack count={undealt ? 24 : onOffer || homing ? 0 : dealing ? 24 - (t.deal.thrown ?? 0) : game.kitty.length} anchor="pack" fill={t.handover.packFill} />
      </div>
    ) : null;

  /**
   * A lay-down loner (docs/rules-euchre.md): proven a sweep as play began, so
   * every hand goes down face up, as dealt, and the caller gets confetti.
   */
  const lastResult = game.results[game.results.length - 1];
  const laid = (game.phase === 'handOver' || game.phase === 'over') && lastResult?.laidDown === true && lastResult.handIndex === game.handIndex;
  // Face up until the hand's end gathers them into the next Dealer's pack; then gone, like any hand's cards.
  const laidDown = laid && !gathered;
  const laidAway = laid && gathered;
  const shown = (seat: Seat) => displaySorted(game.hands[seat], game.trump, trumpFirst);

  /** The hand across, fanned at the top; a side seat's, held sideways at the edge. Face up when laid down. */
  const otherHand = (seat: Seat) => {
    // Laid away (a loner's partner): the place stays, empty.
    if (!laidDown) {
      const fan = { anchor: `seat-${seat}`, visible: laidAway ? 0 : t.backs(seat), slots: laidAway ? 0 : t.deal.slots(seat, game.hands[seat].length), label: `${t.backs(seat)} cards` };
      return seat === 2 ? <BackFan {...fan} layout="across" spread={7} /> : <BackFan {...fan} layout={{ side: POSITION[seat] as 'left' | 'right' }} spread={4} />;
    }
    return seat === 2 ? (
      <div role="group" className="kit-backs kit-laid" data-anchor={`seat-${seat}`} aria-label={`${SEAT_NAME[seat]} laid down`}>
        {shown(seat).map((card, i) => <CardView key={card} card={card} size="mini" style={fanStyle(i, 5, 7)} />)}
      </div>
    ) : (
      <div role="group" className={`kit-side kit-side--${POSITION[seat]} kit-laid`} data-anchor={`seat-${seat}`} aria-label={`${SEAT_NAME[seat]} laid down`} style={{ '--n': shown(seat).length } as CSSProperties}>
        {shown(seat).map((card, i) => (
          <span key={card} className="kit-side__card" style={{ '--i': i, ...fanStyle(i, 5, 4) } as CSSProperties}>
            <CardView card={card} size="mini" />
          </span>
        ))}
      </div>
    );
  };

  const between = t.dealAction();

  return (
    <FourSeatTable
      root={t.root}
      className="etable"
      label="Euchre table"
      top={{
        className: seatClass(2),
        children: (
          <>
            {seatLabel(2)}
            {otherHand(2)}
            {kitty(2)}
          </>
        ),
      }}
      left={{
        className: seatClass(1),
        children: (
          <>
            {seatLabel(1)}
            {otherHand(1)}
            {kitty(1)}
          </>
        ),
      }}
      middle={
        <>
          {bidding && !undealt && upcardTurn === 'up' && (
            <PhaseLabel
              main="Choosing Trump"
              note={game.phase === 'bid1' ? `${SUIT_SYMBOL[suitOf(game.upcard)]} into dealer's hand or pass` : 'Call suit or pass'}
            />
          )}
          {([2, 1, 3, 0] as Seat[]).map((seat) => place(seat))}
          <TrickCross view={trick} hidden={hidden} order={[2, 1, 3, 0]} className="etrick" slotClass="etrick__slot" />
        </>
      }
      right={{
        className: seatClass(3),
        children: (
          <>
            {seatLabel(3)}
            {otherHand(3)}
            {kitty(3)}
          </>
        ),
      }}
      actions={{
        className: 'estatus',
        children: (
          <>
            {between !== undefined ? between : game.phase === 'handOver' ? null : yourBid ? (
              <BidControls game={game} loner={loner} onLoner={setLoner} onAct={c.act} />
            ) : cue !== null ? (
              <span className={`status__text ${cue ? 'status__text--you' : ''}`}>{cue}</span>
            ) : discarding ? (
              <CommitButton word="Discard" card={intent.selected!} onCommit={discard} />
            ) : (
              t.commitAction()
            )}
          </>
        ),
      }}
      you={{
        className: `${seatClass(YOU)} eseat--bottom`,
        children: (
          <>
            {seatLabel(YOU)}
            {kitty(YOU)}
            {t.yourHand({
              className: `hand ehand ${dealer === YOU ? 'ehand--kitty' : ''} ${laidDown ? 'kit-laid' : ''}`,
              cards: laidAway ? [] : hand,
              spread: 3,
              choose: discarding ? lift : null,
            })}
          </>
        ),
      }}
    />
  );
}

/**
 * Pass is gold (docs/design.md, buttons): the ordinary move, where a
 * newcomer's eye goes first. Ordering up and naming a suit are outlined. A
 * loner is a box ticked beside them, so calling one in round two is still
 * one tap on a suit, not a second row of buttons.
 */
/** Round one's call: every wording shares one cell, so ticking Go alone, or dealing, never resizes it (rule 1). */
function OrderWords({ game, loner }: { game: EuchreState; loner: boolean }) {
  const isDealer = game.dealer === YOU;
  return (
    <>
      <span className="bid__words">
        {(['Order it up', 'Order up alone', 'Pick it up', 'Pick it up alone'] as const).map((w, i) => {
          const on = i >= 2 === isDealer && (i % 2 === 1) === loner;
          return (
            <span key={w} className={on ? undefined : 'bid__word--off'} aria-hidden={!on}>
              {w}
            </span>
          );
        })}
      </span>{' '}
      <span className={`bid__suit bid__suit--${suitOf(game.upcard)}`}>{SUIT_SYMBOL[suitOf(game.upcard)]}</span>
    </>
  );
}

function BidControls({ game, loner, onLoner, onAct }: { game: EuchreState; loner: boolean; onLoner(v: boolean): void; onAct(a: Action): void }) {
  const round1 = game.phase === 'bid1';
  return (
    <div className="bid">
      {/* Round one's button and round two's suits share one cell, the other round's drawn there unseen (a span, not a
          button) to hold its room, so Go alone and Pass sit where they sat whichever round it is and whoever deals
          (rule 1; the pinned probe). */}
      <div className="bid__first">
        {round1 ? (
          <button type="button" className="btn btn--pass" onClick={() => onAct({ type: 'orderUp', alone: loner })}>
            <OrderWords game={game} loner={loner} />
          </button>
        ) : (
          <span className="btn btn--pass bid__sizer" aria-hidden="true">
            <OrderWords game={game} loner={loner} />
          </span>
        )}
        <div className={`bid__suits ${round1 ? 'bid__sizer' : ''}`} aria-hidden={round1 || undefined}>
          {callableSuits(game).map((s) =>
            round1 ? (
              <span key={s} className={`btn btn--suit btn--suit-${s}`}>
                {SUIT_SYMBOL[s]}
              </span>
            ) : (
              <button key={s} type="button" className={`btn btn--suit btn--suit-${s}`} onClick={() => onAct({ type: 'call', suit: s, alone: loner })} title={`Make ${s} trump${loner ? ', on a loner' : ''}`}>
                {SUIT_SYMBOL[s]}
              </button>
            ),
          )}
        </div>
      </div>
      <label className="bid__loner" title="Play it without your partner">
        <input type="checkbox" checked={loner} onChange={(e) => onLoner(e.target.checked)} /> Go alone
      </label>
      <button type="button" className="btn btn--primary" disabled={!canPass(game, YOU)} onClick={() => onAct({ type: 'pass' })} title={canPass(game, YOU) ? 'Pass' : 'The dealer must name a suit'}>
        Pass
      </button>
    </div>
  );
}
