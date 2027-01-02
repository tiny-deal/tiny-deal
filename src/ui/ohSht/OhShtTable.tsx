// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Oh Sh*t table (docs/plans/20-oh-sht.md): the kit's arc of seats, from the owner's pick of the board's B
 * (2026-10-18). The others, three to five of them (a Table Rule), sit across the top in the order play goes round from you, each in a column of its
 * own that stacks everything about them: their name, their hand, their bid and the strip where their won tricks
 * lie. The outer two columns sit lower than the rest, round a trick that forms as a pile in the middle of the
 * table (the owner, 2026-10-19): each card slid in from its player's side, a few degrees off square, and laid where
 * it covers no card played before it (kit/arcPile.ts). Your tricks lie to the pile's left.
 *
 * Two things here are Oh Sh*t's own:
 *
 * - **The turned card is set aside.** (Four hands of thirteen take the whole pack: nothing is turned, nothing lies
 *   aside, and the chip there says *No trump*.) After the deal the Dealer turns the pack's top card, and its suit is trump for
 *   the hand: it lies face up on what is left of the pack, on the Dealer's strip, while everyone bids, the trump
 *   chip across the strip's foot. Once the last bid is said the pack tucks away, small, against the Dealer's hand,
 *   so it is plainly not in play (the owner, 2026-10-19); the chip stays. The engine knows trump the moment the hand
 *   is dealt; the table turns the card only once the last dealt card has landed (rule 3). At the hand's end the pack
 *   and the turned card gather with the tricks.
 * - **A bid is a number, said out loud.** Your bid is a row of numbers, 0 to the hand's size; the Dealer's
 *   forbidden one is shown, faded, and refused. A seat's bid chip carries its tricks over its bid once it
 *   has won one (NN's convention, *1 / 2*), and its result at the hand's end (*Made 2*).
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { displaySorted, type Card } from '../../engine/cards';
import { handSizes, trumpOf, type Seat } from '../../engine/ohSht';
import { CardView } from '../CardView';
import { useTrumpFirst } from '../handSort';
import { bidChip } from '../kit/bidChip';
import { ArcColumn, ArcTable, ArcTrick } from '../kit/ArcTable';
import { onTopOf, Pack, PhaseLabel, TrickPile, TrumpChip } from '../kit/Kit';
import { cardsPlayed, trickView, wonTricks } from '../kit/trickView';
import { useTrickEvents, useTrickTable } from '../kit/useTrickTable';
import { bidOutcome } from './narration';
import { othersOf, SEAT_NAME, TRUMP_TURN_MS, YOU, type OhShtController } from './useOhSht';

interface Props {
  c: OhShtController;
  confirm: boolean;
}

const DECK = 52;

export function OhShtTable({ c, confirm }: Props) {
  const { game, shownTrick, yourTurn, event, dealing, toDeal, undealt } = c;
  const others = othersOf(game);
  const trumpFirst = useTrumpFirst();
  const trump = trumpOf(game);
  // Before the Dealer deals, nothing dealt is on the table.
  const hand = displaySorted(undealt ? [] : game.hands[YOU], trump, trumpFirst);
  /** The turned card: face down until the deal has landed, then turning, then up for the hand. */
  const [turned, setTurned] = useState<'down' | 'turning' | 'up'>('up');
  /**
   * Where what is left of the pack lies: with the Dealer while they deal, then flying to its place aside, where the
   * card is turned (the owner, 2026-10-24: out of the columns, small, the trump chip beside it).
   */
  const [packAt, setPackAt] = useState<'dealer' | 'moving' | 'aside'>('aside');
  /** What the deal leaves in the pack: none when four are dealt thirteen. */
  const left = DECK - game.rules.seats * game.size;
  /** The most cards a hand of this game has: your fan keeps one size of card for it all game (rule 1). */
  const most = handSizes(game.rules).at(-1)!;
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand });
  // At the hand's end its cards, the pack and the turned card gather into the next Dealer's pack.
  const { motion, hidden, gathered, dealer, handover, waitingOn: waiting } = t;
  const { rect } = t.table;
  const { thrown, setThrown } = t.deal;

  const bidding = yourTurn && game.phase === 'bid';

  // However the deal ended (a room's jump cuts its flights short), once it has the turned card is up.
  useEffect(() => {
    if (!dealing && !undealt) setTurned((t) => (t === 'down' ? 'up' : t));
  }, [dealing, undealt]);


  useTrickEvents(t, {
    event,
    // The pile's slots carry the whole pose (kit/arcPile.ts): no paper pose on top, so the view's hand key is unused, and a
    // card lands at its place's own angle and never turns again.
    view: trickView(0, game.trick, shownTrick),
    posed: false,
    swept: event?.event.kind === 'sweep' ? event.event : null,
    // Their pile, on their strip.
    pile: (winner) => `pile-${winner}`,
    // The deal leaves the Dealer's pack, which this render has not drawn yet (the pack aside still holds its anchor):
    // dealRound measures it on the next render, once it is down (the owner, 2026-12-21).
    deal: (e, seq) => {
      setTurned('down');
      setPackAt('dealer');
      setThrown(0);
      return {
        perSeat: e.size,
        mine: displaySorted(game.hands[YOU], trump, trumpFirst),
        // The Dealer deals from their own strip.
        from: () => rect('pack') ?? rect(`pile-${e.dealer}`),
        onThrown: setThrown,
        // Everything dealt: what is left of the pack goes aside, and there the next card is turned: its suit is trump.
        onAllDealt: () => {
          const from = rect('pack');
          const to = rect('aside');
          const turn = () => {
            setPackAt('aside');
            setTurned('turning');
            window.setTimeout(() => setTurned('up'), TRUMP_TURN_MS);
          };
          if (!from || !to || left === 0) return turn();
          setPackAt('moving');
          void motion.fly({ card: 'back', pack: left, from, to, fromElev: 'flat', kind: 'gather', seed: seq + 99 }).then(turn);
        },
      };
    },
    // Its other event, a bid, is said out loud: the chip says it, on the seat's own line.
  });

  const ended = game.phase === 'handOver' || game.phase === 'over';

  const inMiddle = new Set<Card>(shownTrick ? shownTrick.plays.map((p) => p.card) : []);
  const pileOf = (seat: Seat) => wonTricks(game.tricks, cardsPlayed, shownTrick && cardsPlayed(shownTrick), seat);

  /**
   * A seat's bid, said: its chip, with its tricks over it once play starts, and its result once the hand's last
   * trick has swept (rule 3: counted as the table shows them, not as the engine already knows).
   */
  const bidOf = (seat: Seat) => {
    const bid = game.bids[seat];
    if (bid === null || undealt) return null;
    const shownTricks = game.tricks.filter((x) => x.winner === seat && !x.plays.some((p) => hidden.has(p.card) || inMiddle.has(p.card))).length;
    const done = ended && c.settled;
    const chip = done ? bidOutcome(bid, game.tricksWon[seat]) : bidChip(bid, shownTricks, t.counting);
    return (
      <span className={`chip osbid ${!done ? '' : game.tricksWon[seat] === bid ? 'osbid--made' : 'osbid--missed'}`} data-bid={seat} title={chip.title}>
        {chip.text}
      </span>
    );
  };

  /**
   * The Dealer's pack. While the table waits on the next Dealer it is the whole pack, on their strip, filling as the
   * last hand gathers into it, and the deal leaves from it, thinning as the cards go. Then what is left flies aside.
   */
  const deck = (seat: Seat) => {
    if (toDeal === seat) {
      return (
        <div className="kit5__deck">
          <Pack count={DECK} anchor="pack" fill={handover.packFill} />
        </div>
      );
    }
    if (undealt || game.dealer !== seat || packAt === 'aside' || toDeal !== null) return null;
    return (
      <div className="kit5__deck" data-packed="dealer">
        <Pack count={thrown === null ? left : DECK - thrown} anchor={packAt === 'dealer' ? 'pack' : undefined} hidden={packAt === 'moving'} />
      </div>
    );
  };
  /**
   * The pack aside, once dealt: what is left of it, at a trick card's size at the right of the table, the turned card
   * face up on it and the trump chip at its foot, until the hand gathers it into the next Dealer's pack. Its place is held all game.
   */
  const aside = () => {
    const shown = !undealt && packAt !== 'dealer' && !(toDeal !== null && gathered);
    return (
      <div className="kit5__aside" data-anchor="aside">
        {shown && left > 0 && (
          <div className="kit5__deck kit5__deck--aside" style={packAt === 'moving' ? { visibility: 'hidden' } : undefined}>
            <Pack count={thrown === null ? left : DECK - thrown} anchor={toDeal === null && packAt === 'aside' ? 'pack' : undefined}>
              {turned !== 'down' && game.trumpCard && (
                <div className="stock__faceup kit-lying" data-card={game.trumpCard}>
                  <CardView card={game.trumpCard} size="table" arriveDelay={turned === 'turning' ? 0 : undefined} />
                </div>
              )}
            </Pack>
          </div>
        )}
        {shown && packAt === 'aside' && turned !== 'down' && (
          <span className="kit5__trump" data-anchor="trump">
            <TrumpChip suit={trump} word={trump ? 'Trump' : 'No trump'} />
          </span>
        )}
      </div>
    );
  };

  /** A seat's won tricks: on its strip, or for you beside the pile; its bid chip on top of them (the owner, 2026-10-24). */
  const wonPile = (seat: Seat) => (
    <div
      className={`kit5__pile ${seat === YOU ? 'kit5__pile--you' : ''}`}
      data-anchor={`pile-${seat}`}
      aria-label={`${SEAT_NAME[seat]} tricks`}
      style={onTopOf(gathered ? [] : pileOf(seat))}
    >
      {!gathered && <TrickPile tricks={pileOf(seat)} hidden={hidden} />}
      {bidOf(seat)}
    </div>
  );

  const column = (seat: Seat) => (
    <ArcColumn
      key={seat}
      seat={seat}
      seats={game.rules.seats}
      name={SEAT_NAME[seat]}
      waiting={waiting(seat)}
      dealer={dealer === seat}
      // Reserved for the last hand's, the most there are.
      backs={t.backFan(seat, { plain: 'kit5__backs' }, 2)}
      strip={wonPile(seat)}
    >
      {deck(seat)}
    </ArcColumn>
  );

  const bidRow = () => {
    // Numbers in order, 0 to the hand's size. The Dealer's forbidden one is there, faded like any number you can't bid, and refused.
    const all = Array.from({ length: game.size + 1 }, (_, n) => n);
    return (
      <div className={`osbids ${all.length > 11 ? 'osbids--many' : ''}`} style={{ '--half': Math.ceil(all.length / 2) } as CSSProperties} role="group" aria-label="Your bid">
        {all.map((n) => {
          const no = n === c.forbidden;
          return (
            <button
              key={n}
              type="button"
              className={`btn btn--pass osbids__n ${no ? 'osbids__n--no' : ''}`}
              disabled={no || !c.bids.includes(n)}
              title={no ? `The Dealer may not bid ${n}: the bids would add up to ${game.size}` : `Bid ${n}`}
              aria-label={no ? `${n}, not allowed: the bids would add up to ${game.size}` : `Bid ${n}`}
              onClick={() => c.bid(n)}
            >
              {n}
            </button>
          );
        })}
      </div>
    );
  };

  const bidsNeeded = () => {
    const need = (game.bids[YOU] ?? 0) - game.tricksWon[YOU];
    return need > 0 ? `need ${need}` : need === 0 ? 'no more' : `${-need} too many`;
  };

  return (
    <ArcTable
      root={t.root}
      className="ostable"
      label="Oh Sh*t table"
      seats={game.rules.seats}
      middle={
        <>
          {game.phase === 'bid' && !dealing && !undealt && <PhaseLabel main="Bidding" note="Bid how many tricks you will take" more={`${game.bids.reduce<number>((t, b) => t + (b ?? 0), 0)} of ${game.size} bid so far`} />}
          {others.map((seat) => column(seat))}
          <ArcTrick seats={game.rules.seats} game={game} shownTrick={shownTrick} hidden={hidden} />
          {/* Yours: your tricks to the pile's left and, when you deal, the pack to its right; the pack aside there too. */}
          {wonPile(YOU)}
          <div className="kit5__deck-you">{deck(YOU)}</div>
          {aside()}
        </>
      }
      actionsClass="osaction"
      actions={t.action(bidding && turned === 'up' ? bidRow() : null, bidsNeeded)}
      waitingOnYou={t.waitingOnYou}
      you={
        <>
          {t.seatName(YOU)}
          {t.yourHand({ className: 'hand oshand', style: { '--most': most } as CSSProperties })}
        </>
      }
    />
  );
}
