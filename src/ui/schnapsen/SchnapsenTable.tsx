// SPDX-License-Identifier: AGPL-3.0-or-later
import { cardName, displaySorted, makeCard, SUIT_SYMBOL, type Card } from '../../engine/cards';
import type { Seat } from '../../engine/schnapsen';
import { CardBack, CardView } from '../CardView';
import { Pack, TrickPile, TrumpChip } from '../kit/Kit';
import { TwoSeatTable } from '../kit/TableShell';
import { leadPlays } from '../kit/trickMotion';
import { TrickSlots } from '../kit/TrickCross';
import { trickView, wonTricks } from '../kit/trickView';
import { useDealerPack, useTrickEvents, useTrickTable } from '../kit/useTrickTable';
import { SEAT_NAME, YOU, type SchnapsenController } from './useSchnapsen';
import { useTrumpFirst } from '../handSort';

interface Props {
  c: SchnapsenController;
  confirm: boolean;
}

const OPP: Seat = 1;

export function SchnapsenTable({ c, confirm }: Props) {
  const { game, shownTrick, yourTurn, canExchange, canClose, marriageSuits, event, dealing, toDeal, undealt } = c;
  const trumpFirst = useTrumpFirst();
  const hand = displaySorted(undealt ? [] : game.hands[YOU], game.trumpSuit, trumpFirst);
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand });
  const { motion, timing, hidden, gathered, dealer } = t;
  const { hide, reveal, show, rect, lieAt, takeIn, takeFrom, remember, elementFor, currentHand } = t.table;
  /** The pack waits at the Dealer's place until the deal has landed, then is set down in the middle as the talon. */
  const [packAt, setPackAt] = useDealerPack<'moving' | 'middle'>(undealt, 'middle');

  // The trick on show, as plays in lead order; Schnapsen keys its poses on hand 0 everywhere, as it did before.
  const swept = event?.event.kind === 'sweep' ? { plays: leadPlays(event.event.leader, event.event.cards), winner: event.event.winner } : null;
  const trick = trickView(0, leadPlays(game.leader, game.trick), shownTrick && { plays: leadPlays(shownTrick.leader, shownTrick.cards), winner: shownTrick.winner }, swept?.plays);

  useTrickEvents(t, {
    event,
    view: trick,
    swept,
    // Their pile, in front of them.
    pile: (winner) => `place-${winner}`,
    deal: (e) => {
      const at = () => rect('pack') ?? rect(`place-${e.dealer}`);
      setPackAt('dealer');
      return {
        perSeat: 5,
        mine: displaySorted(game.hands[YOU], game.trumpSuit, trumpFirst),
        from: at,
        onThrown: t.deal.setThrown,
        // The rest is set down in the middle as the talon, the trump card under it.
        onAllDealt: () => {
          const from = at();
          setPackAt('moving');
          void motion.fly({ card: 'back', pack: 10, from, to: rect('talon-pack'), fromElev: 'flat', toElev: 'flat', kind: 'draw', seed: 99 }).then(() => setPackAt('middle'));
        },
      };
    },
    own: (e, seq) => {
      if (e.kind === 'draw') drawTwo(e, seq);
      else if (e.kind === 'exchange') exchange(e, seq);
    },
  });

  /**
   * The trump Jack for the trump card under the talon, whoever makes it: the two cross, each to the other's place. Both
   * are known to the table, so theirs turns up as it leaves their hand, and the one they take turns down on its way in.
   */
  function exchange({ seat, jack, taken }: Extract<NonNullable<typeof event>['event'], { kind: 'exchange' }>, seq: number) {
    const still = currentHand();
    const under = lieAt('.sntalon__face .card', 'talon');
    const top = seat === YOU ? undefined : t.topBacks(seat, 1)[0];
    const from = seat === YOU ? takeFrom(jack) : top;
    hide(seat === YOU ? [jack, taken] : [jack]);
    void motion
      .fly({ card: jack, turn: seat === YOU ? undefined : 'up', from: from?.rect ?? t.seatRect(seat), fromAngle: from?.angle, to: under?.rect ?? null, toAngle: under?.angle, kind: 'discard', duration: timing.draw, seed: seq })
      .then(() => {
        if (still()) show([jack]);
      });
    if (seat === YOU) {
      void takeIn(taken, { from: under, kind: 'pickup', seed: seq + 1 });
      return;
    }
    t.backsAway(seat, 1);
    void motion
      .fly({ card: taken, turn: 'down', from: under?.rect ?? null, fromAngle: under?.angle, to: top?.rect ?? t.seatRect(seat), toAngle: top?.angle, kind: 'pickup', seed: seq + 1 })
      .then(() => {
        if (still()) t.backsAway(seat, -1);
      });
  }

  /** After a trick each seat draws, the winner first. */
  function drawTwo(e: Extract<NonNullable<typeof event>['event'], { kind: 'draw' }>, seq: number) {
    const pack = lieAt('[data-anchor="talon"] .kit-pack__card .card', 'talon');
    if (e.winnerCard) hide([e.winnerCard]);
    if (e.loserCard) hide([e.loserCard]);
    const launch = () => {
      // Yours come up out of the pack into their place in your hand, turning on the way; theirs go as backs.
      const draw = (card: Card | null, seat: Seat, delay: number, seed: number) => {
        if (!card) return;
        if (seat === YOU) void takeIn(card, { from: pack, kind: 'draw', turn: 'up', delay, seed });
        else void motion.fly({ card: 'back', from: pack?.rect ?? null, to: t.seatRect(seat), kind: 'draw', fade: true, delay, seed }).then(() => reveal([card]));
      };
      draw(e.winnerCard, e.winner, 0, seq);
      draw(e.loserCard, e.winner === YOU ? OPP : YOU, timing.draw * 0.45, seq + 1);
    };
    window.requestAnimationFrame(() => window.requestAnimationFrame(launch));
  }

  /** Your Jack leaves from where it lies in your hand. */
  const exchangeYours = () => {
    const jack = makeCard(11, game.trumpSuit);
    const el = elementFor(jack);
    if (el) remember(jack, el);
    c.exchangeTrump();
  };

  const cue = (() => {
    if (dealing) return '';
    if (t.intent.selected) return null; // replaced by the Play / Premove button
    if (t.premoveCue !== null) return t.premoveCue;
    if (!yourTurn) return '';
    return t.playCue;
  })();

  const pileOf = (seat: Seat) => wonTricks(game.tricks, (trick) => trick.cards, shownTrick && shownTrick.cards, seat);
  const talonCount = undealt ? 20 : game.talon.length + (game.trumpDrawn ? 0 : 1);
  const packHere = (seat: Seat) => dealer === seat && (undealt || packAt === 'dealer' || toDeal !== null);
  // At the hand's end what is left of it gathers into the next Dealer's pack.
  const talonShown = !undealt && packAt === 'middle' && !(toDeal !== null && gathered);
  const place = (seat: Seat) => (
    <div className={`kit__place kit__place--${seat === YOU ? 'you' : 'across'}`} data-anchor={`place-${seat}`} aria-label={seat === YOU ? 'Your tricks' : `${SEAT_NAME[seat]}’s tricks`}>
      {!gathered && <TrickPile tricks={pileOf(seat)} hidden={hidden} />}
      {packHere(seat) && <Pack count={toDeal !== null || undealt ? 20 : 20 - (t.deal.thrown ?? 0)} anchor="pack" fill={t.handover.packFill} />}
    </div>
  );

  // Offered once the talon is down: the exchange and the close are made with a card lying there.
  const actions = talonShown && (marriageSuits.length > 0 || canExchange || canClose);

  const between = t.dealAction();

  return (
    <TwoSeatTable
      root={t.root}
      className="sntable"
      label="Schnapsen table"
      across={{
        className: 'snseat--top',
        children: (
          <>
            {t.seatName(OPP)}
            {t.backFan(OPP, 'across', 3)}
          </>
        ),
      }}
      acrossPlace={place(OPP)}
      middle={{
        children: (
          <>
            <div className="kit__stock sntalon" data-anchor="talon" aria-label="Talon">
              <span className="sntalon__spot" data-anchor="talon-pack" aria-hidden="true" />
              {talonShown && talonCount > 0 && (
                <Pack count={talonCount}>
                  {/* The trump card lies crosswise under the talon, only its index
                      showing. Closing the talon turns it face down on top, still crosswise. */}
                  {!game.trumpDrawn && (
                    <div className={`sntalon__trump kit-lying ${game.closed ? 'sntalon__trump--closed' : ''}`} data-card={game.closed ? undefined : game.trumpCard} data-under={game.closed ? undefined : ''} aria-label={game.closed ? 'The talon, closed' : `Trump: ${cardName(game.trumpCard)}`}>
                      <div className="sntalon__flip">
                        <div className="sntalon__face">
                          <CardView card={game.trumpCard} size="table" ghost={hidden.has(game.trumpCard)} />
                        </div>
                        <div className="sntalon__back">
                          <CardBack size="table" />
                        </div>
                      </div>
                    </div>
                  )}
                  {talonCount > 1 && <span className="stock__count">{talonCount}</span>}
                </Pack>
              )}
              {/* Trump, under the talon, in a spot held for it: the trump card is drawn, or turned down when the talon closes. */}
              <div className="kit-trumpspot" data-anchor="trump">
                {/* Only once the talon, and the trump card under it, are on the table: never while the deal is still flying. */}
                {talonShown && <TrumpChip suit={game.trumpSuit} word="Trump" />}
              </div>
            </div>
            {/* The follower's card lies on the leader's: the plays' order. */}
            <TrickSlots view={trick} hidden={hidden} order={[1, 0] as Seat[]} className="kit-trick sntrick" slotClass={(seat) => `kit-trick__slot kit-trick__slot--${seat === YOU ? 'you' : 'across'}`} />
          </>
        ),
      }}
      yourPlace={place(YOU)}
      actions={{
        className: 'snstatus',
        children: (
          <>
            {between !== undefined ? between : game.phase === 'handOver' ? null : cue !== null ? (
              actions ? (
                // The strip already says it is your lead; the row holds what you can do.
                <div className="snactions">
                  {marriageSuits.map((suit) => {
                    const king = game.hands[YOU].find((cd) => cd[0] === 'K' && cd[1] === suit)!;
                    const bonus = suit === game.trumpSuit ? 40 : 20;
                    return (
                      <button key={suit} type="button" className="btn" onClick={() => c.playMarriage(king)} title={`Lead the ${SUIT_SYMBOL[suit]} king, declaring the marriage`}>
                        {SUIT_SYMBOL[suit]} marriage +{bonus}
                      </button>
                    );
                  })}
                  {canExchange && (
                    <button type="button" className="btn" onClick={exchangeYours} title={`Swap your ${SUIT_SYMBOL[game.trumpSuit]}J for the exposed trump card`}>
                      Exchange {SUIT_SYMBOL[game.trumpSuit]}J
                    </button>
                  )}
                  {canClose && (
                    <button type="button" className="btn" onClick={c.close} title="Stop drawing: from now on you must follow suit and beat it">
                      Close the talon
                    </button>
                  )}
                </div>
              ) : (
                <span className={`status__text ${cue ? 'status__text--you' : ''}`}>{cue}</span>
              )
            ) : (
              t.commitAction()
            )}
          </>
        ),
      }}
      you={{
        className: `snseat--bottom ${t.waitingOnYou ? 'snseat--active' : ''}`,
        children: (
          <>
            {t.seatName(YOU, { name: 'You' })}
            {t.yourHand({ className: 'hand snhand', spread: 3 })}
          </>
        ),
      }}
    />
  );
}
