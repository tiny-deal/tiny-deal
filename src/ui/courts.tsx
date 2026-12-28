// SPDX-License-Identifier: AGPL-3.0-or-later
import { memo, useId } from 'react';
import type { Suit } from '../engine/cards';

export type CourtRank = 'J' | 'Q' | 'K';

interface CourtProps {
  rank: CourtRank;
  suit: Suit;
}

/* -------------------------------------------------------------------------
 * tiny-deal · The courts
 *
 * Original two-way court drawings, composed in an 80 × 176 print frame.
 *
 * The principal outlines are 2.25 units: just under a CSS pixel when the
 * complete card is 60px wide. Detail is subordinate to the silhouette.
 *
 * currentColor is the card's suit ink. This preserves four-colour suits
 * and Euchre's left-bower colour without duplicating those rules here.
 * ------------------------------------------------------------------------- */

const INK = '#1c1b21';
const PAPER = '#fff9e9';
const SKIN = '#ffe4b8';
const GOLD = '#f4bd38';
const RED = '#c52c30';
const BLUE = '#234d91';

/*
 * A small piece of suit engraving in the open corner of the picture.
 * These paths are centred at the origin, ready to be translated.
 */
const SUIT_ART: Record<Suit, string> = {
  H: `
    M0 8
    C-2 5 -8 1 -8 -3
    C-8 -8 -2 -9 0 -5
    C2 -9 8 -8 8 -3
    C8 1 2 5 0 8Z
  `,

  D: `
    M0 -9
    L7 0 0 9 -7 0Z
  `,

  S: `
    M0 -9
    C-2 -6 -8 -2 -8 2
    C-8 7 -3 8 -1 4
    Q-1 7 -4 9
    H4
    Q1 7 1 4
    C3 8 8 7 8 2
    C8 -2 2 -6 0 -9Z
  `,

  C: `
    M-3 -1
    C-9 -2 -10 6 -5 7
    Q-2 8 -1 5
    Q-1 7 -4 9
    H4
    Q1 7 1 5
    Q2 8 5 7
    C10 6 9 -2 3 -1
    C8 -8 0 -11 -3 -7
    Q-6 -4 -3 -1Z
  `,
};

/* -------------------------------------------------------------------------
 * Jack — a page in profile, with a soft cap and a long feather.
 * ------------------------------------------------------------------------- */

const JACK_HEAD = (
  <g>
    {/* Hair and the dark silhouette behind the face. */}
    <path
      fill={INK}
      d="
        M23 23
        Q18 28 21 35
        Q15 39 20 45
        Q16 51 24 55
        L36 57 44 45 43 22Z
      "
    />

    {/* Neck. */}
    <path
      fill={SKIN}
      d="M30 39L33 58 46 62 49 46Z"
    />

    {/* Profile: forehead, nose, lips and chin. */}
    <path
      fill={SKIN}
      d="
        M31 23
        L50 22
        Q53 25 52 31
        L59 36 53 38
        L54 42 51 43
        Q52 50 46 51
        L37 48
        Q31 45 31 39
        Q25 37 27 32
        Q28 29 32 31Z
      "
    />

    {/* A single strong eyebrow and eye survive at small sizes. */}
    <path
      fill="none"
      d="M41 29L49 30 M46 32V33"
      strokeWidth="2.5"
    />

    <path
      fill="none"
      stroke={RED}
      strokeWidth="1.8"
      d="M47 42L52 42"
    />

    {/* Bobbed hair and a curl behind the ear. */}
    <path
      fill={INK}
      d="
        M24 23L38 22
        Q34 26 36 31
        L32 36
        Q29 29 27 34
        Q25 39 31 40
        L35 48 30 53 23 48Z
      "
    />

    <path
      fill="none"
      stroke={GOLD}
      strokeWidth="1.7"
      d="
        M23 34Q19 41 26 43
        M23 46Q26 51 30 47
      "
    />

    {/* Soft cap, brim and feather. */}
    <path
      fill={RED}
      d="
        M22 23
        Q16 15 25 10
        Q39 3 52 13
        L56 20 45 24 29 27Z
      "
    />

    <path
      fill={BLUE}
      d="M23 21Q38 16 56 19L57 24 27 28Z"
    />

    <path
      fill={PAPER}
      d="
        M30 21
        Q27 6 8 7
        Q12 17 22 18
        L20 14Z
      "
    />

    <path
      fill="none"
      strokeWidth="1.5"
      d="M12 10Q21 13 30 22"
    />

    <circle cx="29" cy="22" r="3.8" fill={GOLD} />

    {/* High folded collar. */}
    <path
      fill={PAPER}
      d="M24 51L39 59 53 52 55 59 39 69 23 58Z"
    />

    <path
      fill="none"
      stroke={BLUE}
      strokeWidth="1.8"
      d="M27 56L39 63 51 57"
    />
  </g>
);

/* -------------------------------------------------------------------------
 * Queen — a left-facing portrait, crown, veil and a pearl collar.
 * ------------------------------------------------------------------------- */

const QUEEN_HEAD = (
  <g>
    {/* The broad veil gives the Queen her distinctive silhouette. */}
    <path
      fill={BLUE}
      d="
        M33 18
        Q51 13 57 26
        Q62 36 59 43
        L66 56 51 65
        L27 55 25 34Z
      "
    />

    <path
      fill={GOLD}
      d="
        M44 21
        Q58 22 55 33
        Q63 40 55 46
        Q62 51 55 57
        L43 53 40 40Z
      "
    />

    {/* Neck. */}
    <path
      fill={SKIN}
      d="M35 44L34 57 43 63 52 55 47 39Z"
    />

    {/* Left-facing profile. */}
    <path
      fill={SKIN}
      d="
        M29 22
        L46 20
        Q52 23 49 32
        Q53 31 53 35
        Q53 39 48 39
        Q46 48 40 50
        L32 49
        Q29 48 30 44
        L27 42 29 38
        L23 36 29 30Z
      "
    />

    {/* Hair pulled back from the brow. */}
    <path
      fill={GOLD}
      d="
        M28 22
        Q37 18 48 20
        Q55 23 51 32
        L46 35 43 28
        Q35 29 28 22Z
      "
    />

    <path
      fill="none"
      strokeWidth="2.1"
      d="M31 30L39 29 M32 33Q35 35 38 32"
    />

    <path
      fill="none"
      stroke={RED}
      strokeWidth="2"
      d="M29 42Q32 44 35 42"
    />

    {/* Crown: enough negative space between the three points. */}
    <path
      fill={GOLD}
      d="
        M26 23L23 9 33 15
        40 5 47 15 57 9
        53 23Z
      "
    />

    <path
      fill={RED}
      d="M27 19H53L52 24H28Z"
    />

    <path
      fill={BLUE}
      d="M40 11L44 16 40 20 36 16Z"
    />

    <circle cx="51" cy="40" r="2.9" fill={PAPER} />

    {/* White ruff and three pearls, not individual strands of jewellery. */}
    <path
      fill={PAPER}
      d="
        M25 51L32 56 39 55
        45 60 53 52 58 57
        44 70 28 62Z
      "
    />

    <g fill={GOLD} strokeWidth="1.6">
      <circle cx="34" cy="60" r="2.6" />
      <circle cx="41" cy="63" r="2.6" />
      <circle cx="48" cy="60" r="2.6" />
    </g>
  </g>
);

/* -------------------------------------------------------------------------
 * King — face-on, broad crown and a forked beard.
 * ------------------------------------------------------------------------- */

const KING_HEAD = (
  <g>
    {/* Curled hair. */}
    <path
      fill={INK}
      d="
        M26 20
        Q17 25 21 34
        Q15 39 21 45
        Q17 53 27 56
        L42 58 57 55
        Q65 50 59 44
        Q65 37 59 32
        Q62 24 54 20Z
      "
    />

    <path
      fill="none"
      stroke={GOLD}
      strokeWidth="1.8"
      d="
        M24 29Q19 35 25 38
        M23 43Q20 48 27 50
        M56 29Q61 35 55 38
        M57 43Q60 48 53 50
      "
    />

    {/* Neck and face. */}
    <path
      fill={SKIN}
      d="M29 41H51L54 57 40 65 26 57Z"
    />

    <path
      fill={SKIN}
      d="
        M26 22H54
        L55 36
        Q55 49 40 53
        Q25 49 25 36Z
      "
    />

    {/* Brows, eyes and straight nose. */}
    <path
      fill="none"
      strokeWidth="2.4"
      d="
        M29 30L36 31
        M44 31L51 30
        M33 33V34
        M47 33V34
        M40 32L38 38 42 38
      "
    />

    {/* Beard with a forked bottom edge. */}
    <path
      fill={INK}
      d="
        M25 36
        Q29 43 35 41
        L40 44 45 41
        Q51 43 55 36
        L55 46
        Q55 54 48 59
        L43 63 40 58 37 63
        Q25 56 25 46Z
      "
    />

    {/* Moustache and the few engraved lines that define the beard. */}
    <path
      fill={INK}
      d="
        M40 39
        Q35 37 32 41
        Q29 45 26 42
        Q30 49 40 43
        Q50 49 54 42
        Q51 45 48 41
        Q45 37 40 39Z
      "
    />

    <path
      fill="none"
      stroke={GOLD}
      strokeWidth="1.6"
      d="
        M31 48Q32 54 37 56
        M49 48Q48 54 43 56
        M40 47V53
      "
    />

    {/* Crown. */}
    <path
      fill={GOLD}
      d="
        M24 24L20 8 32 15
        40 4 48 15 60 8
        56 24Z
      "
    />

    <path
      fill={RED}
      d="M23 18H57L56 24H24Z"
    />

    <path
      fill={BLUE}
      d="M40 10L45 16 40 22 35 16Z"
    />

    <g fill={PAPER} strokeWidth="1.5">
      <circle cx="29" cy="21" r="2.1" />
      <circle cx="51" cy="21" r="2.1" />
    </g>
  </g>
);

const HEADS = {
  J: JACK_HEAD,
  Q: QUEEN_HEAD,
  K: KING_HEAD,
};

/* -------------------------------------------------------------------------
 * The attributes are as important as the faces when the picture is small.
 * Each has a different outline and occupies the same space in the frame.
 * ------------------------------------------------------------------------- */

const JACK_STAFF = (
  <g>
    <path
      fill={GOLD}
      d="M11 33H15V79H11Z"
    />

    <path
      fill={BLUE}
      d="M13 22L21 33 13 44 5 33Z"
    />

    <path
      fill={GOLD}
      strokeWidth="1.5"
      d="M13 27L17 33 13 39 9 33Z"
    />

    <path
      fill={RED}
      d="M8 44H18V49H8Z"
    />
  </g>
);

const QUEEN_FLOWER = (
  <g>
    {/* A cut flower: blue-green stem, paired leaves and a red rosette. */}
    <path
      fill="none"
      strokeWidth="2.8"
      d="M13 73Q15 53 13 38"
    />

    <path
      fill={BLUE}
      d="
        M14 57Q3 56 5 46Q14 48 14 57Z
        M14 62Q15 51 23 51Q23 60 14 62Z
      "
    />

    <path
      fill={RED}
      d="
        M13 24
        C16 19 22 23 20 29
        C26 29 25 36 20 37
        C23 43 16 46 13 41
        C9 46 3 43 6 37
        C0 36 1 29 6 29
        C4 23 10 19 13 24Z
      "
    />

    <circle cx="13" cy="33" r="4.5" fill={GOLD} />
  </g>
);

const KING_SWORD = (
  <g>
    {/* Long pale blade, deliberately distinguishable from the staff. */}
    <path
      fill={PAPER}
      d="M9 56V17L13 6 17 17V56Z"
    />

    <path
      fill={BLUE}
      stroke="none"
      d="M13 11L16 18V55H13Z"
    />

    <path
      fill={GOLD}
      d="M10 58H16V79H10Z"
    />

    <path
      fill={GOLD}
      d="
        M4 53L9 55H17L22 53
        V61L17 59H9L4 61Z
      "
    />

    <path
      fill={RED}
      d="M13 52L18 57 13 62 8 57Z"
    />
  </g>
);

const ATTRIBUTES = {
  J: JACK_STAFF,
  Q: QUEEN_FLOWER,
  K: KING_SWORD,
};

/* -------------------------------------------------------------------------
 * Shared tailoring.
 *
 * The bottom edge follows the centre sash. The rotated half meets it
 * exactly, without requiring a clip path or a mask.
 * ------------------------------------------------------------------------- */

const ROBE = (
  <g>
    {/* Main garment, printed in the suit's ink. */}
    <path
      fill="currentColor"
      d="
        M2 100V75
        Q7 62 24 55
        L34 51H50
        Q67 55 78 67
        V76Z
      "
    />

    {/* Contrasting shoulders. */}
    <path
      fill={BLUE}
      d="
        M2 100V75
        Q9 62 24 56
        L34 90Z
      "
    />

    <path
      fill={RED}
      d="
        M53 54
        Q68 56 78 67
        V76L62 81Z
      "
    />

    {/* Gold braid around the collar. */}
    <path
      fill={GOLD}
      d="
        M22 55L29 51
        41 64 54 51 61 56
        43 79 37 79Z
      "
    />

    <path
      fill={BLUE}
      d="M31 55L41 65 51 55 41 73Z"
    />

    {/* A red fastening and contrasting panel below it. */}
    <path
      fill={RED}
      d="M41 66L48 73 41 80 34 73Z"
    />

    <circle cx="41" cy="73" r="2.7" fill={GOLD} />

    {/* Bands broad enough to read as costume rather than hatching. */}
    <path
      fill="none"
      stroke={GOLD}
      strokeWidth="4"
      d="
        M7 79L23 65
        M10 87L27 72
        M61 61L74 71
      "
    />

    <path
      fill="none"
      stroke={INK}
      strokeWidth="1.8"
      d="
        M5 83L25 68
        M58 64L70 74
      "
    />
  </g>
);

/* A cuff and a recognisable hand wrapped around the attribute. */
const HAND = (
  <g>
    <path
      fill={PAPER}
      d="M6 78L20 74 27 83 12 90Z"
    />

    <path
      fill={SKIN}
      d="
        M7 69
        Q7 65 11 65
        L17 66
        Q21 64 22 68
        L21 75 17 79
        L9 79 6 75Z
      "
    />

    <path
      fill="none"
      strokeWidth="1.6"
      d="M8 70L16 71 M8 74L15 75"
    />
  </g>
);

/*
 * A single sash crosses both halves. Its centre line runs from
 * (2, 100) to (78, 76), so rotation around (40, 88) is exact.
 */
const SASH = (
  <g>
    <path
      fill={GOLD}
      d="M2 93L78 69V83L2 107Z"
    />

    <path
      fill="none"
      stroke={BLUE}
      strokeWidth="7"
      strokeLinecap="butt"
      d="M2 100L78 76"
    />

    <g transform="translate(40 88) rotate(-17.526)">
      <path
        fill={GOLD}
        strokeWidth="1.6"
        d="
          M-31 0L-26 -4 -21 0 -26 4Z
          M-18 0L-13 -4 -8 0 -13 4Z
          M8 0L13 -4 18 0 13 4Z
          M21 0L26 -4 31 0 26 4Z
        "
      />

      <path
        fill={RED}
        d="M-7 0L0 -7 7 0 0 7Z"
      />

      <circle cx="0" cy="0" r="2" fill={PAPER} stroke="none" />
    </g>
  </g>
);

/* -------------------------------------------------------------------------
 * Complete, double-ended picture.
 * ------------------------------------------------------------------------- */

export const Court = memo(function Court({ rank, suit }: CourtProps) {
  /*
   * The reference is local to this instance. Multiple decks, settings
   * previews and cards in flight can all be present at the same time.
   */
  const halfId = useId();

  return (
    <svg
      className="card__court"
      viewBox="0 0 80 176"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke={INK}
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* The unprinted field inside the keyline. */}
      <rect
        x="1.25"
        y="1.25"
        width="77.5"
        height="173.5"
        fill={PAPER}
        stroke="none"
      />

      <g id={halfId}>
        {/* The suit engraving in the open upper-right corner. */}
        <path
          d={SUIT_ART[suit]}
          transform="translate(68 14) scale(.85)"
          fill="currentColor"
          stroke="none"
        />

        {ROBE}
        {HEADS[rank]}
        {ATTRIBUTES[rank]}
        {HAND}
      </g>

      {/* Turn the same engraving around for the other end of the card. */}
      <use
        href={`#${halfId}`}
        transform="rotate(180 40 88)"
      />

      {SASH}

      {/* One strong outer keyline, printed last. */}
      <rect
        x="1.25"
        y="1.25"
        width="77.5"
        height="173.5"
        fill="none"
        stroke={INK}
        strokeWidth="2.5"
      />
    </svg>
  );
});
