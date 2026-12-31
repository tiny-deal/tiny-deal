// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Card motion for the tables.
 *
 * Cards are objects. A "flight" is a card travelling from one screen rect to
 * another in an overlay above the table, in a shallow arc with a hard
 * deceleration, leaving at the angle it lay at and landing at the angle it
 * will lie at. While a card is in the air it does
 * not exist anywhere else: the tables hide the real card until the flight
 * lands and a short "pick it up and sort it in" beat has passed.
 *
 * Flights are driven with the Web Animations API; hands and piles use FLIP
 * (useFlipChildren) so neighbours slide when a card arrives or leaves.
 * Every duration scales with a single speed preference.
 */
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import type { Card } from '../../engine/cards';
import { CardBack, CardView } from '../CardView';
import { createPortal } from 'react-dom';
import { useSlowdown } from '../xray/mode';
import { bandAt, packBands } from './packSide';

export type Speed = 'fast' | 'normal' | 'slow';

export interface Timing {
  /** A card played to the table. */
  play: number;
  /** A dealt card's throw. */
  deal: number;
  /** Gap between dealt cards. */
  dealStep: number;
  /** A card drawn or picked up into a hand. */
  draw: number;
  /** Gathering a trick to its winner or the pile. */
  gather: number;
  /** A finished trick stays on the table this long before it is gathered. */
  linger: number;
  /** Picking a landed card up and sorting it into the hand. */
  settle: number;
  /** Gap between cards flipping face up after a deal. */
  revealStep: number;
  /** Pause before an AI card play lands. */
  aiPlay: number;
  /** Pause before an AI bid, so each one can be read. */
  aiBid: number;
  /**
   * An AI dealer's pause, once a hand is over and the table is still, before
   * it deals the next. Every deal waits on the Dealer (docs/flows.md), and when
   * nobody is at that seat this is how long "the table is waiting on West"
   * lasts. It is the hand's only chance to be read: the strip has just turned
   * into a two-line result and the score line has moved, which is about twice
   * the reading a finished trick gets (`linger`), and a trick is four cards.
   * Much longer and a Grinder, going hand after hand, is sitting on their
   * hands; much shorter and the result is gone before it is read.
   */
  dealBeat: number;
  /** How long a lay-down loner's open hands and confetti hold the table. */
  layDown: number;
}

const SPEED_FACTOR: Record<Speed, number> = { fast: 0.55, normal: 1, slow: 1.7 };

/** `slowdown`: how many times slower still, for watching a movement (X-ray). */
export function timingFor(speed: Speed, slowdown = 1): Timing {
  const m = SPEED_FACTOR[speed] * slowdown;
  const r = (ms: number) => Math.round(ms * m);
  return {
    play: r(320),
    deal: r(300),
    dealStep: r(36),
    draw: r(420),
    gather: r(400),
    linger: r(1200),
    settle: r(120),
    revealStep: r(16),
    aiPlay: r(650),
    aiBid: r(950),
    dealBeat: r(2400),
    layDown: r(4200),
  };
}

export function reducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function rectOf(el: Element | null): Rect | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, width: r.width, height: r.height };
}

/** How a card lies: its own rect (not its turned box's) and the angle its CSS turns it to. */
export interface Lie {
  rect: Rect;
  angle: number;
}

/** How an element lies on the table, every turn between it and the table counted, so a flight can take or leave it exactly there. */
export function lieOf(el: HTMLElement | null | undefined): Lie | null {
  if (!el) return null;
  const box = el.getBoundingClientRect();
  const own = getComputedStyle(el);
  const width = parseFloat(own.width) || box.width;
  const height = parseFloat(own.height) || box.height;
  let angle = parseFloat(own.rotate) || 0;
  for (let e = el.parentElement; e && !e.classList.contains('table'); e = e.parentElement) angle += parseFloat(getComputedStyle(e).rotate) || 0;
  return { rect: { x: box.left + box.width / 2 - width / 2, y: box.top + box.height / 2 - height / 2, width, height }, angle };
}

/** The same lie for a back, which looks alike either way up: never a half turn to match it. */
export function backAngle(angle: number): number {
  return angle > 90 ? angle - 180 : angle < -90 ? angle + 180 : angle;
}

/**
 * The game's stage, where its table lies (not a table drawn behind a game's home): the one beside its own flights, since
 * a page can draw several (the TV page's empty table lies under the one playing, and hid every flight sent to it).
 */
function tableStage(flights: Element | null | undefined): Element | null {
  const stage = (root: ParentNode) => [...root.querySelectorAll('.stage')].find((s) => !s.closest('.splash')) ?? null;
  return (flights?.parentElement && stage(flights.parentElement)) ?? stage(document);
}

export function anchor(name: string, root: ParentNode = document): Element | null {
  return root.querySelector(`[data-anchor="${name}"]`);
}

export type FlightKind = 'deal' | 'play' | 'gather' | 'draw' | 'pickup' | 'discard';

/** How high a card lies, by its shadow (base.css, --elev-*): low in a stack, on the felt, or raised (chosen, or winning). */
export type Elevation = 'flat' | 'rest' | 'raised';

export interface FlightRequest {
  card: Card | 'back';
  from: Rect | null;
  to: Rect | null;
  kind: FlightKind;
  /** Overrides the kind's default duration. */
  duration?: number;
  /** Fade out on arrival (the card leaves the table or goes into a hidden hand). */
  fade?: boolean;
  /** Start after this many ms. */
  delay?: number;
  /** Stable variation in the path (never a new random pose on a render). */
  seed?: number;
  /** The paper's own angle at each end (not its bounding box's): a card leaves as it lay and lands as it will lie. */
  fromAngle?: number;
  toAngle?: number;
  /** Gather here first, at full size, before the packet travels on together. */
  via?: Rect | null;
  /** The angle the packet lies at while it gathers at `via`: the card it gathers over keeps still. */
  viaAngle?: number;
  /** How high the card lies at each end. By default on the felt, and at a gather's end low in a stack. */
  fromElev?: Elevation;
  toElev?: Elevation;
  /** The face it will show where it lands, when that differs (a small card's, or one no longer greyed): it becomes that on the way. */
  toFace?: 'mini' | 'table';
  /** Mount at once and wait out the delay in place, so a source the table has hidden is still seen until it leaves. */
  hold?: boolean;
  /** Turn the face over during the journey: up (a back that becomes the face) or down. */
  turn?: 'up' | 'down';
  /** A class for the flying card, for a game whose cards differ by seat (Ocean's Eleven's two decks: `oe-theirs`). */
  look?: string;
  /**
   * Fly inside this element (a table's stage), in its own stacking, rather than over the whole page: over its packs
   * and cards but under what it raises above them, its chips. A hand's gather keeps the result chips on top.
   */
  within?: Element | null;
  /** A pack of this many cards, not one: its side goes with it, as thick as it lies at either end (packSide.ts). */
  pack?: number;
  /** What the flight is part of, for the probes to tell a hand's gather from a trick's sweep (`data-tag`). */
  tag?: string;
}

export interface Flight extends FlightRequest {
  id: number;
  /** Where the card is at each end, each at its own size there: a pile's card is smaller than a hand's. */
  from: Rect;
  to: Rect;
  /**
   * The flying element's own size: the card's where it lands, so it lands as drawn there (its print, a back's pattern
   * and its shadow do not scale evenly with a card), and it is scaled anywhere else.
   */
  size: { width: number; height: number };
  duration: number;
}

interface MotionApi {
  timing: Timing;
  /** Launch a flight; resolves when it lands. Resolves immediately if a rect is missing. */
  fly(req: FlightRequest): Promise<void>;
  inFlight: boolean;
}

const MotionContext = createContext<MotionApi>({ timing: timingFor('normal'), fly: () => Promise.resolve(), inFlight: false });

export function useMotion(): MotionApi {
  return useContext(MotionContext);
}

/** A rect of card size centred on `r` (anchors can be much bigger than a card). */
function cardSized(r: Rect, size: { width: number; height: number }): Rect {
  return { x: r.x + r.width / 2 - size.width / 2, y: r.y + r.height / 2 - size.height / 2, width: size.width, height: size.height };
}

/**
 * The card size a rect stands for, when it is a card's own (a pinned card, a
 * pile's, the pack, a card in your hand), upright or sideways and tilted any
 * way, and no bigger than a card in your hand (base.css, --hs: up to 1.25 a
 * table card). Null for a place or a seat, which is only somewhere to
 * aim. A tilted card's box is bigger than the card, so the card is solved for:
 * a card w wide and 1.4w tall, turned by t, has a box w(cos t + 1.4 sin t)
 * wide and w(1.4 cos t + sin t) tall.
 */
function cardOf(r: Rect, full: { width: number; height: number }): { width: number; height: number } | null {
  if (r.width <= 0 || r.height <= 0) return null;
  const ratio = r.height / r.width;
  if (ratio < 0.62 || ratio > 1.6) return null;
  // Sideways, the box's width is the card's height.
  const [bw, bh] = ratio >= 1 ? [r.width, r.height] : [r.height, r.width];
  const w = Math.hypot((1.4 * bh - bw) / 0.96, (1.4 * bw - bh) / 0.96);
  if (w > full.width * 1.4) return null;
  const width = Math.min(w, full.width * 1.25);
  return { width, height: width * 1.4 };
}

const EASE_THROW = 'cubic-bezier(0.18, 0.9, 0.22, 1)'; // fast out of the hand, hard deceleration
const EASE_GLIDE = 'cubic-bezier(0.3, 0.8, 0.3, 1)';
/** A gathered packet (`via`): when its cards have met, when it starts to travel, and when it turns over, as parts of the flight. */
const VIA = 0.5;
const GO = 0.25;
const TURN_FROM = 0.3;
const TURN_TO = 0.8;
/**
 * How late a thrown card turns: it covers half its way in the first few frames, and a turn keeping step with that was
 * over before it could be seen. 1 would keep step.
 */
const TURN_LATE = 2.5;
/** When a card that turns over is edge-on, and its other face shows. */
export const edgeOf = (f: Flight): number => (f.via ? (TURN_FROM + TURN_TO) / 2 : 0.5 ** (1 / TURN_LATE));
/** A part of a movement from still to still. */
const eased = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
/** How many steps a flight's path is drawn in: enough that its curve has no corners. */
const STEPS = 20;

/** One of a flying card's shadows: how high it says the card is, the card's scale where that is so, and when it shows. */
interface Cast {
  elev: Elevation;
  scale: number;
  /** Null: there the whole way. */
  frames: Keyframe[] | null;
}

/**
 * A flying card's shadows. A card must leave and land with exactly the shadow it lies with there, or it changes in
 * front of you as it stops (the owner, 2026-12-21), so it carries the one it leaves with and the one it lands with, each
 * drawn for its size at that end, and passes from one to the other. Never more than one shadow's worth in all: a second one, for lift,
 * darkened the cards it passed over and let them go again (the owner, 2026-12-22). Each is
 * drawn once and only its opacity moves: animating a box-shadow itself repainted a blur every frame.
 */
function castsOf(f: Flight): Cast[] {
  const from = f.from.width / f.size.width;
  const to = f.to.width / f.size.width;
  const a = f.fromElev ?? 'rest';
  const b = f.toElev ?? (f.kind === 'gather' ? 'flat' : 'rest');
  // A deal has a dozen cards in the air at once and leaves a pack, whose top card shows no change: one shadow each.
  if (f.kind === 'deal' || (a === b && Math.abs(from / to - 1) < 0.02)) {
    return [{ elev: b, scale: to, frames: null }];
  }
  // A card that goes under others in the packet has lost its shadow by the time they meet, so four never add up.
  const by = f.via && b === 'flat' ? VIA : 1;
  const pass = (x: number, y: number): Keyframe[] => [{ opacity: x, offset: 0 }, { opacity: y, offset: by }, ...(by < 1 ? [{ opacity: y, offset: 1 }] : [])];
  return [{ elev: a, scale: from, frames: pass(1, 0) }, { elev: b, scale: to, frames: pass(0, 1) }];
}

/**
 * Keyframes for one flight: one movement from the first frame to the last (docs/decisions/0007). A card leaves at the
 * angle it lay at, travels a shallow arc (pitched across a table, not tossed in the air), and settles at the angle it
 * will lie at, so nothing corrects itself on the last frame. The path is a curve drawn in small steps: with only a
 * middle frame it had a corner there. A packet (`via`) meets at full size and is already on its way as the last card
 * joins, never stopping to turn; a turn (`turn`) is spread over the whole flight.
 */
export function keyframes(f: Flight): { frames: Keyframe[]; easing: string } {
  const { width: W, height: H } = f.size;
  const cx = (r: Rect) => r.x + r.width / 2;
  const cy = (r: Rect) => r.y + r.height / 2;
  const hand = (f.seed ?? f.id) % 2 === 0 ? 1 : -1;
  const a = f.fromAngle ?? 0;
  const b = f.toAngle ?? 0;
  const deal = f.kind === 'deal';
  const gather = f.kind === 'gather';
  const slide = gather || f.kind === 'draw' || f.kind === 'pickup' || f.kind === 'discard';
  // Only transform and opacity animate, which the compositor runs off the main thread; the card's shadow is drawn
  // once (motion.css, .flight). Animating box-shadow had Chrome repaint a blur every frame (scripts/bench/frames.mjs).
  const tr = (x: number, y: number, angle: number, scale: number, fold: number) =>
    `translate(${(x - W / 2).toFixed(3)}px, ${(y - H / 2).toFixed(3)}px) rotate(${angle.toFixed(3)}deg) scale(${scale.toFixed(5)}) scaleX(${fold.toFixed(4)})`;
  const sampled = (at: (t: number) => string): Keyframe[] => Array.from({ length: STEPS + 1 }, (_, i) => ({ offset: i / STEPS, transform: at(i / STEPS) }));
  const folded = (t: number) => (f.turn ? Math.max(0.025, Math.abs(Math.cos(Math.PI * t))) : 1);

  if (f.via) {
    const { from, via, to } = f;
    const v = f.viaAngle ?? b;
    const frames = sampled((t) => {
      const meet = eased(t / VIA);
      const go = eased((t - GO) / (1 - GO));
      const mix = (p: number, q: number, r: number) => p + (q - p) * meet + (r - q) * go;
      return tr(mix(cx(from), cx(via), cx(to)), mix(cy(from), cy(via), cy(to)), mix(a, v, b), mix(from.width, via.width, to.width) / W, folded(Math.min(1, Math.max(0, (t - TURN_FROM) / (TURN_TO - TURN_FROM)))));
    });
    return { frames, easing: 'linear' };
  }
  const dx = cx(f.to) - cx(f.from);
  const dy = cy(f.to) - cy(f.from);
  const arc = gather ? 0 : Math.min(deal ? 13 : 18, Math.hypot(dx, dy) * 0.055);
  const wobble = gather ? 0 : hand * (deal ? 2.6 : 1.5);
  const swell = gather ? 0 : deal ? 0.015 : 0.035;
  const frames = sampled((u) => {
    const up = u === 1 ? 0 : Math.sin(Math.PI * u);
    return tr(cx(f.from) + dx * u, cy(f.from) + dy * u - arc * up, a + (b - a) * u + wobble * up, ((f.from.width + (f.to.width - f.from.width) * u) / W) * (1 + swell * up), folded(u ** TURN_LATE));
  });
  // A card going somewhere that isn't drawn (a hand you can't see) fades as it lands.
  if (f.fade) for (const k of frames) k.opacity = Math.min(1, (1 - (k.offset as number)) / 0.1);
  return { frames, easing: slide ? EASE_GLIDE : EASE_THROW };
}

/** Every band of a flying pack, the deepest first, with its shadow under them; each keeps its place on the screen as the pack turns. */
function PackSide({ flight }: { flight: Flight }) {
  const ref = useRef<HTMLDivElement>(null);
  const bands = packBands(flight.pack ?? 0);
  const a = flight.fromAngle ?? 0;
  const b = flight.toAngle ?? 0;
  const at = (i: number, angle: number, drop = 0) => {
    const p = bandAt(i, flight.size.width, angle, drop);
    return `translate(${p.x.toFixed(3)}px, ${p.y.toFixed(3)}px)`;
  };
  const layers = [{ i: bands, drop: 1 }, ...Array.from({ length: bands }, (_, k) => ({ i: bands - k, drop: 0 }))];
  useLayoutEffect(() => {
    if (!ref.current || a === b) return;
    const { easing } = keyframes(flight);
    const options: KeyframeAnimationOptions = { duration: flight.duration, delay: flight.hold ? (flight.delay ?? 0) : 0, easing, fill: 'both' };
    const turns = ([...ref.current.children] as HTMLElement[]).map((el, n) =>
      el.animate(Array.from({ length: STEPS + 1 }, (_, s) => ({ transform: at(layers[n]!.i, a + ((b - a) * s) / STEPS, layers[n]!.drop) })), options),
    );
    return () => turns.forEach((t) => t.cancel());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} className="flight__side">
      {layers.map(({ i, drop }, n) => (
        <span key={n} className={n === 0 ? 'flight__under' : `flight__band ${i % 2 ? '' : 'flight__band--b'} ${n === 1 ? 'flight__band--last' : ''}`} style={{ transform: at(i, a, drop) }} />
      ))}
    </div>
  );
}

function FlightEl({ flight, onDone }: { flight: Flight; onDone(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const small = useRef<HTMLDivElement>(null);
  const casts = useMemo(() => castsOf(flight), [flight]);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { frames, easing } = keyframes(flight);
    const delay = flight.hold ? (flight.delay ?? 0) : 0;
    const options: KeyframeAnimationOptions = { duration: flight.duration, delay, easing, fill: 'both' };
    const movement = el.animate(frames, options);
    // The faces change while the paper is edge-on; the back is opaque, so two printed faces never cross-fade.
    const start = flight.turn === 'up' ? 1 : 0;
    const edge = edgeOf(flight);
    const turnover = back.current?.animate(
      [
        { opacity: start, offset: 0 },
        { opacity: start, offset: edge - 0.001 },
        { opacity: 1 - start, offset: edge + 0.001 },
        { opacity: 1 - start, offset: 1 },
      ],
      options,
    );
    const shadows = [...el.querySelectorAll<HTMLElement>(':scope > .flight__cast')].flatMap((cast, i) => {
      const f = casts[i]?.frames;
      return f ? [cast.animate(f, options)] : [];
    });
    const shrink = small.current?.animate([{ opacity: 0 }, { opacity: 1 }], options);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      onDone();
    };
    movement.finished.then(finish, finish);
    const guard = window.setTimeout(finish, delay + flight.duration + 120);
    return () => {
      // Cancelled (StrictMode, a reset) is not landed.
      done = true;
      window.clearTimeout(guard);
      movement.cancel();
      turnover?.cancel();
      shrink?.cancel();
      for (const s of shadows) s.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div
      ref={ref}
      className={flight.look ? `flight ${flight.look}` : 'flight'}
      data-kind={flight.kind}
      data-tag={flight.tag}
      data-pack={flight.pack}
      style={{
        width: flight.size.width,
        height: flight.size.height,
        transform: `translate(${flight.from.x + flight.from.width / 2 - flight.size.width / 2}px, ${flight.from.y + flight.from.height / 2 - flight.size.height / 2}px) rotate(${flight.fromAngle ?? 0}deg) scale(${flight.from.width / flight.size.width})`,
      }}
    >
      {packBands(flight.pack ?? 0) > 0 && <PackSide flight={flight} />}
      {casts.map((c, i) => (
        <div
          key={i}
          className={`flight__cast flight__cast--${c.elev}`}
          style={{
            width: flight.size.width * c.scale,
            height: flight.size.height * c.scale,
            transform: `scale(${1 / c.scale})`,
            opacity: c.frames ? (c.frames[0]!.opacity as number) : undefined,
          }}
        />
      ))}
      {flight.card === 'back' ? <CardBack size="table" /> : <CardView card={flight.card} size="table" />}
      {flight.toFace && flight.card !== 'back' && (
        <div ref={small} className="flight__over" style={{ opacity: 0 }}>
          <CardView card={flight.card} size={flight.toFace} />
        </div>
      )}
      {flight.turn && flight.card !== 'back' && (
        <div ref={back} className="flight__over" style={{ opacity: flight.turn === 'up' ? 1 : 0 }}>
          <CardBack size="table" />
        </div>
      )}
    </div>
  );
}

export function MotionProvider({ speed, children }: { speed: Speed; children: ReactNode }) {
  const slowdown = useSlowdown();
  const timing = useMemo(() => timingFor(speed, slowdown), [speed, slowdown]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const nextId = useRef(1);
  const probe = useRef<HTMLDivElement>(null);
  const resolvers = useRef(new Map<number, () => void>());

  const fly = useCallback(
    (req: FlightRequest) =>
      new Promise<void>((resolve) => {
        if (!req.from || !req.to) {
          resolve();
          return;
        }
        // Reduced motion keeps the order and the reading time, not the travel.
        if (reducedMotion()) {
          if (req.delay && !req.hold) window.setTimeout(resolve, req.delay);
          else resolve();
          return;
        }
        const p = probe.current?.getBoundingClientRect();
        const table = p && p.width > 0 ? { width: p.width, height: p.height } : { width: req.to.width, height: req.to.height };
        // Each end at the size a card has there; an end that is only a place
        // takes the other end's, so a card moving between two small places
        // stays small the whole way.
        const a = cardOf(req.from, table);
        const b = cardOf(req.to, table);
        let from = cardSized(req.from, a ?? b ?? table);
        let to = cardSized(req.to, b ?? a ?? table);
        let via = req.via ? cardSized(req.via, table) : null;
        let extend = 1;
        // Behind a game's home only your hand shows, through an aperture (Splash.tsx): whatever a card comes from or
        // goes to that is not your hand is just above the aperture's top edge, so a card is seen dealt in from there
        // and played out up past it, the whole way, rather than appearing at the hand (the owner, 2026-12-20).
        const aperture = probe.current?.closest('.splash__aperture');
        if (aperture) {
          // The aperture as the scene will lie once placed (LiveHand puts the felt's bottom middle at the aperture's),
          // since the first deal can start before it is.
          const box = aperture.getBoundingClientRect();
          const felt = aperture.querySelector('.splash__layer:not(.splash__layer--leaving) .felt')?.getBoundingClientRect();
          const ap = felt ? { left: felt.left + felt.width / 2 - box.width / 2, right: felt.left + felt.width / 2 + box.width / 2, top: felt.bottom - box.height } : box;
          const hand = aperture.querySelector('[data-anchor="hand"]')?.getBoundingClientRect();
          const mine = (r: Rect) =>
            !!hand && r.x + r.width / 2 >= hand.left - r.width && r.x + r.width / 2 <= hand.right + r.width && r.y + r.height / 2 >= hand.top - r.height / 2 && r.y + r.height / 2 <= hand.bottom + r.height / 2;
          // Clear of the edge by more than a card, so its arc and its turn never show a corner.
          const above = (r: Rect): Rect => ({ ...r, x: Math.min(Math.max(r.x, ap.left), ap.right - r.width), y: ap.top - Math.max(r.height, table.height) * 1.4 });
          const inFrom = mine(from);
          const inTo = mine(to);
          if (!inFrom) from = above(from);
          if (!inTo) to = above(to);
          if (via) via = above(via);
          // A journey that shows is a longer one than the table's: give it time to be seen.
          if (inFrom !== inTo) extend = 1.5;
        }
        // The flights' layer is fixed to the window, unless an ancestor (a transformed or contained one, as behind a
        // game's home) makes itself the layer's frame: rects are the window's, so they are drawn from the layer's own
        // corner.
        // Every table flight flies in the stage's own layer, over its objects and under its HUD (kit.css, the table's
        // layers); behind a game's home the page's layer keeps to its opening instead.
        const within = req.within !== undefined ? req.within : aperture ? null : tableStage(probe.current?.parentElement);
        const layer = (within ?? probe.current?.parentElement)?.getBoundingClientRect();
        if (layer && (layer.left !== 0 || layer.top !== 0)) {
          const shift = (r: Rect): Rect => ({ ...r, x: r.x - layer.left, y: r.y - layer.top });
          from = shift(from);
          to = shift(to);
          if (via) via = shift(via);
        }
        const defaults: Record<FlightKind, number> = {
          deal: timing.deal,
          play: timing.play,
          gather: timing.gather,
          draw: timing.draw,
          pickup: timing.draw,
          discard: timing.gather,
        };
        const duration = Math.round((req.duration ?? defaults[req.kind]) * extend);
        const size = { width: to.width, height: to.height };
        const id = nextId.current++;
        resolvers.current.set(id, resolve);
        const start = () => setFlights((fs) => [...fs, { ...req, within, id, from, to, via, size, duration }]);
        if (req.delay && !req.hold) window.setTimeout(start, req.delay);
        else start();
      }),
    [timing],
  );

  const done = useCallback((id: number) => {
    setFlights((fs) => fs.filter((f) => f.id !== id));
    const r = resolvers.current.get(id);
    resolvers.current.delete(id);
    r?.();
  }, []);

  const api = useMemo<MotionApi>(() => ({ timing, fly, inFlight: flights.length > 0 }), [timing, fly, flights.length]);

  return (
    <MotionContext.Provider value={api}>
      {children}
      <div className="flights" aria-hidden="true">
        <div ref={probe} className="card card--table flight-probe" />
        {flights.filter((f) => !f.within?.isConnected).map((f) => (
          <FlightEl key={f.id} flight={f} onDone={() => done(f.id)} />
        ))}
      </div>
      {[...new Set(flights.flatMap((f) => (f.within?.isConnected ? [f.within] : [])))].map((host, i) =>
        createPortal(
          <div className="flights flights--within" aria-hidden="true">
            {flights.filter((f) => f.within === host).map((f) => (
              <FlightEl key={f.id} flight={f} onDone={() => done(f.id)} />
            ))}
          </div>,
          host,
          `within-${i}`,
        ),
      )}
    </MotionContext.Provider>
  );
}

// ---------------------------------------------------------------------------
// FLIP: when a container's [data-card] children move (a card arrives, leaves
// or the hand re-sorts), slide them from where they were to where they are.
// ---------------------------------------------------------------------------

/** How many times the window has changed size: read without asking the browser for its layout (innerWidth would). */
let resizes = 0;
if (typeof window !== 'undefined') window.addEventListener('resize', () => resizes++, { passive: true });
/**
 * The window's size, as a version: on a fixed canvas (CLAUDE.md rule 1) nothing lying on the felt moves unless what
 * lies there changes or this does, so a hook that remembers where things are measures only then. Measuring after
 * every render forced Chrome to lay the page out again and again while cards flew (scripts/bench/frames.mjs).
 */
export const viewportVersion = (): number => resizes;

export function useFlipChildren(
  ref: RefObject<HTMLElement | null>,
  duration: number,
  // Direct children only: a card's face also carries data-card, and must not be matched.
  selector = ':scope > [data-card], :scope > [data-flip-key]',
) {
  const prev = useRef<Map<string, { left: number; top: number }>>(new Map());
  const was = useRef('');
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // Measure only when the cards changed: reading a card's place forces the browser to lay the page out there and
    // then, and this runs after every render of every hand. Measuring every time was most of Chrome's main-thread
    // work while cards were flying (scripts/bench/frames.mjs). Same cards in the same order, same places, until the
    // window changes size, which re-measures.
    const children = [...el.querySelectorAll<HTMLElement>(selector)];
    const sig = `${resizes}|${children.map((c) => c.dataset.card ?? c.dataset.flipKey ?? '').join(',')}`;
    const resized = was.current.split('|')[0] !== sig.split('|')[0];
    if (sig === was.current) return;
    was.current = sig;
    const next = new Map<string, { left: number; top: number }>();
    for (const child of children) {
      const key = child.dataset.card ?? child.dataset.flipKey;
      if (!key) continue;
      // Layout position, not rendered position: a card mid-animation (lifted,
      // flipping in) must not be mistaken for a card that moved.
      const r = { left: child.offsetLeft, top: child.offsetTop };
      next.set(key, r);
      // A new window size moves every card at once: that is the layout, not a card moving.
      const old = resized ? undefined : prev.current.get(key);
      if (old && !reducedMotion()) {
        const dx = old.left - r.left;
        const dy = old.top - r.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          child.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], {
            duration,
            easing: EASE_GLIDE,
            composite: 'add',
          });
        }
      }
    }
    prev.current = next;
  });
}

/** A set of cards that are hidden because they are in the air or not yet picked up. */
export function useHiddenCards() {
  const [hidden, setHidden] = useState<Set<Card>>(new Set());
  const [arriving, setArriving] = useState<Map<Card, number>>(new Map());
  const hide = useCallback((cards: readonly Card[]) => setHidden((h) => new Set([...h, ...cards])), []);
  /** Show the cards again as they are, with no pickup beat: a card that turned over in flight doesn't turn twice. */
  const show = useCallback((cards: readonly Card[]) => {
    setHidden((h) => {
      const next = new Set(h);
      for (const c of cards) next.delete(c);
      return next;
    });
  }, []);
  /** Show the cards again with a "flip in" and optional stagger. */
  const reveal = useCallback((cards: readonly Card[], stepMs = 0) => {
    setHidden((h) => {
      const n = new Set(h);
      for (const c of cards) n.delete(c);
      return n;
    });
    setArriving((a) => {
      const n = new Map(a);
      cards.forEach((c, i) => n.set(c, i * stepMs));
      return n;
    });
    window.setTimeout(
      () =>
        setArriving((a) => {
          const n = new Map(a);
          for (const c of cards) n.delete(c);
          return n;
        }),
      cards.length * stepMs + 600,
    );
  }, []);
  const clear = useCallback(() => {
    setHidden(new Set());
    setArriving(new Map());
  }, []);
  return { hidden, arriving, hide, reveal, show, clear };
}
