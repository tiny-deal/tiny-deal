// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The component kit's pieces (docs/design.md → The component kit): the parts
 * a table fills its places with. The places themselves are CSS (kit.css),
 * each reserving the most any game at its seat count puts there, so nothing
 * a piece does can move the table (CLAUDE.md rule 1).
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { APP_LEVELS, DIFFICULTY_LABEL } from '../../ai/types';
import { useAiSeat, type AiSeat } from '../aiSeats';
import { aiLines, aiPhrase } from '../roomNames';
import { LevelDots, useLevelTap } from '../useLevelTap';
import { useSeatClock } from '../turnClock';
import { SUIT_SYMBOL, type Card, type Suit } from '../../engine/cards';
import { CardBack, CardView } from '../CardView';
import { packBands } from '../motion/packSide';

/** Where a shown trump chip tells the door its suit (GameShell.tsx); null for no trump. */
export const DoorSuitContext = createContext<((suit: Suit | null) => void) | null>(null);

/** A seat's name, written on the felt: ringed in the accent while the table waits on it, the puck beside the Dealer's. */
/**
 * Trump, in one word and its suit: ivory like a card face, so the suit reads
 * in its own colour on any surface. Ninety-Nine says *Trump*; Euchre says how
 * the maker got it, *Ordered* or *Called*.
 */
export function TrumpChip({ suit, word, className = '', trump = true }: { suit: Suit | null; word: string; className?: string; trump?: boolean }) {
  // The door's wordmark carries trump's suit while this chip shows it, so it never runs ahead of the table (the
  // owner's idea, 2026-10-18). Hearts' chip says whether hearts are broken, which is not trump.
  const tell = useContext(DoorSuitContext);
  useLayoutEffect(() => {
    if (!tell || !trump) return;
    tell(suit);
    return () => tell(null);
  }, [tell, suit, trump]);
  return (
    <span className={`trumpchip ${suit ? `trumpchip--${suit}` : 'trumpchip--none'} ${className}`} data-trump={suit ?? 'none'}>
      {suit && <span className="trumpchip__suit">{SUIT_SYMBOL[suit]}</span>}
      {word}
    </span>
  );
}

/** A word about a seat, on the felt: the trump chip's own size and ink, so every word on a chip is set alike. */
export function WordChip({ word, label }: { word: string; label?: string }) {
  return (
    <span className="trumpchip trumpchip--none" title={label}>
      {word}
    </span>
  );
}

/**
 * What the table is doing, written on the felt's empty middle while a phase
 * leaves it empty (the owner, 2026-10-25: *Passing left*, *Choosing trump*,
 * *Sealing bids*): two lines at most, the phase and a note. It is the felt
 * saying what the strip shouldn't, and it lies under everything, so a card
 * that lands there covers it and a tap goes through it. Three lines for Oh Sh*t's bidding (the owner, 2026-10-26).
 */
export function PhaseLabel({ main, note, more }: { main: string; note?: ReactNode; /** A third line: how the phase stands. */ more?: ReactNode }) {
  return (
    <div className="kit-phase" data-phase-label="" data-pin="phase">
      <span className="kit-phase__main">{main}</span>
      {note && <span className="kit-phase__note">{note}</span>}
      {more !== undefined && <span className="kit-phase__note kit-phase__more">{more}</span>}
    </div>
  );
}

/**
 * A pile's tallies (docs/design.md → pile chips): the hand's points where they
 * are being won, on each seat's pile of tricks, never on the trick. Ivory like
 * the trump chip, the number in its suit's ink: *4♥*, *13 Q♠*, *−10 J♦*, or a
 * plain count, *2*, or tricks over a known bid, *2 / 3*.
 */
/** `on`: the pile it counts, so the stack is centred on that pile's top card, wherever the pile has carried it. */
export function Tallies({ children, on = [] }: { children: ReactNode; on?: readonly (readonly Card[])[] }) {
  return (
    <div className="kit-tallies" style={onTopOf(on)}>
      {children}
    </div>
  );
}

export function Tally({ value, rank, suit, label }: { value: ReactNode; rank?: string; suit?: Suit; label: string }) {
  return (
    <span className={`tally ${suit ? `tally--${suit}` : ''}`} title={label} data-tally={label}>
      <b className="tally__value">{value}</b>
      {(rank || suit) && (
        <span className="tally__card">
          {rank}
          {suit && <span className="tally__suit">{SUIT_SYMBOL[suit]}</span>}
        </span>
      )}
    </span>
  );
}

/** Half a name's turning over: shut, then open as the other. */
const TURN_MS = 240;

/**
 * A seat passing from a person to the AI covering it, or back, turns its name over like a card: the old name shuts and
 * the new one opens in its place. A new name on the same side (a level, a rename) just changes.
 */
function useTurnOver(name: string, ai: AiSeat | null) {
  const isAi = ai !== null;
  const [side, setSide] = useState(isAi);
  const [opening, setOpening] = useState(false);
  const shutting = side !== isAi;
  const last = useRef({ name, ai });
  useEffect(() => {
    if (!shutting) last.current = { name, ai };
  });
  useEffect(() => {
    if (!shutting) return;
    const t = window.setTimeout(() => {
      setSide(isAi);
      setOpening(true);
    }, TURN_MS);
    return () => window.clearTimeout(t);
  }, [shutting, isAi]);
  return {
    ...(shutting ? last.current : { name, ai }),
    turn: shutting ? 'kit-name__text--shut' : opening ? 'kit-name__text--open' : '',
    onTurned: opening && !shutting ? () => setOpening(false) : undefined,
  };
}

/** The ring as a clock: it knocks, then runs out with the seconds beside it. Drawn in the waiting ring's own place, over the same name. */
function ClockRing({ phase, left, began, lasts }: { phase: 'knock' | 'count'; left: number; began: number; lasts: number }) {
  // Where in its phase it was when it was first drawn, so every screen knocks and empties together.
  const key = `${phase}:${began}`;
  const at = useRef({ key: '', into: 0 });
  if (at.current.key !== key) at.current = { key, into: Date.now() - began };
  return (
    <>
      <span
        key={key}
        className={`kit-name__clock kit-name__clock--${phase}`}
        style={{ animationDelay: `${-at.current.into}ms`, ...(phase === 'count' ? { animationDuration: `${lasts}ms` } : {}) }}
        // The ring's own end is not the name's (onTurned).
        onAnimationEnd={(e) => e.stopPropagation()}
      />
      {phase === 'count' && (
        <span className="kit-name__left" role="timer" aria-label={`${left} seconds left`}>
          {left}
        </span>
      )}
    </>
  );
}

export function SeatName({
  name,
  seat,
  dealer,
  waiting,
  textClass = '',
  chips,
  children,
}: {
  name: string;
  /** The local seat, so an AI's name can say its level (plan 17). Omit for one that never seats an AI. */
  seat?: number;
  dealer?: boolean;
  waiting?: boolean;
  textClass?: string;
  /**
   * The chips a seat can earn (plan 18): trump, points, a bid. Given at all,
   * they get a place of their own that is held whether or not any is
   * showing, so a chip arriving moves nothing (rule 1). Where that place is,
   * the table's CSS says: a line under the name, or beside yours.
   */
  chips?: ReactNode;
  /** Anything else that hangs off the name: confetti. */
  children?: ReactNode;
}) {
  const { name: shownName, ai, turn, onTurned } = useTurnOver(name, useAiSeat(seat));
  // Yours may come without a seat (German Whist's): it is always the first.
  const clock = useSeatClock(seat ?? 0, !!waiting && ai === null);
  const cls = `kit-name__text ${waiting ? 'kit-name__text--waiting' : ''} ${clock ? 'kit-name__text--clocked' : ''} ${turn} ${textClass}`;
  // Every seat but yours (local seat 0) can seat an AI, whose name takes two
  // lines: so each holds two lines' height, whoever sits there (rule 1).
  const two = seat !== undefined && seat !== 0;
  // Pinned (the pinned probe): a seat's name and its chip line each hold their place whatever arrives beside them.
  const pin = seat ?? name;
  return (
    <div className={`kit-name ${chips !== undefined ? 'kit-name--chips' : ''} ${two ? 'kit-name--two' : ''}`}>
      {ai ? (
        <AiName name={shownName} ai={ai} cls={cls} seat={seat} pin={`name-${pin}`} onTurned={onTurned} />
      ) : (
        <span className={cls} data-seat={seat} data-pin={`name-${pin}`} onAnimationEnd={onTurned}>
          {shownName}
          {clock && <ClockRing {...clock} />}
        </span>
      )}
      {dealer && (
        <span className="kit-puck" title="Dealer" aria-label="Dealer">
          D
        </span>
      )}
      {chips !== undefined && <span className="kit-name__chips" data-pin={`chips-${pin}`}>{chips}</span>}
      {children}
    </div>
  );
}

/**
 * An AI's name at the table (docs/plans/17-the-cast.md), on two lines like
 * the seating picker's: the name over its level, secondary — *Gary* over
 * *Hard*. Every level's label is laid in the same cell and only the
 * shown one is visible, so the name keeps the width of its widest and a change
 * moves nothing on the felt (rule 1). A player taps it to move the AI on.
 */
function AiName({ name, ai, cls, seat, pin, onTurned }: { onTurned?(): void; name: string; ai: AiSeat; cls: string; /** For a surface that colours each seat's name (the vinyl's notes). */ seat?: number; pin: string }) {
  const { shown, dots, tap } = useLevelTap(ai.level, ai.label === undefined ? ai.onPick : undefined);
  const line = (key: string, text: string, on: boolean) => {
    const l = aiLines(name, text);
    return (
      <span key={key} className={`kit-name__label ${on ? '' : 'kit-name__label--off'}`}>
        <span>{l.top}</span>
        <span className="kit-name__level">{l.bottom}</span>
      </span>
    );
  };
  const content = (
    <>
      <span className="kit-name__labels">
        {APP_LEVELS.map((level) => line(level, DIFFICULTY_LABEL[level], ai.label === undefined && level === shown))}
        {ai.label !== undefined && line('label', ai.label, true)}
      </span>
      {ai.label === undefined && <LevelDots base="kit-name" shown={shown} on={dots} />}
    </>
  );
  if (!tap) return <span className={`${cls} kit-name__text--ai`} data-seat={seat} data-pin={pin} onAnimationEnd={onTurned}>{content}</span>;
  return (
    <button
      type="button"
      className={`${cls} kit-name__text--ai kit-name__text--pick`}
      data-seat={seat}
      data-pin={pin}
      data-level={shown}
      aria-label={`${aiPhrase(name, DIFFICULTY_LABEL[shown])}. Tap for the next level.`}
      onClick={tap}
    >
      {content}
    </button>
  );
}

/** A small, repeatable wobble, so a heap or a pile never looks stamped. */
export function jitter(k: number, n: number): number {
  const v = Math.sin(k * 12.9898 + n * 78.233) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
}

/**
 * Where card `j` of trick `ti` lies in a won pile, in the pile's own terms. The stylesheet alone turns it into a
 * distance (kit.css, *Won tricks*), for the cards and for whatever is centred on them.
 */
function inPile(ti: number, j: number): CSSProperties {
  return { '--ti': ti, '--j': j } as CSSProperties;
}

/** The place of a pile's top card, for a chip laid on it. An empty pile's is the middle of its spot. */
export function onTopOf(pile: readonly (readonly Card[])[]): CSSProperties {
  return inPile(Math.max(0, pile.length - 1), Math.max(0, (pile[pile.length - 1]?.length ?? 0) - 1));
}

/**
 * A place's won tricks, face down: squared up, each trick crossed on the one
 * under it so they can be counted.
 */
export function TrickPile({ tricks, hidden }: { tricks: readonly (readonly Card[])[]; hidden?: ReadonlySet<Card> }) {
  // The top two keep their shadow; a trick still on its way hasn't covered them yet.
  const all = tricks.flat().length;
  const down = tricks.flat().filter((c) => !hidden?.has(c)).length;
  return (
    <div role="group" className="kit-pile" aria-label={`${tricks.length} trick${tricks.length === 1 ? '' : 's'}`}>
      {tricks.map((t, ti) =>
        t.map((c, j) => (
          <span
            key={c}
            className={`kit-pile__card ${hidden?.has(c) ? 'card--ghost' : ''} ${ti * t.length + j < (hidden?.has(c) ? all : down) - 2 ? 'kit-flat' : ''}`}
            data-card={c}
            style={{ ...inPile(ti, j), '--cross': ti % 2 } as CSSProperties}
          >
            <CardBack size="mini" />
          </span>
        )),
      )}
    </div>
  );
}

/**
 * Face-up groups in a place, each pinned at its lower-left corner and fanned
 * just enough to read every index (docs/design.md → a face-up grouping): six
 * to a row on a phone, a later row tucked under the one before only as far as
 * the indices allow; on a screen wider than it is tall, all thirteen in one
 * row (kit.css). Face down, the same groups show their backs.
 */
export function PinnedGroups({
  groups,
  faceDown,
  hidden,
  seed = 0,
  fromCentre = false,
}: {
  groups: readonly (readonly Card[])[];
  faceDown?: boolean;
  hidden?: ReadonlySet<Card>;
  seed?: number;
  /** Fill each row from its middle outward, as a player lays tricks down in front of themself (German Whist's build tricks). */
  fromCentre?: boolean;
}) {
  const col6 = (gi: number) => (fromCentre ? CENTRE_6[gi % 6]! : gi % 6);
  const col7 = (gi: number) => (fromCentre ? CENTRE_7[gi % 7]! : gi % 7);
  const col13 = (gi: number) => (fromCentre ? CENTRE_13[gi % 13]! : gi);
  return (
    <div className={`kit-pins ${faceDown ? 'kit-pins--down' : ''}`}>
      {groups.map((g, gi) => (
        <div
          key={g[0]}
          className="kit-pins__group"
          style={{ '--c6': col6(gi), '--r6': Math.floor(gi / 6), '--c7': col7(gi), '--r7': Math.floor(gi / 7), '--c13': col13(gi), '--tilt': `${(jitter(gi + seed, 3) * 3).toFixed(2)}deg`, '--dx': `${(jitter(gi + seed, 1) * 2).toFixed(1)}px`, '--dy': `${(jitter(gi + seed, 2) * 2).toFixed(1)}px` } as CSSProperties}
        >
          {g.map((c, j) => (
            <span key={c} className={`kit-pins__card ${hidden?.has(c) ? 'card--ghost' : ''}`} data-card={c} style={{ '--j': j } as CSSProperties}>
              <CardView card={c} size="mini" />
              <CardBack size="mini" />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** A row's columns nearest its middle first, the left of a tie first: 2, 3, 1, 4, 0, 5 for six. */
function fromMiddle(n: number): number[] {
  const mid = (n - 1) / 2;
  return Array.from({ length: n }, (_, i) => i).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
}
const CENTRE_6 = fromMiddle(6);
const CENTRE_7 = fromMiddle(7);
const CENTRE_13 = fromMiddle(13);

/**
 * A squared pack, face down: what a Dealer deals from, or the stock. One back
 * on top, and under it the pack's side: its cards' edges, banded, as thick as
 * the cards left in it (with a floor), so a pack never reads as a single
 * card, and it thins as it deals. `fill`, 0 to 1, is how much of it is down
 * while a hand gathers into it.
 */
export function Pack({ count, anchor, hidden, fill = 1, children }: { count: number; anchor?: string; hidden?: boolean; fill?: number; children?: ReactNode }) {
  const bands = Math.round(fill * packBands(count));
  return (
    <div role="group" className="kit-pack" data-anchor={anchor} data-count={count} aria-label={`${count} cards`} style={hidden || fill === 0 ? { visibility: 'hidden' } : undefined}>
      {bands > 0 && <span className="kit-pack__side" style={{ boxShadow: packSide(bands) }} />}
      {count > 0 && (
        <span className="kit-pack__card kit-flat">
          <CardBack size="table" />
        </span>
      )}
      {children}
    </div>
  );
}

/**
 * The side of a pack `bands` thick: card edges stepping down and to the left on the screen, outlined, casting a shadow.
 * A shadow's offsets turn with its element, so which way is down is the stylesheet's to say (kit.css, `--down-*`): a
 * pack turned towards a side seat still shows the side nearest you.
 */
function packSide(bands: number): string {
  const at = (i: number, drop = 0) =>
    (['x', 'y'] as const).map((d) => `calc(var(--edge-step) * var(--side-${d}) * ${i} + var(--down-${d}) * ${drop}px)`).join(' ');
  const edges = Array.from({ length: bands }, (_, k) => `${at(k + 1)} 0 ${k % 2 ? 'var(--edge-b)' : 'var(--edge-a)'}`);
  return [...edges, `${at(bands)} 0 0.5px rgba(0, 0, 0, 0.3)`, `${at(bands, 1)} 4px rgba(0, 0, 0, 0.28)`].join(', ');
}

/** Face-down cards swept aside in no order: German Whist's build tricks, once turned. */
export function Heap({ cards, hidden }: { cards: readonly Card[]; hidden?: ReadonlySet<Card> }) {
  return (
    <div role="group" className="kit-heap" aria-label={`${cards.length} cards, turned over`}>
      {cards.map((c, i) => (
        <span
          key={c}
          className={`kit-heap__card ${hidden?.has(c) ? 'card--ghost' : ''} kit-flat`}
          data-card={c}
          style={{ '--hx': `${(jitter(i, 4) * 12).toFixed(1)}px`, '--hy': `${(jitter(i, 5) * 14).toFixed(1)}px`, '--hr': `${(jitter(i, 6) * 40).toFixed(1)}deg` } as CSSProperties}
        >
          <CardBack size="mini" />
        </span>
      ))}
    </div>
  );
}

/** Where card `i` of `n` sits on the fan's one even arc: its turn and how far it drops, for a hand's inline style. */
export function fanStyle(i: number, n: number, degPerCard = 1.6): CSSProperties {
  const d = i - (n - 1) / 2;
  return { '--fan-r': `${(d * degPerCard).toFixed(2)}deg`, '--fan-y': (d * d * 0.0062).toFixed(4) } as CSSProperties;
}
