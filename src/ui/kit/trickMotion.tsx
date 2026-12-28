// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The trick's motion, shared by every trick-taking table (the design review's round 6, Astra; carried from Hearts to
 * every game in round 7): a played card comes to rest a degree or two and a pixel or so off square, on a paper inside
 * its slot, and the winner takes the trick away as one packet, turning it face down on the way.
 */
import type { CSSProperties, ReactNode } from 'react';
import type { Elevation, Rect, useMotion } from '../motion/Motion';
import type { Card } from '../../engine/cards';

/** Where a played card comes to rest, relative to its slot. */
export interface RestPose {
  x: number;
  y: number;
  angle: number;
}

/**
 * Hashed from the hand, the trick's lead, the seat and the card, so a later play never moves an earlier one and a
 * re-render never re-rolls it. Small enough that no card's index is ever covered.
 */
export function restPose(hand: number, lead: string, seat: number, card: string): RestPose {
  const key = `${hand}:${lead}:${seat}:${card}`;
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  const sample = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) / 4294967296) * 2 - 1;
  };
  return { x: sample() * 1.5, y: sample() * 1.5, angle: sample() * 1.5 };
}

export const SQUARE: RestPose = { x: 0, y: 0, angle: 0 };

/** A seat's pose in a trick: square while it hasn't played. */
export function poseIn(hand: number, plays: readonly { seat: number; card: string }[], seat: number): RestPose {
  const play = plays.find((p) => p.seat === seat);
  return play ? restPose(hand, plays[0]!.card, seat, play.card) : SQUARE;
}

/** The paper inside a trick slot: the slot holds the place, only the paper has a pose. */
export function TrickPaper({ seat, pose, children }: { seat: number; pose: RestPose; children: ReactNode }) {
  return (
    <div className="htrick__paper" data-anchor={`paper-${seat}`} style={{ '--pose-x': `${pose.x}px`, '--pose-y': `${pose.y}px`, '--pose-r': `${pose.angle}deg` } as CSSProperties}>
      {children}
    </div>
  );
}

/** The angle an anchored element is turned to by its own CSS (a slot's kit.css rotation), in degrees. */
export function angleAt(root: HTMLElement | null, anchor: string): number {
  const el = root?.querySelector(`[data-anchor="${anchor}"]`);
  return el ? parseFloat(getComputedStyle(el).rotate) || 0 : 0;
}

/** A card about to be gathered: where and how it lies. */
export interface Gathered {
  card: Card;
  from: Rect | null;
  angle: number;
  elev?: Elevation;
  look?: string;
  toFace?: 'mini' | 'table';
}

/**
 * Cards on the table become one packet, in every game: they square up over one of their own, at full size and at its
 * angle, turn face down together if they are to lie face down, and travel on as one to where they will lie, each
 * exactly there. The last card given is the packet's top. Resolves when it has landed.
 */
export function gatherPacket({ motion, cards, via, viaAngle, to, turn, top, duration, seq }: {
  motion: ReturnType<typeof useMotion>;
  cards: readonly Gathered[];
  via: Rect | null;
  viaAngle: number;
  to: (i: number) => { rect: Rect | null; angle: number };
  turn: boolean;
  /** How many of the packet's top cards keep a resting card's shadow where it lands; the rest lie flat under them. */
  top: number;
  duration: number;
  seq: number;
}): Promise<unknown> {
  return Promise.all(
    cards.map((c, i) =>
      motion.fly({
        card: c.card,
        from: c.from,
        fromAngle: c.angle,
        fromElev: c.elev,
        look: c.look,
        toFace: c.toFace,
        via,
        viaAngle,
        to: to(i).rect,
        toAngle: to(i).angle,
        toElev: i < cards.length - top ? 'flat' : 'rest',
        kind: 'gather',
        turn: turn ? 'down' : undefined,
        duration,
        seed: seq + i,
      }),
    ),
  );
}

/**
 * The winner pulls the trick together over their own card, turns it face down and takes it to their pile as one
 * packet. Every source is measured before anything is hidden. Resolves when the packet has landed.
 */
export function sweepPacket({
  motion,
  root,
  rect,
  plays,
  winner,
  to,
  hand,
  duration,
  seq,
  posed = true,
}: {
  motion: ReturnType<typeof useMotion>;
  root: HTMLElement | null;
  rect: (anchor: string) => Rect | null;
  plays: readonly { seat: number; card: Card }[];
  winner: number;
  to: (card: Card) => { rect: Rect | null; angle: number };
  hand: number;
  duration: number;
  seq: number;
  /** false where the slot itself already lies off square (Oh Sh*t's pile) and there is no paper pose to add. */
  posed?: boolean;
}): { cards: Card[]; landed: Promise<unknown> } {
  const cards = plays.map((p) => p.card);
  const sources = plays.map((p) => ({ from: rect(`paper-${p.seat}`) ?? rect(`slot-${p.seat}`), angle: angleAt(root, `slot-${p.seat}`) + (posed ? poseIn(hand, plays, p.seat).angle : 0) }));
  const targets = cards.map(to);
  // The packet squares up over the winner's card, as it lies.
  const over = sources[plays.findIndex((p) => p.seat === winner)]?.angle ?? 0;
  const via = rect(`paper-${winner}`) ?? rect(`slot-${winner}`);
  const landed = gatherPacket({
    motion,
    // The winner's card lay raised (TrickCross).
    cards: plays.map((p, i) => ({ card: p.card, from: sources[i]!.from, angle: sources[i]!.angle, elev: p.seat === winner ? 'raised' : 'rest' })),
    via,
    viaAngle: over,
    to: (i) => targets[i]!,
    turn: true,
    // The pile's top two keep their shadow (Kit's TrickPile).
    top: 2,
    duration,
    seq,
  });
  return { cards, landed };
}

/** A two-handed trick (German Whist, Schnapsen) as plays: the leader's card first. */
export function leadPlays<C extends string>(leader: number, cards: readonly C[]): { seat: number; card: C }[] {
  return cards.map((card, i) => ({ seat: i === 0 ? leader : 1 - leader, card }));
}
