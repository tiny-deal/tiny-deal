// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Hearts table: four seats round a cross of trick slots, a pass row while
 * the pass is being chosen, and each seat's penalty points beside its name.
 *
 * Two things here are Hearts-specific and worth knowing:
 *
 * - **The pass moves twelve cards in one engine action, and all twelve are
 *   seen to go.** Your three leave from where you last tapped them (the motion
 *   hook already remembers that), the three you are given fly into the places
 *   they will occupy, and the other seats' go from fan to fan, face down. A
 *   card is hidden where it lies until its flight lands.
 * - **Points, not tricks, are what a seat is reading.** So a seat's chip is
 *   its running penalty for the deal, and the queen and the jack get a mark of
 *   their own when they have gone, because those two cards decide the hand.
 */
import type { CSSProperties, ReactNode } from 'react';
import { displaySorted, suitOf, type Card } from '../../engine/cards';
import { JACK_OF_DIAMONDS, passTarget, QUEEN_OF_SPADES, type Seat } from '../../engine/hearts';
import { PhaseLabel, Tallies, Tally, TrickPile, TrumpChip } from '../kit/Kit';
import { OpenHand } from '../kit/OpenHand';
import { FourSeatTable } from '../kit/TableShell';
import { CROSS_POSITION as POSITION, TrickCross } from '../kit/TrickCross';
import { cardsPlayed, trickView, wonTricks } from '../kit/trickView';
import { pickOf } from '../kit/pick';
import { useTrickEvents, useTrickTable, useWholePack } from '../kit/useTrickTable';
import { SEAT_NAME, SEATS, YOU, type HeartsController } from './useHearts';

interface Props {
  c: HeartsController;
  confirm: boolean;
  /** The three cards you have tapped to pass, held by the app. */
  picked: readonly Card[];
  onPick(cards: readonly Card[]): void;
  /** Something of the caller's by your name, at the table's right edge; it takes no room (daily/Daily.tsx). */
  corner?: ReactNode;
}

/** You at the bottom; play goes to your left, so 1 is west, 2 north, 3 east. */

/** The phase label's word for the pass, capitalised as the owner writes it (2026-10-25: *Passing Left*). */
const PASS_WORD: Record<string, string> = { left: 'Left', right: 'Right', across: 'Across' };
const DIRECTION_WORD: Record<string, string> = { left: 'left', right: 'right', across: 'across', hold: 'nobody' };

export function HeartsTable({ c, confirm, picked, onPick, corner }: Props) {
  const { game, shownTrick, event, dealing, undealt } = c;
  // Choosing your three is open to you the whole time the pass is, not only on your turn.
  const passing = c.choosing;
  // Before the Dealer deals, nothing dealt is on the table.
  const hand = displaySorted(undealt ? [] : game.hands[YOU], null);
  const t = useTrickTable({ c, confirm, names: SEAT_NAME, hand, mayPremove: !c.passing, choosing: c.choosing, owing: c.owing, decided: c.decided });
  const { motion, timing, hidden, gathered } = t;
  const { hide, show, rect, lieIn, takeFrom, currentHand } = t.table;
  const pack = useWholePack(t, c, 52);

  const swept = event?.event.kind === 'sweep' ? event.event : null;
  const trick = trickView(game.handIndex, game.trick, shownTrick, swept?.plays);

  useTrickEvents(t, {
    event,
    view: trick,
    swept,
    pile: (winner) => `place-${winner}`,
    // The Dealer deals from their own place; every card is dealt, so the pack is gone after.
    deal: (e) => ({ perSeat: 13, mine: displaySorted(game.hands[YOU], null), from: () => rect('pack') ?? rect(`place-${e.dealer}`), ...pack.plan() }),
    own: (e, seq) => {
      // The other one, 'chose', shows nothing: the pass is everyone's at once.
      if (e.kind === 'passed') exchange(e, seq);
    },
  });

  function exchange(e: Extract<NonNullable<typeof event>['event'], { kind: 'passed' }>, seq: number) {
    // An exchange, not twelve plays (the design review's round 6): everyone's three go at once, each seat's from its
    // hand to the hand they are passed to. Yours leave together from the lifted fan, turning face down on the way; the
    // three you are given leave the giver as backs and turn toward you as they slip into their places; and between two
    // other seats three backs go from the top of one fan to the top of the next.
    const still = currentHand();
    // Read the whole exchange before any of its cards is hidden.
    const mine = e.mine.map((card) => takeFrom(card) ?? { rect: rect('hand'), angle: 0, raised: false });
    // In the order the eye finds them in the hand, not the engine's.
    const received = e.received.map((card) => ({ card, lie: lieIn(card, 'hand') ?? { rect: rect('hand'), angle: 0 } }));
    received.sort((a, b) => (a.lie.rect?.x ?? 0) - (b.lie.rect?.x ?? 0));
    const tops = SEATS.map((seat) => (seat === YOU ? [] : t.topBacks(seat, 3)));
    hide(e.received);
    const outStep = Math.round(timing.settle * 0.18);
    const inStep = Math.round(timing.settle * 0.32);
    // Yours are on their way before the ones you are given set off.
    const exchange = Math.round(timing.draw * 0.38);
    for (const giver of SEATS) {
      const to = passTarget(giver, e.direction);
      const toYou = to === YOU;
      if (giver !== YOU) t.backsAway(giver, 3);
      for (let i = 0; i < 3; i++) {
        const own = giver === YOU ? mine[i] : undefined;
        const from = own ?? tops[giver]![i];
        const given = toYou ? received[i] : undefined;
        const place = given?.lie ?? tops[to]![i];
        void motion
          .fly({
            card: own ? e.mine[i]! : (given?.card ?? 'back'),
            turn: own ? 'down' : given ? 'up' : undefined,
            from: from?.rect ?? t.seatRect(giver),
            fromAngle: from?.angle,
            fromElev: own?.raised ? 'raised' : 'rest',
            to: place?.rect ?? t.seatRect(to),
            toAngle: place?.angle,
            kind: toYou ? 'pickup' : 'discard',
            duration: toYou ? timing.draw : Math.round(timing.draw * 0.86),
            delay: toYou ? exchange + i * inStep : i * outStep,
            // Each back waits in its place in the giver's hand until it leaves.
            hold: true,
            seed: seq + giver * 10 + i,
          })
          .then(() => {
            if (!still()) return;
            if (given) show([given.card]);
            else t.backsAway(to, -1);
          });
      }
    }
  }

  // Hearts are broken once a heart has landed: the engine knows on the play, the felt once its flight is down (rule 3).
  // A trick being gathered is hidden while its packet flies, but its cards had all landed, so they still count.
  const gathering = new Set<Card>(swept ? cardsPlayed(swept) : []);
  const broken = game.heartsBroken && [...game.tricks.flatMap((t) => t.plays), ...game.trick].some((p) => suitOf(p.card) === 'H' && (!hidden.has(p.card) || gathering.has(p.card)));

  const pick = pickOf({ count: 3, picked, onPick, table: t.table });

  /** A seat's name. What it has taken is on its pile; the pass is everyone's at once, so nothing says who has chosen. */
  const seatLabel = (seat: Seat) => (
    <div className="hseat__label">
      {t.seatName(seat, { textClass: 'hseat__name', chips: null })}
    </div>
  );

  /**
   * A seat's place (docs/plans/18-on-the-line.md), on the line from its hand
   * to the middle: the tricks it has taken, or, at the Dealer's before the
   * deal, the pack. The two are never there at once: the hand's tricks have
   * gathered into the pack by the time it is dealt from.
   */
  const pileOf = (seat: Seat) => wonTricks(game.tricks, cardsPlayed, shownTrick && cardsPlayed(shownTrick), seat);
  /**
   * The hand's points where they are being won (docs/design.md → pile chips):
   * the hearts on this pile, the queen, the J♦. Counted from the pile as the
   * table shows it, so a trick still in the middle (rule 3) isn't counted yet.
   */
  const tallies = (pile: readonly (readonly Card[])[]) => {
    const cards = pile.flat();
    const hearts = cards.filter((c) => suitOf(c) === 'H').length;
    const jack = game.rules.jack && cards.includes(JACK_OF_DIAMONDS);
    if (hearts === 0 && !cards.includes(QUEEN_OF_SPADES) && !jack) return null;
    return (
      <Tallies lift={pile.length}>
        {hearts > 0 && <Tally value={hearts} suit="H" label={`${hearts} heart${hearts === 1 ? '' : 's'}`} />}
        {cards.includes(QUEEN_OF_SPADES) && <Tally value={13} rank="Q" suit="S" label="the queen of spades: 13" />}
        {jack && <Tally value="−10" rank="J" suit="D" label="the jack of diamonds: −10" />}
      </Tallies>
    );
  };
  const place = (seat: Seat) => (
    <div className={`kit4__place kit4__place--${POSITION[seat]}`} data-anchor={`place-${seat}`} aria-label={`${SEAT_NAME[seat]} tricks`}>
      {!gathered && <TrickPile tricks={pileOf(seat)} hidden={hidden} />}
      {!gathered && tallies(pileOf(seat))}
      {pack.at(seat)}
    </div>
  );

  /** A hand face up; the card it has in this trick keeps its empty place until the trick is gathered. */
  const openHand = (seat: Seat) => {
    const out = [...game.trick, ...(shownTrick?.plays ?? [])].filter((p) => p.seat === seat).map((p) => p.card);
    return <OpenHand anchor={`seat-${seat}`} at={POSITION[seat] as 'left' | 'top' | 'right'} cards={displaySorted([...new Set([...game.hands[seat], ...out])], null)} out={out} label={`${SEAT_NAME[seat]}’s hand`} />;
  };

  /** The hand across, fanned at the top; a side seat's, held sideways at the edge. */
  const otherHand = (seat: Seat) =>
    c.open ? openHand(seat) : (seat === 2 ? t.backFan(seat, 'across', 3) : t.backFan(seat, { side: POSITION[seat] as 'left' | 'right' }, 2));

  const seatClass = (seat: Seat) => `hseat hseat--${POSITION[seat]} ${t.waitingOn(seat) ? 'hseat--active' : ''}`;

  /** What the pass asks of you; null when it asks nothing. */
  const passAction = () => {
    if (passing) {
      const word = DIRECTION_WORD[c.direction] ?? c.direction;
      return pick.buttons(`Pass ${word} to ${SEAT_NAME[c.passTo]}`, c.pass);
    }
    return null;
  };

  return (
    <FourSeatTable
      root={t.root}
      className={c.open ? 'htable htable--open' : 'htable'}
      label="Hearts table"
      top={{
        className: seatClass(2),
        children: (
          <>
            {seatLabel(2)}
            {otherHand(2)}
          </>
        ),
      }}
      left={{
        className: seatClass(1),
        children: (
          <>
            {seatLabel(1)}
            {otherHand(1)}
          </>
        ),
      }}
      middle={
        <>
          {game.phase === 'pass' && !dealing && !undealt && (
            <PhaseLabel main={`Passing ${PASS_WORD[c.direction] ?? c.direction}`} note={`To ${SEAT_NAME[c.passTo]}`} />
          )}
          {([2, 1, 3, 0] as Seat[]).map((seat) => place(seat))}
          <div className="hbroken" data-anchor="broken" data-broken={broken}>
            {!undealt && (game.phase === 'play' || shownTrick !== null) && <TrumpChip suit="H" word={broken ? 'Broken' : 'Not Broken'} className={broken ? '' : 'hbroken--not'} trump={false} />}
          </div>
          <TrickCross view={trick} hidden={hidden} order={SEATS} className="htrick" slotClass="htrick__slot" />
        </>
      }
      right={{
        className: seatClass(3),
        children: (
          <>
            {seatLabel(3)}
            {otherHand(3)}
          </>
        ),
      }}
      actions={{
        className: 'haction',
        children: t.action(passAction()),
      }}
      you={{
        className: `hseat hseat--bottom ${t.waitingOnYou ? 'hseat--active' : ''}`,
        children: (
          <>
            {seatLabel(YOU)}
            {corner}
            {t.yourHand({
              className: 'hand hhand',
              style: { '--turn-time': `${Math.round(timing.settle * 1.2)}ms` } as CSSProperties,
              choose: passing ? pick.tap : null,
              also: (card) => ({
                selected: t.intent.selected === card || pick.has(card),
                // The three you were just given, marked until you play one.
                highlighted: game.tricks.length === 0 && game.received[YOU]?.includes(card),
              }),
            })}
          </>
        ),
      }}
    />
  );
}
