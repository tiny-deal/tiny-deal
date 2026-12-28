// SPDX-License-Identifier: AGPL-3.0-or-later
import type React from 'react';
import { memo, type CSSProperties, type ReactNode } from 'react';
import { RANK_NAME, rankOf, SUIT_SYMBOL, suitOf, type Card, type Suit } from '../engine/cards';
import { Court } from './courts';

export type Outline = 'best' | 'inaccuracy' | 'mistake' | 'blunder';

export interface CardViewProps {
  card: Card;
  size?: 'hand' | 'table' | 'mini';
  playable?: boolean;
  dimmed?: boolean;
  highlighted?: boolean;
  selected?: boolean;
  /** Queued as a premove: lifted like a selected card, ringed in grey. */
  premove?: boolean;
  /** Review mode: colour-coded outline for best / graded plays. */
  outline?: Outline;
  /** Review mode: small label (e.g. forced-trick count) shown on the card. */
  badge?: string;
  /** Keep the card's space but hide it (a flight is showing it instead). */
  ghost?: boolean;
  /** Play the "just picked up" animation, starting after this many ms. */
  arriveDelay?: number;
  /** Extra inline style: a fan's place on its arc (kit/Kit.tsx `fanStyle`). */
  style?: CSSProperties;
  onClick?: (e: React.MouseEvent<HTMLButtonElement>) => void;
}

/* -------------------------------------------------------------------------
 * Classic playing faces
 *
 * Coordinates are in hundredths of the card's width: the complete card is
 * 100 × 140. The corner indices are independent of this artwork.
 *
 * The two outer pip columns leave room for both corner indices. A pip
 * below the horizontal centre line is turned through 180 degrees.
 * ------------------------------------------------------------------------- */

type Point = readonly [x: number, y: number];

function pair(y: number): Point[] {
  return [
    [34, y],
    [66, y],
  ];
}

const FOUR: Point[] = [
  ...pair(19),
  ...pair(121),
];

const SIX: Point[] = [
  ...pair(19),
  ...pair(70),
  ...pair(121),
];

const FOUR_ROWS: Point[] = [
  ...pair(19),
  ...pair(53),
  ...pair(87),
  ...pair(121),
];

const PIPS: Readonly<Record<string, readonly Point[]>> = {
  '2': [
    [50, 19],
    [50, 121],
  ],

  '3': [
    [50, 19],
    [50, 70],
    [50, 121],
  ],

  '4': FOUR,

  '5': [
    ...FOUR,
    [50, 70],
  ],

  '6': SIX,

  '7': [
    ...SIX,
    [50, 44.5],
  ],

  '8': [
    ...SIX,
    [50, 44.5],
    [50, 95.5],
  ],

  '9': [
    ...FOUR_ROWS,
    [50, 70],
  ],

  '10': [
    ...FOUR_ROWS,
    [50, 36],
    [50, 104],
  ],
};

interface ClassicArtProps {
  rank: string;
  suit: Suit;
}

/**
 * The artwork is independent of selection, hover and flight state.
 * It has no pointer targets and does not participate in card sizing.
 *
 * The inline display keeps it out of the Jumbo face; cards.css opts the layer in for Classic.
 */
const ClassicArt = memo(function ClassicArt({
  rank,
  suit,
}: ClassicArtProps) {
  const symbol = SUIT_SYMBOL[suit];

  let artwork: ReactNode;

  if (rank === 'J' || rank === 'Q' || rank === 'K') {
    artwork = <Court rank={rank} suit={suit} />;
  } else if (rank === 'A') {
    artwork = (
      <span
        className={
          suit === 'S'
            ? 'card__spot card__spot--ace card__spot--spade-ace'
            : 'card__spot card__spot--ace'
        }
      >
        {symbol}
      </span>
    );
  } else {
    artwork = (PIPS[rank] ?? []).map(([x, y], i) => (
      <span
        key={i}
        className={
          y > 70
            ? 'card__spot card__spot--inverted'
            : 'card__spot'
        }
        style={{
          left: `${x}cqw`,
          top: `${y}cqw`,
        }}
      >
        {symbol}
      </span>
    ));
  }

  return (
    <span
      className="card__classic-art"
      aria-hidden="true"
      style={{ display: 'var(--classic-art-display, none)' }}
    >
      {artwork}
    </span>
  );
});

export function CardView({ card, size = 'table', playable, dimmed, highlighted, selected, premove, outline, badge, ghost, arriveDelay, style, onClick }: CardViewProps) {
  const suit = suitOf(card);
  const red = suit === 'H' || suit === 'D';
  const cls = [
    'card',
    `card--${size}`,
    red ? 'card--red' : 'card--black',
    `card--${suit}`,
    playable ? 'card--playable' : '',
    dimmed ? 'card--dimmed' : '',
    highlighted ? 'card--highlighted' : '',
    selected ? 'card--selected' : '',
    premove ? 'card--premove' : '',
    outline ? `card--outline-${outline}` : '',
    ghost ? 'card--ghost' : '',
    arriveDelay !== undefined ? 'card--arrive' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const label = `${RANK_NAME[rankOf(card)]}${SUIT_SYMBOL[suit]}`;
  return (
    <button
      type="button"
      className={cls}
      data-card={card}
      style={arriveDelay !== undefined ? { ...style, animationDelay: `${arriveDelay}ms` } : style}
      onClick={onClick}
      disabled={!onClick}
      aria-label={label}
      aria-pressed={selected === undefined ? undefined : selected}
      tabIndex={onClick ? 0 : -1}
    >
      <span className="card__corner">
        {/* The one two-character rank is set narrower, as printed decks do, so it fits a 13-card fan's sliver. */}
        <span className={rankOf(card) === 10 ? 'card__rank card__rank--ten' : 'card__rank'}>{RANK_NAME[rankOf(card)]}</span>
        <span className="card__suit">{SUIT_SYMBOL[suit]}</span>
      </span>
      {/* Jumbo's large lower-right pip. */}
      <span className="card__pip">{SUIT_SYMBOL[suit]}</span>
      {/* Classic's printed field: pips in their places, or a court (round 7, Astra). Minis need only their index. */}
      {size !== 'mini' && <ClassicArt rank={String(RANK_NAME[rankOf(card)])} suit={suit} />}
      {/* Classic's second index, turned through 180 degrees; hidden on the jumbo face. */}
      <span className="card__corner card__corner--br" aria-hidden="true">
        <span className={rankOf(card) === 10 ? 'card__rank card__rank--ten' : 'card__rank'}>{RANK_NAME[rankOf(card)]}</span>
        <span className="card__suit">{SUIT_SYMBOL[suit]}</span>
      </span>
      {badge !== undefined && <span className="card__badge">{badge}</span>}
    </button>
  );
}

export function CardBack({ size = 'table', flipKey, style, dealSlot }: { size?: 'hand' | 'table' | 'mini'; flipKey?: string; style?: CSSProperties; dealSlot?: boolean }) {
  return <div className={`card card--back card--${size}`} data-flip-key={flipKey} data-deal-slot={dealSlot ? '' : undefined} style={style} aria-hidden="true" />;
}

export function CardText({ card }: { card: Card }) {
  const suit = suitOf(card);
  const red = suit === 'H' || suit === 'D';
  return (
    <span className={`cardtext cardtext--${suit} ${red ? 'cardtext--red' : ''}`}>
      {RANK_NAME[rankOf(card)]}
      {SUIT_SYMBOL[suit]}
    </span>
  );
}

/** A suit symbol in the suit's colour, for scoreboards and sentences. */
export function SuitMark({ suit }: { suit: Suit }) {
  const red = suit === 'H' || suit === 'D';
  return <span className={`cardtext cardtext--${suit} ${red ? 'cardtext--red' : ''}`}>{SUIT_SYMBOL[suit]}</span>;
}

const GLYPH_SUIT: Record<string, Suit> = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' };

/**
 * A line of text with every suit symbol in its suit's colour, the way a card
 * prints it (red, or four-colour's blue and green): a speech bubble saying
 * "♥" must not say it in black.
 */
export function SuitedText({ text }: { text: string }) {
  const parts = text.split(/([♠♥♦♣])/u);
  return (
    <>
      {parts.map((part, i) =>
        GLYPH_SUIT[part] ? (
          <span key={i} className={`suited suited--${GLYPH_SUIT[part]}`}>
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </>
  );
}
