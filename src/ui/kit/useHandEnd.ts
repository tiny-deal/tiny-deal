// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The hand's end (docs/design.md → The table and motion, conservation of
 * cards): once the table is waiting on the next Dealer, the finished hand
 * gathers, pile by pile, each pile one packet, into one pack at that Dealer's
 * place, where the next deal comes from. Nothing vanishes.
 *
 * It works from where the cards were last drawn, measured on every render,
 * because the controllers differ in what `game` holds by then: Hearts and
 * Ninety-Nine still hold the finished hand, Euchre already holds the next
 * one, not yet dealt, and its piles are gone from the state.
 *
 * A table draws its piles only while `gathered` is false, and the pack at
 * the Dealer's place (`data-anchor="pack"`) whenever it is waiting on one, as
 * full as `fill` says: it shows with the first packet down and grows an edge at
 * a time as the rest land on it, never all at once (the owner, 2026-12-22). The
 * puck, when the Dealer changes, slides after the cards from the old Dealer's
 * name to the new one's.
 */
import { angleAt } from './trickMotion';
import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { Card } from '../../engine/cards';
import { packBands } from '../motion/packSide';
import { backAngle, lieOf, reducedMotion, viewportVersion, type useMotion, type Rect } from '../motion/Motion';

/**
 * Every face-down or face-up card lying in a place: piles, pinned groups, a heap, hands laid down, and anything else
 * a table marks as lying there (`kit-lying`: the trump turned on Oh Sh*t's pack). What is left of the last deal's pack
 * lies there too, and goes as thick as it is.
 */
const LYING = '.kit-pile__card, .kit-pins__card, .kit-heap__card, .kit-laid .card, .kit-pack__card, .kit-lying';

/** A full pack's edges, at most (Kit.tsx's Pack): it is redrawn once for each as it grows. */
const STEPS = 12;

/** How many cards are in the pack a group lies on, when it is one. */
const packCount = (group: readonly HTMLElement[]): number | undefined => {
  const pack = group[0]?.closest<HTMLElement>('.kit-pack');
  return pack ? Number(pack.dataset.count) : undefined;
};

export function useHandEnd(
  root: RefObject<HTMLElement | null>,
  waiting: boolean,
  motion: ReturnType<typeof useMotion>,
  rect: (anchor: string) => Rect | null,
): { gathered: boolean; gathering: boolean; handingOver: boolean; fill: number } {
  /** A pile as it lies: where its top card is, and whose place it is in. */
  interface Packet {
    r: Rect;
    owner: string;
    /** How it is turned: every other trick lies across. */
    angle: number;
    /** How many cards or tricks lie in it: its part of the pack. */
    size: number;
    /** The pack's own cards, when it is one: what is left of the last deal. */
    pack?: number;
    /**
     * The card lying on that pack, or `under` it (Schnapsen's trump): it goes with it, turning face down on the way if
     * it is up.
     */
    turned?: { card: Card | 'back'; under: boolean; r: Rect; angle: number };
  }
  const last = useRef<Packet[]>([]);
  const lying = useRef('');
  const generation = useRef(0);
  const [gathered, setGathered] = useState(false);
  const [gathering, setGathering] = useState(false);
  /** The button is still on its way to the next Dealer: the deal isn't offered yet. */
  const [handingOver, setHandingOver] = useState(false);
  /** How much of the pack is down, 0 to 1. */
  const [fill, setFill] = useState(1);
  const puck = useRef<{ el: Element; x: number; y: number; v: number } | null>(null);
  // One timeline for the packets and the puck, in the player's scaled timing.
  const travel = motion.timing.gather;
  const gap = Math.round(travel * 0.22);
  const puckTravel = Math.round(travel * 0.65);
  const puckDelay = useRef(0);

  // While the hand is on, remember its piles as they lie (packets, not every sheet of paper in them). Declared
  // first, so on the render the table starts waiting this still holds the hand as it was last drawn. Measured only
  // when what lies there, or the window, has changed (viewportVersion, Motion.tsx).
  useLayoutEffect(() => {
    if (waiting) return;
    const el = root.current;
    if (!el) return;
    const cards = [...el.querySelectorAll<HTMLElement>(LYING)].filter((c) => !c.classList.contains('card--ghost'));
    const groups = new Map<Element, HTMLElement[]>();
    for (const card of cards) {
      const owner = card.closest('[data-anchor]') ?? el;
      const group = groups.get(owner);
      if (group) group.push(card);
      else groups.set(owner, [card]);
    }
    const sig = `${viewportVersion()}|${[...groups]
      .map(([owner, group]) => `${owner.getAttribute('data-anchor') ?? ''}:${group.length}:${group[group.length - 1]!.dataset.card ?? ''}`)
      .join('|')}`;
    if (sig === lying.current) {
      // A pack thins where it lies: its count moves on, and nothing needs measuring.
      [...groups.values()].forEach((group, i) => {
        const p = last.current[i];
        if (p?.pack !== undefined) p.pack = packCount(group);
      });
      return;
    }
    lying.current = sig;
    last.current = [...groups].map(([owner, group]) => {
      const top = group[group.length - 1]!;
      const pack = packCount(group);
      // A pack is measured as it lies itself, not as the card turned on it does.
      const lie = lieOf(pack === undefined ? top : group[0])!;
      const on = pack === undefined || group.length < 2 ? null : lieOf(top);
      return { owner: owner.getAttribute('data-anchor') ?? '', r: lie.rect, angle: backAngle(lie.angle), size: group.length, pack, turned: on ? { card: (top.dataset.card as Card | undefined) ?? 'back', under: top.dataset.under !== undefined, r: on.rect, angle: backAngle(on.angle) } : undefined };
    });
  });

  // The table starts waiting on a Dealer (the design review's round 6): the piles slide to their place one after
  // another, the furthest first, as packets; the Dealer's own pile stays put as the base of the pack; then the
  // button follows to the new Dealer, and only once it is there is the deal offered.
  useLayoutEffect(() => {
    const g = ++generation.current;
    if (!waiting) {
      setGathered(false);
      setGathering(false);
      setHandingOver(false);
      puckDelay.current = 0;
      return;
    }
    const packets = last.current;
    if (packets.length === 0) return;
    // The waiting render already holds the pack: measured here, before any pile is hidden.
    const to = rect('pack');
    if (!to || reducedMotion()) {
      last.current = [];
      lying.current = '';
      puckDelay.current = 0;
      setGathered(true);
      setGathering(false);
      setHandingOver(false);
      return;
    }
    const cx = (r: Rect) => r.x + r.width / 2;
    const cy = (r: Rect) => r.y + r.height / 2;
    const ordered = packets
      .map((p) => ({ ...p, distance: Math.hypot(cx(p.r) - cx(to), cy(p.r) - cy(to)) }))
      .sort((a, b) => b.distance - a.distance);
    const moving = ordered.filter((p) => p.distance > to.width * 0.35);
    const staying = ordered.filter((p) => p.distance <= to.width * 0.35);
    const packetEnd = travel + Math.max(0, moving.length - 1) * gap;
    // A side seat's pack lies turned towards its Dealer: the cards square up to it as it lies.
    const packAngle = angleAt(root.current, 'pack');
    // In the stage's own layer, under the chips: a seat's result stays on top while the cards gather past it.
    // Not behind a game's home, whose flights keep to its opening (Motion's aperture).
    const within = root.current?.closest('.splash') ? null : (root.current?.closest('.stage') ?? null);
    // The puck sets off as the last packet is squared; its arrival and the deal's offer coincide.
    puckDelay.current = Math.max(0, packetEnd - Math.round(travel * 0.2));
    const handoverEnd = puckDelay.current + puckTravel;
    setGathered(true);
    setGathering(true);
    setFill(0);
    setHandingOver(true);
    const handover = window.setTimeout(() => {
      if (generation.current === g) setHandingOver(false);
    }, handoverEnd + 80); // A few frames past the puck's own end, so Deal never shows under a puck still settling.
    // Held flights show their old place at once, including the packets that set off later. The Dealer's own pile is the
    // base: it squares up where it lies, with the first of the others.
    const fly = (p: Packet, i: number) => {
      const way = { to, kind: 'gather', seed: i, delay: i * gap, hold: true, duration: travel, toAngle: packAngle, within, tag: 'hand-end' } as const;
      const { turned } = p;
      const turnedGoes = () => turned && void motion.fly({ ...way, card: turned.card, turn: turned.card === 'back' ? undefined : 'down', from: turned.r, fromAngle: turned.angle });
      if (turned?.under) turnedGoes();
      const landing = motion.fly({ ...way, card: 'back', pack: p.pack, from: p.r, fromAngle: p.angle, fromElev: p.pack ? 'flat' : undefined });
      if (!turned?.under) turnedGoes();
      return landing;
    };
    /** How much of the whole pack's thickness a packet has by itself. */
    const full = packBands(Number(root.current?.querySelector<HTMLElement>('[data-anchor="pack"]')?.dataset.count ?? 0));
    const thick = (p: Packet) => (p.pack && full ? Math.min(1, packBands(p.pack) / full) : 0);
    const whole = packets.reduce((n, p) => n + p.size, 0);
    let down = 0;
    let shown = 0;
    let frame = 0;
    // The pack grows at one even pace towards what has landed, from the first packet down to a gap past the last.
    const growth = gap * Math.max(1, moving.length);
    let at = 0;
    const grow = (now: number) => {
      if (generation.current !== g) return;
      shown = Math.max(shown, Math.min(down / whole, shown + (now - at) / growth));
      at = now;
      setFill(Math.ceil(shown * STEPS) / STEPS);
      if (shown < 1) frame = window.requestAnimationFrame(grow);
      else {
        last.current = [];
        lying.current = '';
        setGathering(false);
      }
    };
    const landed = (p: Packet) => {
      if (generation.current !== g) return;
      if (down === 0) {
        // The first is a pack's top card at once, so no frame is without it.
        setFill(Math.max(1 / STEPS, thick(p)));
        at = performance.now();
        frame = window.requestAnimationFrame(grow);
      }
      // What is left of the last pack lands as thick as it flew, never thinner for a moment.
      if (thick(p) > shown) {
        shown = thick(p);
        setFill(shown);
      }
      down += p.size;
    };
    staying.forEach((p) => void fly(p, 0).then(() => landed(p)));
    moving.forEach((p, i) => void fly(p, i).then(() => landed(p)));
    return () => {
      window.clearTimeout(handover);
      window.cancelAnimationFrame(frame);
      // This gather's generation, not a DOM node: a later gather has already bumped it if it differs.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      if (generation.current === g) generation.current++;
    };
    // Only the change of `waiting` starts a gather; the measure above keeps `last` current.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting]);

  // The puck: wherever it is drawn now, if it was last drawn somewhere else, it slides there from where it was, on
  // the gather's timeline. Moving it never moves a seat, a name or any reserved region.
  useLayoutEffect(() => {
    const el = root.current?.querySelector('.kit-puck') ?? null;
    if (!el) return;
    const was = puck.current;
    const v = viewportVersion();
    // The same puck, where it was: nothing to measure (viewportVersion, Motion.tsx).
    if (was && was.el === el && was.v === v) return;
    // Measured only at rest: a render mid-slide must not start another from there.
    if (el.getAnimations?.().length) return;
    const b = el.getBoundingClientRect();
    puck.current = { el, x: b.left, y: b.top, v };
    // A new Dealer's puck is a new element, drawn beside their name.
    if (!was || was.el === el || reducedMotion() || !el.animate) return;
    el.animate([{ transform: `translate(${was.x - b.left}px, ${was.y - b.top}px)` }, { transform: 'translate(0, 0)' }], {
      duration: puckTravel,
      delay: waiting ? puckDelay.current : 0,
      easing: 'cubic-bezier(0.3, 0.8, 0.3, 1)',
      fill: 'backwards',
    });
  });

  return { gathered, gathering, handingOver, fill };
}

/**
 * The visible handover at a hand's end, one policy for every table (the design review's round 9, step 4; Hearts had
 * it alone): the final trick's packet settles, then the hand gathers into the next Dealer's pack, then the puck
 * slides, and only then is the deal offered. `toDeal` is the controller's answer to who owes a deal; `busy` is the
 * table's answer to whether it may show it yet.
 *
 * A table reports each sweep with `track`, so the gather never measures the piles while the last packet is still in
 * the air (it would leave that trick behind), and draws the next Dealer's pack as full as `packFill`.
 */
export function useHandover(
  root: RefObject<HTMLElement | null>,
  toDeal: number | null,
  /** Your seat: only your Deal waits for the puck too. */
  you: number,
  sweepSeq: number | null,
  motion: ReturnType<typeof useMotion>,
  rect: (anchor: string) => Rect | null,
) {
  /** The last sweep whose packet has landed and been drawn for a frame. */
  const [settled, setSettled] = useState<number | null>(null);
  /** A tracked packet is still in the air, whatever event has come since. */
  const [inFlight, setInFlight] = useState(false);
  /** The current event is a sweep that hasn't settled (true from its first render, before its effect runs), or one still flies. */
  const finishingSweep = inFlight || (sweepSeq !== null && settled !== sweepSeq);
  const { gathered, gathering, handingOver, fill } = useHandEnd(root, toDeal !== null && !finishingSweep, motion, rect);
  /**
   * A sweep is under way: `landed` resolves when its packet is down. `still` is the table's currentHand() guard, so a
   * packet from a hand that has since been replaced settles nothing.
   */
  // Only the latest tracked sweep may release the gate: an older one landing late (a room's jump replaced its hand,
  // or two overlapped) must not settle a newer one (Astra, round 10).
  const latest = useRef(0);
  /** A sweep that has landed: set with its cards' reveal, so by the time the effect below runs they have been drawn. */
  const [down, setDown] = useState<{ finish(): void } | null>(null);
  useLayoutEffect(() => {
    // One frame of the landed packet before the hand's end takes the piles. A frame alone, counted from the landing, was
    // not enough: on a slow phone it came before the reveal was drawn, and the hand's last trick was left behind.
    if (down) window.requestAnimationFrame(() => down.finish());
  }, [down]);
  const track = (seq: number, landed: Promise<unknown>, still: () => boolean) => {
    const token = ++latest.current;
    setInFlight(true);
    // Settled here means done with, for the gate: landed, or cancelled by a new hand. Revealing is landing()'s.
    const finish = () => {
      if (token !== latest.current) return;
      setSettled(seq);
      setInFlight(false);
    };
    landed.then(
      () => {
        if (!still()) return finish();
        setDown({ finish });
      },
      (error: unknown) => {
        console.error('A sweep failed to land', error);
        finish();
      },
    );
  };
  return {
    gathered,
    gathering,
    /**
     * The next Dealer isn't marked as waiting, nor the deal offered, until the hand has been seen to gather; your Deal
     * button waits for the puck too. An AI's deal isn't held (the controller deals it after its beat), so the table
     * says who deals as soon as the cards are in, rather than hide it until that deal has already gone.
     */
    busy: toDeal !== null && (finishingSweep || gathering || (toDeal === you && handingOver)),
    /** How much of the next Dealer's pack is down (`Pack`'s `fill`): none until the gather's first packet lands. */
    packFill: toDeal !== null && finishingSweep ? 0 : gathering ? fill : 1,
    track,
  };
}
