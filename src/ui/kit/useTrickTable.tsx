// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What every trick table does the same way, once. A table is its layout plus what is its own; this is the rest:
 *
 * - `useTrickTable`: the motion, the deal's landed backs, the hand's end, the reset a new hand needs, your intent
 *   (lift, confirm, premove), and the ready pieces drawn from them: whose turn it is, a seat's name, another seat's
 *   backs, your fan, the action slot.
 * - `useDealerPack`: the pack that waits at the Dealer's place until it is dealt.
 * - `useTrickEvents`: the table's events turned into flights: a play, a sweep and a deal, the game's own beside them.
 *
 * **Call them in that order**, `useTrickTable` first: a new hand's reset must be declared before the effect that hides
 * the cards its deal will carry (CLAUDE.md rule 2), and that order is these three calls' order.
 *
 * It holds no layout and learns no game: anything only one game does (Hearts' pass, Euchre's kitty) stays in that
 * game's table, built on `table`, `intent` and `motion` here. German Whist, dealt once, with a review and two kinds of
 * sweep, and Ocean's Eleven, not a trick game, use the pieces underneath directly.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { cardName, type Card } from '../../engine/cards';
import { backAngle, lieOf, type Lie } from '../motion/Motion';
import { useTableMotion, type DealRound } from '../motion/useTableMotion';
import { useHandIntent } from '../useHandIntent';
import { BackFan } from './BackFan';
import { HandFan, type HandCard } from './HandFan';
import { Pack, SeatName } from './Kit';
import { trickFlights } from './trickFlights';
import type { CompletedTrick, TrickView } from './trickView';
import { useDealDisplay } from './useDealDisplay';
import { useHandover } from './useHandEnd';

/** Your seat, after a room's rotation (rotatedSpec): always the one at the bottom. */
const YOU = 0;

/** What a table reads of any trick game's controller. */
interface TrickTableController<Ev> {
  game: { seed: number; handIndex: number; phase: string; turn: number; dealer: number; hands: readonly (readonly Card[])[]; trick: { readonly length: number } };
  /** The finished trick, while it is still shown. */
  shownTrick: unknown;
  legal: readonly Card[];
  yourTurn: boolean;
  event: { seq: number; event: Ev } | null;
  dealing: boolean;
  toDeal: number | null;
  undealt: boolean;
  play(card: Card): void;
  deal(): void;
}

/** Your lifted card's button: with confirm on, the only thing that commits it. */
export function CommitButton({ word, card, onCommit }: { word: string; card: Card; onCommit(card: Card, button: HTMLElement): void }) {
  return (
    <button type="button" className="btn btn--primary btn--play" onClick={(e) => onCommit(card, e.currentTarget)}>
      {word} {cardName(card)}
    </button>
  );
}

/**
 * Whether the bids on the table are counts yet (bidChip.ts): from the start of play, for every seat at once. The last bid
 * is said for a beat first, unless a card is already down; a table opened in the middle of play has nothing to wait for.
 */
function useCounting(phase: string, led: boolean, beat: number): boolean {
  const played = phase === 'handOver' || phase === 'over';
  const inPlay = phase === 'play' || played;
  const [heard, setHeard] = useState(inPlay);
  useEffect(() => {
    if (!inPlay) return setHeard(false);
    const id = window.setTimeout(() => setHeard(true), beat);
    return () => window.clearTimeout(id);
  }, [inPlay, beat]);
  return inPlay && (heard || led || played);
}

export function useTrickTable<Ev extends { kind: string }>({ c, confirm, names, hand, mayPremove = true, choosing = false, owing = null, decided = false, onNewHand }: {
  c: TrickTableController<Ev>;
  confirm: boolean;
  /** What each seat is called; a room writes its players' names in. */
  names: Readonly<Record<number, string>>;
  /** Your cards in the order they lie, none before the deal: the game sorts them. */
  hand: readonly Card[];
  /** Whether a tap off your turn may queue a premove, beyond play being under way. */
  mayPremove?: boolean;
  /** The hand is over before its cards are (the daily moonshot): a lifted card or a waiting premove drops. */
  decided?: boolean;
  /** In a round everyone answers at once (Hearts' pass, Ninety-Nine's bids): you may answer now, whoever the engine is at. */
  choosing?: boolean;
  /** In such a round, whether each seat has yet to answer (round.ts). Null in every other, where the table waits on the seat to move. */
  owing?: readonly boolean[] | null;
  /** The game's own part of a new hand's reset (rule 2), run with it. */
  onNewHand?(): void;
}) {
  const { game, shownTrick, legal, yourTurn, event, dealing, toDeal, undealt } = c;
  const root = useRef<HTMLElement>(null);
  const handRef = useRef<HTMLDivElement>(null);
  const table = useTableMotion(root, handRef);
  const { motion, timing, hidden, arriving, clearHidden, rect, elementFor, remember, forgetTaps } = table;
  const deal = useDealDisplay(undealt, dealing);
  const resetDeal = deal.reset;
  // The hand's end: the last packet settles, the piles gather into the next Dealer's pack, and the button follows.
  const handover = useHandover(root, toDeal, YOU, event?.event.kind === 'sweep' ? event.seq : null, motion, rect);
  const { busy } = handover;

  /**
   * How many of a seat's backs are in the air: they have left its hand, or are not in it yet. Always the fan's last,
   * which lie on top of it, so a back leaves and lands with nothing over it and the rest hold still (rule 1).
   */
  const [away, setAway] = useState<Readonly<Record<number, number>>>({});
  const backsAway = (seat: number, n: number) => setAway((a) => ({ ...a, [seat]: Math.max(0, (a[seat] ?? 0) + n) }));

  // Layout effect, declared before the event handler (useTrickEvents): a new hand resets the table first, then the
  // deal event hides the cards its flights carry (rule 2).
  useLayoutEffect(() => {
    clearHidden();
    forgetTaps();
    resetDeal();
    setAway({});
    onNewHand?.();
    // Only a new hand resets; `onNewHand` is a new function every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game.handIndex, game.seed, clearHidden, forgetTaps, resetDeal]);

  const counting = useCounting(game.phase, game.trick.length > 0, timing.aiPlay);

  const playing = yourTurn && game.phase === 'play';
  // Off your turn during play, a tap queues a premove.
  const premovable = game.phase === 'play' && !playing && !dealing && mayPremove;
  const intent = useHandIntent({
    hand,
    legal,
    hidden,
    playing,
    confirm,
    resetKey: `${game.seed}:${game.handIndex}${decided ? ':decided' : ''}`,
    delay: timing.play + timing.settle,
    remember,
    elementFor,
    play: (card) => c.play(card),
  });
  const { selected, premove } = intent;

  /** The dealer's button passes to whoever the table is waiting on to deal. */
  const dealer = toDeal ?? game.dealer;
  /** The table owes nobody a deal and shows a trick being made, so whoever is to move is waited on. */
  const live = toDeal === null && !shownTrick && !dealing && !undealt && game.phase !== 'handOver' && game.phase !== 'over';
  const waitingOn = (seat: number) => (toDeal === seat && !busy) || (live && (owing ? !!owing[seat] : game.turn === seat));

  /** A seat's name, its puck if it deals, and the ring while the table waits on it. */
  const seatName = (seat: number, own: { name?: string; chips?: ReactNode; textClass?: string; children?: ReactNode } = {}) => (
    <SeatName name={names[seat]!} seat={seat} dealer={dealer === seat} waiting={waitingOn(seat)} {...own} />
  );

  /** A seat's hand from its middle: yours, or its backs. */
  const seatRect = (seat: number) => rect(seat === YOU ? 'hand' : `seat-${seat}`);
  /** Another seat's backs on show, and its fan: every place laid out while it is dealt, so it never re-spaces (rule 1). */
  const backs = (seat: number) => deal.visibleBacks(seat, game.hands[seat]!.length);
  /** How another seat's top `n` backs lie, bottom first: where cards it gives leave from, and cards it is given land. */
  const topBacks = (seat: number, n: number): Lie[] =>
    [...(root.current?.querySelectorAll<HTMLElement>(`[data-anchor="seat-${seat}"] [data-deal-slot]`) ?? [])].slice(-n).map((el) => {
      const lie = lieOf(el)!;
      return { ...lie, angle: backAngle(lie.angle) };
    });
  const backFan = (seat: number, layout: Parameters<typeof BackFan>[0]['layout'], spread: number) => (
    <BackFan anchor={`seat-${seat}`} visible={Math.max(0, backs(seat) - (away[seat] ?? 0))} slots={deal.slots(seat, game.hands[seat]!.length)} layout={layout} spread={spread} />
  );

  /**
   * Your fan. `choose` is set while you are choosing cards for something other than a play (a pass, a bid, a discard):
   * every card is yours to tap, and the tap is the game's. `also` is what the game adds to a card as drawn.
   */
  const yourHand = ({ className, style, spread, cards = hand, choose, also }: {
    className: string;
    style?: CSSProperties;
    spread?: number;
    cards?: readonly Card[];
    choose?: ((card: Card, el: HTMLElement) => void) | null;
    also?: (card: Card) => Partial<HandCard>;
  }) => (
    <HandFan
      handRef={handRef}
      className={className}
      style={style}
      cards={cards}
      spread={spread}
      hidden={hidden}
      dealtBacks={deal.dealtBacks}
      arriving={arriving}
      draw={(card) => {
        const can = playing ? legal.includes(card) : !!choose || premovable;
        const tap = choose ?? intent.tap;
        return {
          playable: can,
          dimmed: playing && !can,
          selected: selected === card,
          premove: premove === card,
          onClick: can ? (e) => tap(card, e.currentTarget) : undefined,
          ...also?.(card),
        };
      }}
    />
  );

  /**
   * The action slot while the table is between hands, or undefined when it is not and the slot is the game's. Every
   * deal waits on the Dealer: Deal on their screen, nothing on everyone else's.
   */
  const dealAction = (): ReactNode | undefined => {
    // A finished game leaves the slot empty: what comes next is not this table's to offer.
    if (game.phase === 'over') return null;
    if (toDeal === null) return undefined;
    // The finished hand gathers into the pack first; only then is the deal offered.
    if (busy) return null;
    if (toDeal === YOU) {
      return (
        <button type="button" className="btn btn--primary btn--play" onClick={c.deal}>
          Deal
        </button>
      );
    }
    // Nothing for you to do, so nothing said: the ring on their name says whose deal it is (ADR 0012).
    return <span data-waits-on={names[toDeal]} />;
  };

  /** Your lifted card's Play (or Premove) button; null while none is lifted. */
  const commitAction = () =>
    selected === null ? null : <CommitButton word={playing ? 'Play' : 'Premove'} card={selected} onCommit={(card, button) => intent.commit(card, elementFor(card) ?? button)} />;
  /** How a waiting premove is said. */
  const premoveCue = premove !== null && !playing ? `Premove ${cardName(premove)} · tap it to cancel` : null;
  const playCue = game.trick.length === 0 ? 'Your lead' : 'Your play';

  /**
   * The whole slot: the deal, else what the game asks of you (`own`, null when it asks nothing), else your lifted card,
   * a waiting premove, or your turn to play, with what the game adds to that (`note`: tricks still needed).
   */
  const action = (own: ReactNode = null, note?: () => ReactNode): ReactNode => {
    if (dealing) return null;
    const between = dealAction();
    if (between !== undefined) return between;
    if (own !== null) return own;
    if (selected !== null) return commitAction();
    if (premoveCue !== null) return <span className="status__text">{premoveCue}</span>;
    if (playing)
      return (
        <span className="status__text status__text--you">
          {playCue}
          {note && <> · {note()}</>}
        </span>
      );
    return null;
  };

  return {
    seats: game.hands.length,
    root,
    table,
    motion,
    timing,
    hidden,
    deal,
    handover,
    gathered: handover.gathered,
    busy,
    playing,
    counting,
    intent,
    dealer,
    waitingOn,
    /** The table waits on you: your turn, or your deal once it may be offered. */
    waitingOnYou: (owing ? choosing : yourTurn) || (toDeal === YOU && !busy),
    seatRect,
    backs,
    topBacks,
    backsAway,
    seatName,
    backFan,
    yourHand,
    dealAction,
    commitAction,
    premoveCue,
    playCue,
    action,
  };
}

export type TrickTable = ReturnType<typeof useTrickTable>;

/** What a game says about its own deal; the seats, the landings and the order are every deal's. */
export type DealPlan = Pick<DealRound, 'perSeat' | 'sizes' | 'mine' | 'from' | 'onAllDealt' | 'onThrown'>;

/**
 * Where the pack is: at the Dealer's place until everything is dealt, then `after`: gone, or wherever the game sets
 * the rest of it down.
 */
export function useDealerPack<At extends string>(undealt: boolean, after: At) {
  const [packAt, setPackAt] = useState<'dealer' | At>(after);
  // While the table waits on the Dealer the pack is at their place, and it must still be there on the frame the deal
  // starts: the deal leaves from it.
  useLayoutEffect(() => {
    if (undealt) setPackAt('dealer');
  }, [undealt]);
  return [packAt, setPackAt] as const;
}

/**
 * A pack every card of which is dealt (Hearts, Ninety-Nine): it thins as the cards leave and is gone with the last
 * one, not when that lands. `plan` is that part of the game's deal; call it as the deal starts.
 */
export function useWholePack(t: TrickTable, { undealt, toDeal }: { undealt: boolean; toDeal: number | null }, total: number) {
  const [packAt, setPackAt] = useDealerPack(undealt, 'gone');
  const { thrown, setThrown } = t.deal;
  return {
    /** The pack, at the Dealer's place and nowhere else. */
    at: (seat: number) =>
      t.dealer === seat && (undealt || packAt === 'dealer' || toDeal !== null) ? (
        <Pack count={toDeal !== null || thrown === null ? total : total - thrown} anchor="pack" fill={t.handover.packFill} />
      ) : null,
    plan: (): Pick<DealPlan, 'onAllDealt' | 'onThrown'> => {
      setPackAt('dealer');
      setThrown(0);
      return {
        onAllDealt: () => setPackAt('gone'),
        onThrown: (n) => {
          setThrown(n);
          if (n === total) setPackAt('gone');
        },
      };
    },
  };
}

type Own<Ev> = Exclude<Ev, { kind: 'play' | 'sweep' | 'deal' }>;

/**
 * The stamped event's flights. A layout effect: a card a flight will carry must be hidden before the frame that first
 * contains it is painted, or it flashes in place (rule 2).
 */
export function useTrickEvents<Ev extends { kind: string }>(t: TrickTable, { event, view, swept, pile, posed, deal, own }: {
  event: { seq: number; event: Ev } | null;
  /** The trick on show this render (trickView). */
  view: TrickView;
  /** The trick being swept, when the event is a sweep. */
  swept: CompletedTrick | null;
  /** The anchor of the pile a won trick goes to. */
  pile(winner: number): string;
  /** false where the slot carries the whole pose (trickFlights). */
  posed?: boolean;
  /** The deal has started: set the game's own pieces for it, and say how it goes. */
  deal(e: Extract<Ev, { kind: 'deal' }>, seq: number): DealPlan;
  /**
   * Every event that is not a play, a sweep or a deal. A property, not a method, so the compiler refuses a handler that
   * takes only some of them: written as a method, one for bids alone was let through and threw a bid for every pass too.
   */
  own?: (e: Own<Ev>, seq: number) => void;
}) {
  useLayoutEffect(() => {
    if (!event) return;
    const { event: e, seq } = event;
    const flights = trickFlights({ table: t.table, root: t.root.current, view, seq, you: YOU, posed });
    switch (e.kind) {
      case 'play':
        flights.play(e as unknown as { seat: number; card: Card });
        break;
      case 'sweep':
        // The winner pulls the trick together, turns it face down and takes it to their pile as one packet.
        if (swept) t.handover.track(seq, flights.sweep(swept, pile(swept.winner)), t.table.currentHand());
        break;
      case 'deal': {
        const { dealer } = e as unknown as { dealer: number };
        t.table.dealRound({ seats: t.seats, dealer, you: YOU, ...t.deal.report, onPickedUp: () => {}, ...deal(e as Extract<Ev, { kind: 'deal' }>, seq) });
        break;
      }
      default:
        own?.(e as Own<Ev>, seq);
    }
    // Once per event, whatever else has changed since.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event?.seq]);
}
