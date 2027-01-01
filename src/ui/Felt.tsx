// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The felt: the surface under everything, running to the top of the screen.
 *
 * Its top edge carries a thin band — the name of what is on the table, and
 * the gear — that sits outside the stage, so no table's own content (seat
 * labels, the upcard, Hearts' pack) ever has to share space with it. The band
 * reserves its height whatever it holds (CLAUDE.md rule 1), and it can't be
 * shrunk to fit, so nothing in it may be wider than a phone (rule 7).
 *
 * The pieces here are the ones solo and rooms share, so the table between
 * games looks like the same place in both: the game choices, the segmented
 * pickers, and a confirmation that opens on the felt rather than in a menu.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { GAMES, type GameKey } from './gameList';
import { useUpdate } from './useUpdate';
import { SuitedText, SuitMark } from './CardView';
import type { Suit } from '../engine/cards';
import { copyByHand } from './CopyLink';

/** Teach me's band on the felt (plan 22): its line, and where it sits. Given at all, its height is held, line or none. */
export interface FeltCue {
  line: string | null;
  at: 'top' | 'bottom';
}

export function Felt({
  bar,
  stage,
  overlay,
  strip,
  cue,
  watching,
  away,
  children,
}: {
  bar: ReactNode;
  /** Teach me (plan 22): a band of its own outside the stage, so the cards fit around it once and never move for it. */
  cue?: FeltCue | null;
  /** The stage's element, for the card fitter. */
  stage?: RefObject<HTMLDivElement | null>;
  /** Drawn over the stage, never in its flow: the table under it does not move. */
  overlay?: ReactNode;
  strip?: ReactNode;
  /** Watching (the owner, 2026-10-26): the table is shown, never touched; only the overlay (its Take seat) answers. */
  watching?: boolean;
  /** The seat watched is your own, an AI playing it while you are away: its hand is dimmed. */
  away?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="app">
      <div className={`felt ${cue ? `felt--cue-${cue.at}` : ''}`}>
        <div className="felt__frame" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        {bar}
        {cue?.at === 'top' && <TeachBand line={cue.line} />}
        <div className="stage" ref={stage}>
          {/* The same element either way, so a table goes on as it was when its player is away or back. */}
          <div className={`stage__table ${watching ? 'stage__watched' : ''} ${away ? 'stage__watched--away' : ''}`} inert={!!watching}>
            {children}
          </div>
          {overlay}
        </div>
        {cue?.at === 'bottom' && <TeachBand line={cue.line} />}
      </div>
      {strip}
    </div>
  );
}

/** Teach me's line: only this player's screen draws it, and the table never waits for it (plan 22). */
function TeachBand({ line }: { line: string | null }) {
  // A refused tap (a card in your hand you may not play now) nudges the line, which is always the rule refusing it
  // (plan 22: a refused tap says why).
  const [nudge, setNudge] = useState(0);
  useEffect(() => {
    if (!line) return;
    const onTap = (e: Event) => {
      const card = (e.target as Element | null)?.closest?.('[data-anchor="hand"] .card');
      if (card && !card.classList.contains('card--playable')) setNudge((n) => n + 1);
    };
    document.addEventListener('pointerdown', onTap, true);
    return () => document.removeEventListener('pointerdown', onTap, true);
  }, [line]);
  return (
    <div className="feltcue" data-cue={line ? 'on' : 'off'} aria-live="polite">
      {line && (
        <p key={nudge} className={`feltcue__line ${nudge ? 'feltcue__line--nudge' : ''}`}>
          <SuitedText text={line} />
        </p>
      )}
    </div>
  );
}

/**
 * The felt's top band, the same on every screen with a table (docs/design.md). The wordmark, a signature, on the left
 * is the way Home; the game's name, a control, sits right beside the gear and opens the table's sheet; the gear opens
 * yours. The middle stays empty, so nothing crowds the name of the player across. The open door stays lit. Home's own
 * band names no game, and holds the gear alone.
 */
export function FeltBar({
  game,
  suit = null,
  onTable,
  onHome,
  open = null,
  onSettings,
  lobby,
}: {
  /** The game at this table. */
  game?: string;
  /** Trump's, for the wordmark, as the table shows it; else the brand's diamond. */
  suit?: Suit | null;
  /** The game's door, the table's sheet. Without one (still arriving) the door is there, in its place, and shut. */
  onTable?(): void;
  /** The wordmark's door, Home (a table that leaves a seat asks first, in its sheet). */
  onHome?(): void;
  /** Which door's sheet is open. */
  open?: 'title' | 'gear' | null;
  onSettings(): void;
  /** The game's own screen (Seating.tsx) says its name itself, large: no door to it here. */
  lobby?: boolean;
}) {
  const update = useUpdate();
  const gear = (
    <button
      type="button"
      className={`feltbar__gear ${open === 'gear' ? 'feltbar__door--open' : ''}`}
      onClick={onSettings}
      aria-label="Player Settings"
      title="Player Settings"
      aria-haspopup="dialog"
      aria-expanded={open === 'gear'}
    >
      <Gear />
      {update && <span className="feltbar__dot" aria-label="New version ready" />}
    </button>
  );
  if (game === undefined) {
    return (
      <header className="feltbar">
        <span />
        <span className="feltbar__tools">{gear}</span>
      </header>
    );
  }
  return (
    <header className="feltbar feltbar--split">
      <button type="button" className="feltbar__home" onClick={onHome} aria-label="tiny-deal: Home" title="Home">
        <span className="door__mark" aria-hidden="true" data-suit={suit ?? 'D'}>
          tiny
          <SuitMark suit={suit ?? 'D'} />
          deal
        </span>
      </button>
      <span className="feltbar__tools">
        {!lobby && <button
          type="button"
          className={`feltbar__title feltbar__title--button ${open === 'title' ? 'feltbar__door--open' : ''}`}
          onClick={onTable}
          disabled={!onTable}
          aria-label={`${game}: this table, and Home`}
          aria-haspopup="dialog"
          aria-expanded={open === 'title'}
        >
          <span className="feltbar__name">
            <span className="door__game">{game}</span>
          </span>
          <span className="feltbar__chev" aria-hidden="true" />
        </button>}
        {gear}
      </span>
    </header>
  );
}

/** The gear, drawn: the ⚙ glyph renders differently on every system, and in some fonts with stray lines. */
function Gear() {
  return (
    <svg className="feltbar__icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fillRule="evenodd"
        fill="currentColor"
        d="M19.97 10.09 L22.86 10.28 L22.86 13.72 L19.97 13.91 L18.99 16.28 L20.90 18.47 L18.47 20.90 L16.28 18.99 L13.91 19.97 L13.72 22.86 L10.28 22.86 L10.09 19.97 L7.72 18.99 L5.53 20.90 L3.10 18.47 L5.01 16.28 L4.03 13.91 L1.14 13.72 L1.14 10.28 L4.03 10.09 L5.01 7.72 L3.10 5.53 L5.53 3.10 L7.72 5.01 L10.09 4.03 L10.28 1.14 L13.72 1.14 L13.91 4.03 L16.28 5.01 L18.47 3.10 L20.90 5.53 L18.99 7.72 Z M15.40 12 A3.4 3.4 0 1 0 8.60 12 A3.4 3.4 0 1 0 15.40 12 Z"
      />
    </svg>
  );
}


/** A row of mutually exclusive choices, all visible: no dropdowns for what you might want to change. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
}: {
  label: string;
  options: readonly { value: T; label: string; title?: string }[];
  value: T;
  onChange(v: T): void;
  disabled?: boolean;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          className={`seg__opt ${o.value === value ? 'seg__opt--on' : ''}`}
          title={o.title}
          disabled={disabled}
          onClick={() => o.value !== value && onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export interface GameTile {
  game: GameKey;
  /** The second line: votes, "seats 2", "again". */
  note?: ReactNode;
  /** Marked as yours: the game you are playing, or the one you voted for. */
  mine?: boolean;
  /** Shown, but can't be chosen (a game that doesn't seat everyone). */
  dim?: boolean;
}

/** Every game, laid out the same way wherever the next one is chosen. */
export function GameTiles({ tiles, onPick, label, disabled }: { tiles: readonly GameTile[]; onPick(game: GameKey): void; label: string; disabled?: boolean }) {
  return (
    <div className="games" role="group" aria-label={label}>
      <div className="games__grid">
        {tiles.map((t) => {
          const g = GAMES.find((x) => x.key === t.game)!;
          return (
            <button
              key={t.game}
              type="button"
              data-game={t.game}
              className={`games__tile ${t.mine ? 'games__tile--mine' : ''} ${t.dim ? 'games__tile--dim' : ''}`}
              aria-pressed={!!t.mine}
              aria-disabled={t.dim || disabled || undefined}
              onClick={() => !t.dim && !disabled && onPick(t.game)}
            >
              <span className="games__name" title={g.label}>
                <span className="games__long">{g.label}</span>
                <span className="games__short">{g.short}</span>
              </span>
              <span className="games__note">{t.note ?? ' '}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Copy text, or show it on a card of our own to be copied by hand when the clipboard is refused (CopyLink.tsx: never a
 * browser prompt). Resolves once it is copied, or the card is done with. Returns a label for the button.
 */
export function useCopy(): [string | null, (text: string) => Promise<void>] {
  const [done, setDone] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setDone('Copied');
    } catch {
      await copyByHand(text);
      return;
    }
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(null), 1500);
  };
  return [done, copy];
}

/**
 * Watching an AI's seat, its hand shown: one tap takes it (the owner, 2026-10-26), or takes your own back if you were
 * away. It sits just above the seat's name, where a player's buttons come up, measured only when the stage changes size.
 */
export function TakeSeat({ label, onTake, stage }: { label: string; onTake(): void; stage: RefObject<HTMLDivElement | null> }) {
  const [bottom, setBottom] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return;
    const place = () => {
      // Above the seat's name, which says who is playing it; above the hand where there is none.
      const under = el.querySelector('.kit-name__text[data-seat="0"]') ?? el.querySelector('[data-anchor="hand"]');
      if (!under) return setBottom(null);
      const s = el.getBoundingClientRect();
      setBottom(Math.max(0, Math.round(s.bottom - under.getBoundingClientRect().top + 8)));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stage]);
  return (
    <div className="takeseat" style={bottom === null ? undefined : { bottom }}>
      <button
        type="button"
        className="btn btn--primary takeseat__btn"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          onTake();
          window.setTimeout(() => setBusy(false), 3000);
        }}
      >
        {label}
      </button>
    </div>
  );
}
