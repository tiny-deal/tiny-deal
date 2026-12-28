// SPDX-License-Identifier: AGPL-3.0-or-later
import { useLayoutEffect, useRef, useState } from 'react';
import type { MoveAnalysis } from '../analysis/analyze';
import { cardName, displaySorted, type Card } from '../engine/cards';
import { faceUpCard, other, type GameState, type PlayerId, type Trick } from '../engine/germanWhist';
import { CardBack, CardView, type Outline } from './CardView';
import { Heap, Pack, PinnedGroups, SeatName, TrickPile, TrumpChip } from './kit/Kit';
import { useHandover } from './kit/useHandEnd';
import { useDealDisplay } from './kit/useDealDisplay';
import { BackFan } from './kit/BackFan';
import { HandFan } from './kit/HandFan';
import { TwoSeatTable } from './kit/TableShell';
import { angleAt, leadPlays, poseIn } from './kit/trickMotion';
import { trickFlights } from './kit/trickFlights';
import { TrickSlots } from './kit/TrickCross';
import { trickView } from './kit/trickView';
import { useTableMotion } from './motion/useTableMotion';
import { AI, HUMAN, turnFlipMs, turnSweepMs, type StampedWhistEvent } from './useGame';
import { useHandIntent } from './useHandIntent';
import { useTrumpFirst } from './handSort';

interface Props {
  game: GameState;
  shownTrick: Trick | null;
  legal: readonly Card[];
  canPlay: boolean;
  thinking: boolean;
  onPlay(card: Card): void;
  aiLabel: string;
  /** Require a second tap on a lifted card before it is played. */
  confirm: boolean;
  /** Review mode: both hands face up, no play, graded card annotations. */
  review?: {
    moveIndex: number;
    annotation: MoveAnalysis | null;
    line: { which: 'played' | 'best'; cardsIn: number; trickIndex: number | null } | null;
    lingering: boolean;
  } | null;
  /** Table events to animate (null in review). */
  event?: StampedWhistEvent | null;
  dealing?: boolean;
  /** Keep the build tricks face up in their places (the player has not turned them over yet). */
  holdPile?: boolean;
  /** When set, your place is tappable to turn the build tricks over. */
  onTurnPile?: () => void;
  /** A room's deal not yet dealt: the seat the table is waiting on to deal it. */
  toDeal?: PlayerId | null;
  /** Nothing has been dealt yet: no hands, and the stock's top card not yet turned. */
  undealt?: boolean;
  /** You deal. */
  onDeal?: () => void;
  /** The bottom seat's name: *You*, unless the lab is looking from another chair. */
  youLabel?: string;
}

/** Every card of the build phase's tricks, in the order they were played. */
function buildCards(game: GameState): Card[] {
  return game.tricks.filter((t) => t.faceUp !== undefined).flatMap((t) => [...t.cards]);
}

/** Who won the trick a card was played to. */
function winnerOf(game: GameState, card: Card): PlayerId {
  return game.tricks.find((t) => t.cards.includes(card))?.winner ?? HUMAN;
}

function outlineFor(card: Card, a: MoveAnalysis | null): Outline | undefined {
  if (!a) return undefined;
  if (card === a.played) return a.mark === 'best' ? 'best' : a.mark;
  if (a.best.includes(card)) return 'best';
  return undefined;
}

/**
 * The mover's final score if this card is played and both sides play perfectly
 * after. Shown only on the played card and the best card(s) to keep the fan quiet.
 */
function badgeFor(card: Card, a: MoveAnalysis | null): string | undefined {
  if (!a || (card !== a.played && !a.best.includes(card))) return undefined;
  const f = a.finals[card];
  return f === undefined ? undefined : String(f[a.player]);
}

export function Table({ game, shownTrick, legal, canPlay, thinking, onPlay, aiLabel, confirm, review, event, dealing, holdPile, onTurnPile, toDeal = null, undealt = false, onDeal, youLabel = 'You' }: Props) {
  const reviewing = review != null;
  const trumpFirst = useTrumpFirst();
  const root = useRef<HTMLElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const table = useTableMotion(root, handRef);
  const { motion, timing, hidden, arriving, hide, clearHidden, rect, lieIn, lieAt, takeIn, elementFor, remember, forgetTaps, landing, dealRound } = table;
  const deal = useDealDisplay(undealt, dealing ?? false);
  const { dealtBacks, reset: resetDeal } = deal;
  // The trick on show, as plays in lead order; German Whist keys its poses on hand 0 everywhere, as it did before.
  const trick = trickView(
    0,
    leadPlays(game.leader, game.trick),
    shownTrick && { plays: leadPlays(shownTrick.leader, shownTrick.cards), winner: shownTrick.winner },
    event?.event.kind === 'sweep' ? leadPlays(event.event.leader, event.event.cards) : undefined,
  );
  /**
   * The engine draws the moment a build trick completes, but the table shows
   * the trick, gathers it, and only then animates the draw. Until the draw
   * event fires, the stock and your hand keep showing the pre-draw position:
   * during the linger that is the shown trick, and through the gather it is
   * the trick held here.
   */
  const [heldDraw, setHeldDraw] = useState<Trick | null>(null);
  /** The stock's top card stays face down until the last dealt card has landed, then turns. */
  const [stockTurn, setStockTurn] = useState<'down' | 'turning' | 'up'>('up');
  /**
   * Where the pack is: at the Dealer's place until the deal has landed, then
   * set down in the middle as the stock (docs/design.md → The table and motion).
   */
  const [packAt, setPackAt] = useState<'dealer' | 'moving' | 'middle'>('middle');
  /**
   * The build tricks, once turned: face up in their winners' places until
   * the turn, then flipped where they lie, then swept into a heap where the
   * stock was. `null` when there is nothing to animate (a reload mid-scoring
   * shows the heap at once).
   */
  const [sweep, setSweep] = useState<'flipping' | 'flying' | null>(null);
  // The hand's end: its cards gather into the next Dealer's pack.
  // The hand's end: the last packet settles, the piles gather into the next Dealer's pack, and the button follows.
  const handover = useHandover(root, toDeal, HUMAN, event?.event.kind === 'sweep' && !event.event.build ? event.seq : null, motion, rect);
  const { gathered, busy } = handover;
  // Layout effect, declared before the event handler below: a new deal resets
  // the table first, then the deal event hides the cards its flights carry.
  useLayoutEffect(() => {
    clearHidden();
    forgetTaps();
    resetDeal();
    setHeldDraw(null);
    setSweep(null);
  }, [game.seed, game.firstLeader, clearHidden, forgetTaps, resetDeal]);
  // While the table waits on the Dealer, the pack is at their place, and it
  // must still be there on the frame the deal starts, when `undealt` is
  // already false: the deal's flights leave from it.
  useLayoutEffect(() => {
    if (undealt) setPackAt('dealer');
  }, [undealt]);

  // Layout effect: cards a flight will carry must be hidden before the frame
  // that first contains them is painted, or they flash in place.
  useLayoutEffect(() => {
    if (!event) return;
    const e = event.event;
    const t = timing;
    const flights = trickFlights({ table, root: root.current, view: trick, seq: event.seq, you: HUMAN });
    switch (e.kind) {
      case 'play':
        flights.play({ seat: e.player, card: e.card });
        break;
      case 'sweep': {
        if (e.build) {
          const built = game.tricks[game.tricks.length - 1] ?? null;
          setHeldDraw(built);
          // Face up into the winner's place, pinned where the pair will lie.
          const land = landing();
          hide([...e.cards]);
          const plays = leadPlays(e.leader, e.cards);
          const from = plays.map((p) => ({ rect: rect(`paper-${p.seat}`) ?? rect(`slot-${p.seat}`), angle: angleAt(root.current, `slot-${p.seat}`) + poseIn(0, plays, p.seat).angle }));
          // Each to its own place in the pair, turned as it will lie there; the second waits on the trick until it goes.
          const to = e.cards.map((card) => lieIn(card, `place-${e.winner}`));
          e.cards.forEach((card, i) => {
            void motion
              .fly({ card, from: from[i]!.rect, fromAngle: from[i]!.angle, to: to[i]?.rect ?? rect(`place-${e.winner}`), toAngle: to[i]?.angle, toElev: 'rest', toFace: 'mini', kind: 'gather', delay: i * 70, hold: true, seed: event.seq + i })
              .then(() => land([card]));
          });
        } else {
          // The winner takes the trick as one packet, face down, to their pile.
          handover.track(event.seq, flights.sweep({ plays: leadPlays(e.leader, e.cards), winner: e.winner }, `place-${e.winner}`), table.currentHand());
        }
        break;
      }
      case 'draw': {
        // The card on offer leaves as it lies on the stock, a few degrees off square; the next one off the pack itself.
        const offer = lieAt('[data-anchor="stock"] .stock__faceup .card', 'stock');
        const pack = lieAt('[data-anchor="stock"] .kit-pack__card .card', 'stock');
        const loserCard = e.winner === HUMAN ? null : (game.tricks[game.tricks.length - 1]?.faceDown ?? null);
        // Open the gap and start the flight in the same beat: hide the card
        // (so it reserves its place invisibly) and let the fan settle for a
        // frame before measuring where the flight should land.
        const mine = e.winner === HUMAN ? e.faceUp : loserCard;
        if (mine) hide([mine]);
        setHeldDraw(null);
        const launch = () => {
          // 1. The face-up card to the winner.
          if (e.winner === HUMAN) void takeIn(e.faceUp, { from: offer, kind: 'draw', seed: event.seq });
          else void motion.fly({ card: e.faceUp, from: offer?.rect ?? null, fromAngle: offer?.angle, to: rect('seat-1'), kind: 'draw', fade: true, seed: event.seq });
          // 2. Then the face-down card to the loser.
          if (loserCard) void takeIn(loserCard, { from: pack, kind: 'draw', turn: 'up', delay: t.draw * 0.45, seed: event.seq + 1 });
          else void motion.fly({ card: 'back', from: pack?.rect ?? null, to: rect('seat-1'), kind: 'draw', fade: true, delay: t.draw * 0.45, seed: event.seq + 1 });
        };
        if (mine) window.requestAnimationFrame(() => window.requestAnimationFrame(launch));
        else launch();
        break;
      }
      case 'deal':
        setStockTurn('down');
        setPackAt('dealer');
        dealRound({
          // Two seats, and the non-dealer leads: the first card goes to the leader.
          seats: 2,
          perSeat: 13,
          dealer: other(game.firstLeader),
          you: HUMAN,
          mine: displaySorted(game.hands[HUMAN], game.trump, trumpFirst),
          from: () => rect('pack') ?? rect(`place-${other(game.firstLeader)}`),
          ...deal.report,
          onThrown: deal.setThrown,
          onPickedUp: () => {},
          // Everything dealt: the rest of the pack is set down in the middle as
          // the stock, and its top card turns.
          onAllDealt: () => {
            const from = rect('pack') ?? rect(`place-${other(game.firstLeader)}`);
            setPackAt('moving');
            void motion.fly({ card: 'back', pack: 26, from, to: rect('stock'), fromElev: 'flat', toElev: 'flat', kind: 'draw', seed: 99 }).then(() => {
              setPackAt('middle');
              setStockTurn('turning');
              window.setTimeout(() => setStockTurn('up'), 600);
            });
          },
        });
        break;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.seq]);

  /**
   * The turn: once you turn the build tricks over, they flip where they lie,
   * then every card is swept into one untidy heap where the stock was.
   */
  const wasHeld = useRef(holdPile);
  useLayoutEffect(() => {
    const held = wasHeld.current;
    wasHeld.current = holdPile;
    if (!held || holdPile || game.phase === 'build') return;
    setSweep('flipping');
    const flip = window.setTimeout(() => {
      const cards = buildCards(game);
      const land = landing();
      const from = cards.map((c) => lieIn(c, `place-${winnerOf(game, c)}`));
      const to = cards.map((c) => lieIn(c, 'stock'));
      hide(cards);
      setSweep('flying');
      cards.forEach((c, i) => {
        void motion
          .fly({ card: 'back', from: from[i]?.rect ?? rect('stock'), fromAngle: from[i]?.angle, to: to[i]?.rect ?? rect('stock'), toAngle: to[i]?.angle, kind: 'gather', delay: i * 18, hold: true, seed: i })
          .then(() => land([c]));
      });
      window.setTimeout(() => setSweep(null), turnSweepMs(timing, cards.length));
    }, turnFlipMs(timing));
    return () => window.clearTimeout(flip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdPile, game.phase]);

  const oppHand = displaySorted(game.hands[AI], game.trump, trumpFirst);
  const pendingDraw = shownTrick?.faceUp !== undefined ? shownTrick : heldDraw;
  const faceUp = pendingDraw?.faceUp !== undefined ? pendingDraw.faceUp : faceUpCard(game);
  const stockCount = pendingDraw?.faceUp !== undefined ? game.stock.length + 2 : game.stock.length;
  /**
   * The card you drew from the pending trick. The engine has already put it in
   * your hand, but the table keeps it out of the fan until the draw flies, so
   * the gap opens as the card arrives rather than the moment you played.
   */
  const pendingMine = pendingDraw ? (pendingDraw.winner === HUMAN ? pendingDraw.faceUp : pendingDraw.faceDown) : undefined;
  // Before the Dealer deals, nothing dealt is on the table.
  const hand = displaySorted(undealt ? [] : game.hands[HUMAN], game.trump, trumpFirst).filter((c) => reviewing || c !== pendingMine);
  const oppBacks = deal.visibleBacks(AI, game.hands[AI].length);

  // Off your turn, the same taps queue a premove instead.
  const premovable = !reviewing && !canPlay && !dealing && game.phase !== 'over';
  // Two-tap play: first tap lifts a card, second tap (or the Play button) plays it. A review drops the lifted card.
  const intent = useHandIntent({
    hand,
    legal,
    hidden,
    playing: canPlay && !reviewing,
    confirm,
    resetKey: `${game.seed}:${game.firstLeader}:${reviewing ? 'review' : 'play'}`,
    delay: timing.play + timing.settle,
    remember,
    elementFor,
    play: onPlay,
  });
  const { selected, premove, tap, commit } = intent;


  // Along a hypothetical line the cards carry no grading; only the decision point does.
  const annotation = review?.line ? null : (review?.annotation ?? null);
  const mover: PlayerId | null = reviewing ? game.turn : null;

  // Only a short cue lives on the table; sentences go to the status bar below it.
  const status = (() => {
    if (reviewing || game.phase === 'over' || dealing) return '';
    // The finished hand gathers into the pack first; only then is the deal offered.
    if (toDeal !== null) return busy ? '' : toDeal === HUMAN ? null : '';
    if (selected !== null) return null; // replaced by the Play / Premove button
    if (premove !== null && !canPlay) return `Premove ${cardName(premove)} · tap it to cancel`;
    if (!canPlay || thinking) return '';
    return game.trick.length === 0 ? 'Your lead' : 'Your play';
  })();

  // What each place holds. A trick still lingering in the middle, or in the
  // air, is not in its winner's place yet.
  const inMiddle = new Set<Card>(shownTrick ? shownTrick.cards : []);
  const builds = game.tricks.filter((t) => t.faceUp !== undefined && !t.cards.some((c) => inMiddle.has(c)));
  const scoring = game.tricks.filter((t) => t.faceUp === undefined && !t.cards.some((c) => inMiddle.has(c)));
  const groupsOf = (p: PlayerId) => builds.filter((t) => t.winner === p).map((t) => [...t.cards]);
  const pileOf = (p: PlayerId) => scoring.filter((t) => t.winner === p).map((t) => [...t.cards]);
  const turned = game.phase !== 'build' && !holdPile;
  const showGroups = !turned || sweep !== null;
  const allBuild = buildCards(game);
  const groupHidden: ReadonlySet<Card> = sweep === 'flying' ? new Set(allBuild) : hidden;
  const heapHidden: ReadonlySet<Card> = sweep === 'flipping' ? new Set(allBuild) : hidden;
  const dealerSeat: PlayerId = toDeal ?? other(game.firstLeader);
  const packHere = (p: PlayerId) => !reviewing && dealerSeat === p && (undealt || packAt === 'dealer' || toDeal !== null);
  const stockShown = !undealt && packAt === 'middle';
  const playing = game.phase !== 'over' && !dealing && !undealt && !shownTrick;
  const waitingOn = (p: PlayerId) => (toDeal === p && !busy) || (toDeal === null && playing && game.turn === p && !(holdPile && onTurnPile));

  const place = (p: PlayerId) => (
    // Turning them over is the button's alone: both places' tricks turn, so
    // neither place is outlined or tappable for it.
    <div className={`kit__place kit__place--${p === HUMAN ? 'you' : 'across'}`} data-anchor={`place-${p}`} aria-label={p === HUMAN ? 'Your tricks' : `${aiLabel}’s tricks`}>
      {!gathered && showGroups && <PinnedGroups groups={groupsOf(p)} faceDown={turned} hidden={groupHidden} seed={p * 13} fromCentre />}
      {!gathered && turned && <TrickPile tricks={pileOf(p)} hidden={hidden} />}
      {packHere(p) && <Pack count={toDeal !== null || undealt ? 52 : 52 - (deal.thrown ?? 0)} anchor="pack" fill={handover.packFill} />}
    </div>
  );

  return (
    <TwoSeatTable
      root={root}
      className={`gwtable ${reviewing ? 'table--review' : ''}`}
      label="Card table"
      across={{
        className: 'table__row--opp',
        children: (
          <>
            <SeatName name={aiLabel} seat={AI} dealer={dealerSeat === AI} waiting={waitingOn(AI)} />
            {reviewing ? (
              <div role="group" className="kit-backs hand--opp" data-anchor="seat-1" aria-label="Opponent hand (revealed)">
                {oppHand.map((c) => (
                  <CardView
                    key={c}
                    card={c}
                    size="mini"
                    dimmed={mover === AI && !legal.includes(c)}
                    outline={mover === AI ? outlineFor(c, annotation) : undefined}
                    badge={mover === AI ? badgeFor(c, annotation) : undefined}
                  />
                ))}
              </div>
            ) : (
              <BackFan anchor="seat-1" visible={oppBacks} slots={deal.slots(AI, game.hands[AI].length)} layout="across" spread={3} />
            )}
          </>
        ),
      }}
      acrossPlace={place(AI)}
      middle={{
        className: 'table__middle',
        children: (
          <>
            <div className="kit__stock stock" aria-label="Stock" data-anchor="stock">
              {stockShown && (game.phase === 'build' || pendingDraw?.faceUp !== undefined) && stockCount > 0 && (
                <Pack count={stockCount}>
                  {faceUp && (
                    // The card on offer sits almost centred on the stock, a few degrees off square.
                    <div className="stock__faceup gwstock__offer" title="Winner of this trick takes this card">
                      {stockTurn === 'down' ? <CardBack size="table" /> : <CardView card={faceUp} size="table" arriveDelay={stockTurn === 'turning' ? 0 : undefined} />}
                    </div>
                  )}
                  {/* How many are left to draw, on the stock itself (the owner, 2026-10-04). */}
                  <span className="gwstock__count" aria-label={`${stockCount} cards in the stock`}>
                    {stockCount}
                  </span>
                </Pack>
              )}
              {!gathered && turned && pendingDraw?.faceUp === undefined && <Heap cards={allBuild} hidden={heapHidden} />}
              {/* Trump, under the stock, in a spot held for it: the card that set it is soon drawn.
                  Never before that card has turned face up (the owner, 2026-10-04): the chip only repeats what the table shows. */}
              <div className="kit-trumpspot" data-anchor="trump">
                {stockShown && stockTurn !== 'down' && !reviewing && <TrumpChip suit={game.trump} word="Trump" />}
              </div>
            </div>
            {/* The follower's card lies on the leader's: the plays' order. */}
            <TrickSlots
              view={trick}
              hidden={hidden}
              order={[AI, HUMAN]}
              className={`kit-trick trick ${trick.winner !== null ? `trick--won-${trick.winner}` : ''}`}
              slotClass={(seat) => `kit-trick__slot kit-trick__slot--${seat === HUMAN ? 'you' : 'across'} trick__slot`}
            />
          </>
        ),
      }}
      yourPlace={place(HUMAN)}
      actions={{
        className: 'status',
        children: (
          <>
            {!reviewing && holdPile && onTurnPile ? (
              <button type="button" className="btn btn--primary btn--play" onClick={onTurnPile}>
                Turn them over
              </button>
            ) : !reviewing && toDeal === HUMAN && !busy ? (
              // The Dealer deals: Deal on their screen, who deals on everyone else's.
              <button type="button" className="btn btn--primary btn--play" onClick={onDeal}>
                Deal
              </button>
            ) : status !== null ? (
              <span className={`status__text ${game.turn === HUMAN && canPlay ? 'status__text--you' : ''}`}>{status}</span>
            ) : (
              <button
                type="button"
                className="btn btn--primary btn--play"
                onClick={() => selected !== null && commit(selected, elementFor(selected))}
              >
                {canPlay ? 'Play' : 'Premove'} {cardName(selected!)}
              </button>
            )}
          </>
        ),
      }}
      you={{
        className: 'table__row--me',
        children: (
          <>
            <SeatName name={youLabel} seat={HUMAN} dealer={dealerSeat === HUMAN} waiting={waitingOn(HUMAN) || !!(holdPile && onTurnPile)} />
            <HandFan
              handRef={handRef}
              className="hand"
              cards={hand}
              hidden={hidden}
              dealtBacks={dealtBacks}
              arriving={arriving}
              showHidden={reviewing}
              draw={(c) => {
                const isLegal = legal.includes(c);
                if (reviewing)
                  return {
                    dimmed: mover === HUMAN && !isLegal,
                    outline: mover === HUMAN ? outlineFor(c, annotation) : undefined,
                    badge: mover === HUMAN ? badgeFor(c, annotation) : undefined,
                  };
                const tappable = (canPlay && isLegal) || premovable;
                return {
                  playable: tappable,
                  dimmed: canPlay && !isLegal,
                  selected: selected === c,
                  premove: premove === c,
                  onClick: tappable ? (e) => tap(c, e.currentTarget) : undefined,
                };
              }}
            />
          </>
        ),
      }}
    />
  );
}
