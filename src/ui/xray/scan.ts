// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What is on the screen this frame, read from the page itself and never from the game, so X-ray shows what the browser
 * draws and no table has to know it is there. Reading places every frame makes the browser lay the page out each time
 * (CLAUDE.md, rule 10): that is the price of looking, paid only while X-ray is on.
 */
import { rankOf, RANK_NAME, SUIT_SYMBOL, suitOf, type Card } from '../../engine/cards';
import { offBetween, PLAIN, saysOff, times, type Linear, type Pose } from './geometry';

export interface Box {
  pose: Pose;
  name: string;
}
export interface Lying extends Box {
  /** The card, or null for a back. */
  card: string | null;
  /** In the page but not seen: a flight is showing it. */
  hidden: boolean;
  /** Sliding or turning where it lies, and named so. */
  moving: boolean;
}
export interface Flying extends Box {
  trail: [number, number][];
}
/** Where a flight and the card it carries met, or did not. */
export interface Seam {
  pose: Pose;
  /** What is off; '' when they met. */
  off: string;
  name: string;
  at: number;
}
export interface Trail {
  points: [number, number][];
  at: number;
}
export interface Frame {
  places: Box[];
  cards: Lying[];
  /** Anything else moving or fading: a sliding card, a chip, a sheet. */
  moving: Box[];
  flights: Flying[];
  boxes: Box[];
}

const cardName = (c: string) => `${RANK_NAME[rankOf(c as Card)]}${SUIT_SYMBOL[suitOf(c as Card)]}`;
const linear = (t: string): Linear => {
  if (!t || t === 'none') return PLAIN;
  const { a, b, c, d } = new DOMMatrixReadOnly(t);
  return { a, b, c, d };
};

/** One frame's reading of the page: every ancestor's turn is worked out once. */
class Reader {
  private seen = new Map<Element, Linear>();
  private turn(el: Element): Linear {
    const known = this.seen.get(el);
    if (known) return known;
    const cs = getComputedStyle(el);
    let own = linear(cs.transform);
    if (cs.scale && cs.scale !== 'none') {
      const [x = 1, y = x] = cs.scale.split(' ').map(Number);
      own = times({ a: x, b: 0, c: 0, d: y }, own);
    }
    if (cs.rotate && cs.rotate !== 'none') {
      const r = ((parseFloat(cs.rotate) || 0) * Math.PI) / 180;
      own = times({ a: Math.cos(r), b: Math.sin(r), c: -Math.sin(r), d: Math.cos(r) }, own);
    }
    const all = el.parentElement ? times(this.turn(el.parentElement), own) : own;
    this.seen.set(el, all);
    return all;
  }
  pose(el: HTMLElement): Pose | null {
    const r = el.getBoundingClientRect();
    if (r.width < 1 && r.height < 1) return null;
    const cs = getComputedStyle(el);
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: parseFloat(cs.width) || el.offsetWidth, h: parseFloat(cs.height) || el.offsetHeight, m: this.turn(el) };
  }
}

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const seen = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
const firstClass = (el: Element) => el.classList[0] ?? el.tagName.toLowerCase();

interface Tracked {
  card: string | null;
  kind: string;
  name: string;
  /** Where it will land, from its own keyframes, so nothing hangs on which frame was seen last. Null: it isn't checked. */
  end: Pose | null;
  start: Pose | null;
  /** The side up as it lands. */
  endsBack: boolean;
  trail: [number, number][];
}

/** Both ends of a flight as its keyframes have them. */
function endsOf(el: HTMLElement): { start: Pose; end: Pose; fades: boolean } | null {
  const effect = el.getAnimations()[0]?.effect;
  const frames = effect instanceof KeyframeEffect ? effect.getKeyframes() : [];
  const layer = el.parentElement?.getBoundingClientRect();
  if (frames.length < 2 || !layer) return null;
  const w = parseFloat(el.style.width);
  const h = parseFloat(el.style.height);
  const at = (k: ComputedKeyframe): Pose => {
    const t = new DOMMatrixReadOnly(String(k.transform));
    return { x: layer.left + t.e + w / 2, y: layer.top + t.f + h / 2, w, h, m: { a: t.a, b: t.b, c: t.c, d: t.d } };
  };
  const last = frames[frames.length - 1]!;
  return { start: at(frames[0]!), end: at(last), fades: Number(last.opacity) === 0 };
}

function endsBack(el: HTMLElement): boolean {
  const over = [...el.querySelectorAll<HTMLElement>(':scope > .flight__over')].filter((o) => {
    const effect = o.getAnimations()[0]?.effect;
    return effect instanceof KeyframeEffect && Number(effect.getKeyframes().at(-1)?.opacity) === 1;
  });
  const top = over[over.length - 1];
  return top ? !!top.querySelector('.card--back') : !!el.querySelector(':scope > .card--back');
}

/** How long a landed flight waits for its card before saying there is none, in frames. */
const PATIENCE = 30;

/** Watches the page frame by frame, and remembers what the last frames held. */
export class Watcher {
  private n = 0;
  private up = new Map<Element, Tracked>();
  private landed: { f: Tracked; end: Pose; frame: number }[] = [];
  /** Where each card was last seen lying: in more than one place, in a game with two decks. */
  private lay = new Map<string, { poses: Pose[]; frame: number }>();
  /** The newest last. */
  seams: Seam[] = [];
  trails: Trail[] = [];
  met = 0;
  missed = 0;

  private note(pose: Pose, name: string, off: string, at: number) {
    if (off) this.missed++;
    else this.met++;
    this.seams.push({ pose, name, off, at });
    // The panel keeps the ones that are off; those that met are only marked for a moment.
    const off20 = this.seams.filter((s) => s.off).slice(-20);
    this.seams = this.seams.filter((s) => (s.off ? off20.includes(s) : at - s.at < 1000));
  }

  look(now: number, wantBoxes: boolean): Frame {
    this.n++;
    const read = new Reader();
    const lying: Lying[] = [];
    const byEl = new Map<Element, Lying>();
    for (const el of all('.stage .card')) {
      if (el.closest('.flights')) continue;
      const pose = read.pose(el);
      if (!pose) continue;
      const card = el.dataset.card ?? null;
      lying.push({ pose, card, name: card ? cardName(card) : '', hidden: !seen(el), moving: false });
      byEl.set(el, lying[lying.length - 1]!);
    }

    const flights: Flying[] = [];
    const flying = new Set<Element>(all('.flight'));
    for (const el of flying as Set<HTMLElement>) {
      let f = this.up.get(el);
      if (!f) {
        f = this.takeOff(el, lying, now);
        this.up.set(el, f);
      }
      const pose = read.pose(el);
      if (!pose) continue;
      const last = f.trail[f.trail.length - 1];
      if (!last || Math.hypot(last[0] - pose.x, last[1] - pose.y) > 0.5) f.trail.push([pose.x, pose.y]);
      const t = el.getAnimations()[0];
      const total = Number(t?.effect?.getTiming().duration ?? 0);
      const gone = Number(t?.currentTime ?? 0) - Number(t?.effect?.getTiming().delay ?? 0);
      flights.push({ pose, trail: f.trail, name: `${f.name} ${gone < 0 ? 'waits' : `${Math.round((100 * Math.min(gone, total)) / (total || 1))}%`} ${Math.round(total)}ms` });
    }
    for (const [el, f] of this.up) {
      if (flying.has(el)) continue;
      this.up.delete(el);
      if (f.trail.length > 1) this.trails.push({ points: f.trail, at: now });
      if (f.end) this.landed.push({ f, end: f.end, frame: this.n });
    }
    this.trails = this.trails.filter((t) => now - t.at < 2500);
    this.land(lying, now);
    for (const c of lying) {
      if (!c.card || c.hidden) continue;
      const lay = this.lay.get(c.card);
      if (lay?.frame === this.n) lay.poses.push(c.pose);
      else this.lay.set(c.card, { poses: [c.pose], frame: this.n });
    }

    const moving: Box[] = [];
    const told = new Set<Element>();
    for (const a of document.getAnimations()) {
      const effect = a.effect;
      const el = effect instanceof KeyframeEffect ? effect.target : null;
      if (a.playState !== 'running' || !(el instanceof HTMLElement) || told.has(el) || el.closest('.flights, .xray') || !seen(el)) continue;
      told.add(el);
      const pose = read.pose(el);
      const how = a instanceof CSSTransition ? a.transitionProperty : a instanceof CSSAnimation ? a.animationName : 'slide';
      const card = byEl.get(el);
      if (card) card.moving = true;
      if (pose) moving.push({ pose, name: `${el.dataset.card ? cardName(el.dataset.card) : firstClass(el)} ${how}` });
    }

    const placeEls = all('[data-anchor]');
    const places = placeEls.flatMap((el) => {
      const pose = byEl.has(el) ? null : read.pose(el);
      return pose ? [{ pose, name: el.dataset.anchor! }] : [];
    });

    const boxes: Box[] = [];
    if (wantBoxes) {
      const skip = new Set<Element>(placeEls);
      for (const el of all('#root *')) {
        // What a card or a flight is made of is not the table's structure.
        if (skip.has(el) || !(el instanceof HTMLElement) || el.closest('.card, .flights, .xray, .preview-tag') || !seen(el)) continue;
        const pose = read.pose(el);
        if (pose && pose.w > 3 && pose.h > 3) boxes.push({ pose, name: firstClass(el) });
      }
    }
    return { places, cards: lying, moving, flights, boxes };
  }

  private takeOff(el: HTMLElement, lying: readonly Lying[], now: number): Tracked {
    const card = el.querySelector<HTMLElement>('[data-card]')?.dataset.card ?? null;
    const kind = el.dataset.kind ?? '';
    const ends = endsOf(el);
    const name = `${kind} ${card ? cardName(card) : 'back'}`;
    // A card gone into a hand nobody sees, and a whole pack moved as one card, have no card of their own to meet.
    const checked = ends && !el.dataset.tag;
    const f: Tracked = { card, kind, name, start: ends?.start ?? null, end: checked && !ends.fades ? ends.end : null, endsBack: endsBack(el), trail: [] };
    // It leaves from where its card was last seen, if it was seen lately. A dealt one comes off the pack, and one still
    // lying there is another deck's.
    const lay = card && kind !== 'deal' && !lying.some((c) => c.card === card && !c.hidden) ? this.lay.get(card) : undefined;
    if (checked && lay && this.n - lay.frame <= PATIENCE) {
      const off = lay.poses.map((p) => offBetween(ends.start, p)).sort((p, q) => p.px - q.px)[0]!;
      this.note(ends.start, `${name} left`, saysOff(off, this.n - lay.frame - 1), now);
    }
    return f;
  }

  private land(lying: readonly Lying[], now: number) {
    this.landed = this.landed.filter(({ f, end, frame }) => {
      const gap = this.n - frame;
      const best = lying
        .filter((c) => !c.hidden && (f.endsBack ? c.card === null : c.card !== null))
        .map((c) => ({ ...offBetween(end, c.pose), same: c.card === f.card }))
        // Its own card, wherever it is; else one lying just there, the same side up: a pile may draw only its top card.
        .filter((off) => (off.same && !f.endsBack) || off.px < (f.endsBack ? end.h / 2 : 1))
        .sort((p, q) => p.px + p.deg + p.size - (q.px + q.deg + q.size))[0];
      if (best) {
        this.note(end, `${f.name} landed`, saysOff(best, gap), now);
        return false;
      }
      // Off again from where it landed, as the next flight: still one movement.
      if ([...this.up.values()].some((g) => g.start && (g.card === f.card || f.endsBack) && Math.hypot(g.start.x - end.x, g.start.y - end.y) < 4)) return false;
      if (gap < PATIENCE) return true;
      this.note(end, `${f.name} landed`, 'no card there', now);
      return false;
    });
  }
}
