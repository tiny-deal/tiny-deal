// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The two table skeletons every trick game sits in (the design review's round 9, step 8): the regions, their order and
 * their kit classes, so a game supplies only what goes in each. The geometry stays in CSS (kit.css): these hold the
 * enclosing markup, never sizes. Ninety-Nine (three seats) and Oh Sh*t (an arc of five) keep their own.
 */
import type { ReactNode, Ref } from 'react';

/** A region: the game's own classes on it, and what it holds. */
export interface Region {
  className?: string;
  children: ReactNode;
}

const cls = (base: string, r: Region) => (r.className ? `${base} ${r.className}` : base);

/** Four seats (Hearts, Euchre): across on top, the sides flanking the middle, the action row, then you. */
export function FourSeatTable({ root, className, label, top, left, middle, right, actions, you }: {
  root: Ref<HTMLElement>;
  className: string;
  label: string;
  top: Region;
  left: Region;
  /** The places, the trick and the game's own pieces between the seats. */
  middle: ReactNode;
  right: Region;
  actions: Region;
  you: Region;
}) {
  return (
    <section ref={root} className={`table kit kit--4 ${className}`} aria-label={label}>
      <div className={cls('kit__seat kit4__top', top)}>{top.children}</div>
      <div className={cls('kit4__left', left)}>{left.children}</div>
      <div className="kit4__middle">{middle}</div>
      <div className={cls('kit4__right', right)}>{right.children}</div>
      <div className={cls('kit__actions', actions)}>{actions.children}</div>
      <div className={cls('kit__seat kit4__you', you)}>{you.children}</div>
    </section>
  );
}

/** Two seats (German Whist, Schnapsen): across, its place, the middle (stock and trick), your place, the action row, you. */
export function TwoSeatTable({ root, className, label, across, acrossPlace, middle, yourPlace, actions, you }: {
  root: Ref<HTMLElement>;
  className: string;
  label: string;
  across: Region;
  acrossPlace: ReactNode;
  middle: Region;
  yourPlace: ReactNode;
  actions: Region;
  you: Region;
}) {
  return (
    <section ref={root} className={`table kit kit--2 ${className}`} aria-label={label}>
      <div className={cls('kit__seat', across)}>{across.children}</div>
      {acrossPlace}
      <div className={cls('kit__middle', middle)}>{middle.children}</div>
      {yourPlace}
      <div className={cls('kit__actions', actions)}>{actions.children}</div>
      <div className={cls('kit__seat', you)}>{you.children}</div>
    </section>
  );
}
