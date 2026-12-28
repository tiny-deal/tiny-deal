// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Everything a table needs to move cards around, in one hook.
 *
 * Each game's table used to assemble this by hand — the motion context, the
 * hidden-card set, the FLIP on the fan, the map of where a card was tapped
 * from, and the anchor lookups. Four copies meant four chances to get the
 * ordering rules wrong, and they were got wrong more than once.
 */
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Card } from '../../engine/cards';
import { anchor, rectOf, reducedMotion, useFlipChildren, useHiddenCards, useMotion, backAngle, lieOf, type Lie, type Rect } from './Motion';

export interface DealRound {
  /** How many seats are being dealt to, and how many cards each. */
  seats: number;
  perSeat: number;
  /** How many each seat is dealt, where they differ, none more than `perSeat` (Knockout Whist: none to whoever is out, one on a dog's life). */
  sizes?: readonly number[];
  /** Cards go to the dealer's left first. */
  dealer: number;
  you: number;
  /** Your hand in the order it will be laid out, so each card lands on its place. */
  mine: readonly Card[];
  /**
   * Where the cards come from, usually the pack: measured when the deal starts, on the render after the one that asked
   * for it, so a pack the table draws only for the deal is down by then.
   */
  from: Rect | null | (() => Rect | null);
  /** Called with how many of yours have landed, for rendering them as backs. */
  onLanded(n: number): void;
  /** Called once all of yours have landed and the pick-up beat has passed. */
  onPickedUp(): void;
  /**
   * Called with how many cards have landed at each seat, as the deal goes,
   * starting from all zeros; then with null once the last card has landed.
   * A table draws the other seats' backs from this while it is not null, so
   * a back appears where a flight lands rather than before it is thrown.
   */
  onSeatsLanded?(landed: readonly number[] | null): void;
  /**
   * Called once the *last* card of the whole deal has landed and settled,
   * which is not the same beat as your own hand filling up: the dealer may sit
   * after you. Euchre turns its upcard here.
   */
  onAllDealt?(): void;
  /**
   * Called with how many cards have left the pack, as each is thrown: a pack
   * that deals every card (Hearts) thins as it goes and is empty when the
   * last card leaves, not when it lands.
   */
  onThrown?(n: number): void;
}

/** How a card lay where you tapped it, and whether it was up (chosen, or under the pointer). */
export type Tapped = Lie & { raised: boolean };

export function useTableMotion(root: RefObject<HTMLElement | null>, handRef: RefObject<HTMLElement | null>) {
  const motion = useMotion();
  const { hidden, arriving, hide, reveal, show, clear: clearHidden } = useHiddenCards();
  const tappedFrom = useRef<Partial<Record<Card, Tapped>>>({});
  /** Which hand this is: bumped by every table's reset (forgetTaps). */
  const generation = useRef(0);
  useFlipChildren(handRef, motion.timing.settle + 120);

  const rect = (name: string) => rectOf(anchor(name, root.current ?? document));
  /** Where a card sits in the fan, which is where a flight carrying it should land. */
  const slotOf = (card: Card, within = 'hand') =>
    rectOf(root.current?.querySelector(`[data-anchor="${within}"] [data-card="${card}"]`) ?? null);
  /** How a card lies in a place, to fly to or from it exactly (Motion's lieOf). */
  const lieIn = (card: Card, within: string) => lieOf(root.current?.querySelector<HTMLElement>(`[data-anchor="${within}"] [data-card="${card}"]`));
  const elementFor = (card: Card, within = 'hand') =>
    root.current?.querySelector<HTMLElement>(`[data-anchor="${within}"] [data-card="${card}"]`) ?? null;

  /** Remember where a card was tapped, so its flight starts under the finger. */
  const remember = (card: Card, el: HTMLElement) => {
    tappedFrom.current[card] = { ...lieOf(el)!, raised: getComputedStyle(el).transform !== 'none' };
  };
  const takeFrom = (card: Card): Tapped | undefined => {
    const r = tappedFrom.current[card];
    delete tappedFrom.current[card];
    return r;
  };
  /**
   * A remembered tap is only ever yours (`remember` is only ever called from
   * your own tap and premove handlers) and only good for the hand it was
   * tapped in: a card never played (a bid tap, a premove replaced or gone
   * illegal) leaves its rect behind, and a card of the same name can belong
   * to a different seat once the next hand deals. Call this wherever a
   * table already resets on a new hand, or a stale rect can fly a later
   * hand's card in from your own seat instead of the one that played it.
   */
  const forgetTaps = useCallback(() => {
    tappedFrom.current = {};
    generation.current++;
  }, []);
  /**
   * A card's name is not unique across hands: the last trick's gather can land
   * after the next deal has begun and hidden that same card in the new hand.
   * `landing()` captures the hand a flight was thrown in (every table's reset
   * calls `forgetTaps`, which starts a new one) and returns a reveal that does
   * nothing once the hand has changed.
   */
  const landing = () => {
    const g = generation.current;
    return (cards: readonly Card[]) => {
      if (generation.current === g) reveal(cards);
    };
  };
  /**
   * A card taken into your hand (drawn, picked up): one movement into its own place in the fan, at the size and angle it
   * lies there, turning up on the way if it came face down, and there the moment it lands. Hide it first and let the fan
   * open its gap, so the place can be measured.
   */
  const takeIn = (card: Card, opts: { from: Lie | null; kind: 'draw' | 'pickup'; seed: number; delay?: number; turn?: 'up' }) => {
    const still = currentHand();
    const place = lieIn(card, 'hand');
    return motion
      .fly({ card, from: opts.from?.rect ?? null, fromAngle: opts.from?.angle, to: place?.rect ?? rect('hand'), toAngle: place?.angle, kind: opts.kind, turn: opts.turn, delay: opts.delay, seed: opts.seed })
      .then(() => {
        if (still()) show([card]);
      });
  };
  /** How the first element a selector finds on the table lies, or a place's middle when there is none. */
  const lieAt = (selector: string, place: string): Lie | null => {
    const lie = lieOf(root.current?.querySelector<HTMLElement>(selector));
    if (lie) return lie;
    const r = rect(place);
    return r && { rect: r, angle: 0 };
  };
  const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

  /** A guard for this hand: true until the table resets for the next one. */
  const currentHand = () => {
    const g = generation.current;
    return () => generation.current === g;
  };

  /**
   * The deal: a back thrown to each seat in turn, round by round, starting to
   * the dealer's left, at a practiced, even beat (the design review's round 6).
   * Every destination is measured once, before the first throw: yours land on
   * the places they will take in the fan, at the angle they will lie at; a seat
   * that marks its places (`data-deal-slot`) gets each back on its own place,
   * and any other seat at its middle, fading as before. Yours stay backs until
   * the last one lands, then turn up one by one, left to right.
   */
  /**
   * A deal starts on the render after the one that asks for it, still before any paint: a table moves its pack to the
   * Dealer as it asks (Oh Sh*t's pack aside, Ninety-Nine's and Hearts' pack drawn only to deal), and the first throw must
   * leave where the pack is then drawn, at its angle, not where it was (the owner, 2026-12-21).
   */
  const asked = useRef<DealRound | null>(null);
  const [dealAsk, setDealAsk] = useState(0);
  const dealRound = (d: DealRound) => {
    asked.current = d;
    setDealAsk((n) => n + 1);
  };
  useLayoutEffect(() => {
    const d = asked.current;
    asked.current = null;
    if (d) startDeal(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dealAsk]);

  const startDeal = (d: DealRound) => {
    const from = typeof d.from === 'function' ? d.from() : d.from;
    const still = currentHand();
    const t = motion.timing;
    const reduce = reducedMotion();
    type Target = { rect: Rect | null; angle: number; exact: boolean };
    const targetOf = (el: HTMLElement | null): Target => {
      if (!el) return { rect: null, angle: 0, exact: false };
      // The individual `rotate` property is separate from `transform`; read once, while the fan is laid out.
      return { rect: rectOf(el), angle: parseFloat(getComputedStyle(el).rotate) || 0, exact: true };
    };
    const targets: Target[][] = [];
    const sizeOf = (seat: number) => d.sizes?.[seat] ?? d.perSeat;
    /** Round the table from the Dealer's left, past any seat that is dealt nothing. */
    const order = Array.from({ length: d.seats }, (_, k) => (d.dealer + 1 + k) % d.seats).filter((seat) => sizeOf(seat) > 0);
    for (const seat of order) {
      if (seat === d.you) {
        targets[seat] = d.mine.map((card) => {
          const target = targetOf(elementFor(card));
          if (!target.rect) target.rect = rect('hand');
          return target;
        });
        continue;
      }
      const host = anchor(`seat-${seat}`, root.current ?? document);
      const slots = host ? [...host.querySelectorAll<HTMLElement>('[data-deal-slot]')] : [];
      if (slots.length >= sizeOf(seat)) {
        targets[seat] = slots.map((slot) => {
          const target = targetOf(slot);
          // A back is the same either way up: never fly a half turn to match a hand turned to face the middle.
          target.angle = backAngle(target.angle);
          return target;
        });
      } else {
        const centre = rectOf(host) ?? rect('hand');
        targets[seat] = Array.from({ length: sizeOf(seat) }, () => ({ rect: centre, angle: 0, exact: false }));
      }
    }

    hide(d.mine);
    d.onLanded(0);
    const atSeat = Array.from({ length: d.seats }, () => 0);
    d.onSeatsLanded?.([...atSeat]);
    const total = order.reduce((n, seat) => n + sizeOf(seat), 0);
    let completed = 0;
    let mineLanded = 0;

    const pickUp = () => {
      if (!still()) return;
      if (reduce) {
        show(d.mine);
        d.onLanded(0);
        d.onPickedUp();
        return;
      }
      // Each back stays a back until its own turn: a ripple, never a row of edge-on ghosts.
      d.mine.forEach((card, i) => {
        window.setTimeout(() => {
          if (!still()) return;
          reveal([card]);
          if (i === d.mine.length - 1) {
            d.onLanded(0);
            d.onPickedUp();
          }
        }, i * t.revealStep);
      });
    };

    // A side seat's pack lies turned towards its Dealer (the owner, 2026-12-21): each card leaves it as it lay.
    const packAngle = parseFloat(getComputedStyle(anchor('pack', root.current ?? document) ?? document.body).rotate) || 0;
    let i = 0;
    for (let round = 0; round < d.perSeat; round++) {
      for (const seat of order) {
        if (round >= sizeOf(seat)) continue;
        const toYou = seat === d.you;
        const target = targets[seat]![round]!;
        const nth = i++;
        const delay = nth * t.dealStep;
        if (d.onThrown) window.setTimeout(() => still() && d.onThrown!(nth + 1), delay);
        void motion
          .fly({ card: 'back', from, to: target.rect, kind: 'deal', delay, seed: nth, fromAngle: packAngle, toAngle: target.angle, fade: !toYou && !target.exact })
          .then(() => {
            if (!still()) return;
            // Count the landings, not the presumed last timer.
            completed++;
            atSeat[seat]!++;
            d.onSeatsLanded?.(completed === total ? null : [...atSeat]);
            if (toYou) {
              mineLanded++;
              d.onLanded(mineLanded);
              if (mineLanded === sizeOf(d.you)) window.setTimeout(pickUp, t.settle);
            }
            if (completed === total && d.onAllDealt) window.setTimeout(() => still() && d.onAllDealt!(), t.settle);
          });
      }
    }
  };

  return {
    motion,
    timing: motion.timing,
    hidden,
    arriving,
    hide,
    reveal,
    show,
    clearHidden,
    rect,
    slotOf,
    lieIn,
    lieAt,
    takeIn,
    elementFor,
    remember,
    takeFrom,
    forgetTaps,
    landing,
    currentHand,
    wait,
    dealRound,
  };
}
