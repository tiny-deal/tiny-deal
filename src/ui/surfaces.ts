// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * tiny-deal · Table surfaces
 *
 * A surface supplies the material and the colours needed to write and
 * interact on it. It does not recolour the surrounding interface or cards.
 *
 * Surface keys are persisted preferences. Keep them stable even when the
 * name or treatment of a material changes.
 */

export type SurfaceKey =
  | 'baize'
  | 'navy'
  | 'charcoal'
  | 'casino'
  | 'walnut';

export interface Surface {
  key: SurfaceKey;
  label: string;

  /** The material's base colour, before texture and lighting. */
  surface: string;

  /** Names, instructions and secondary writing on the table. */
  onSurface: string;
  onSurfaceDim: string;

  /** The one colour that means "yours, now". */
  accent: string;
  onAccent: string;

  /**
   * The waiting mark normally uses the surface accent.
   * Where the name is written on a different material, use an ink
   * that contrasts with that material instead.
   */
  turnInk?: string;

  /**
   * Neutral decisions: ordering up, passing, choosing a bid, etc.
   * These must not suggest that one legal choice is recommended.
   */
  controlFill: string;
  controlLine: string;

  /** Decoration printed on the material. Never an interaction colour. */
  print: string;

  /** Teach me writing. */
  chalk: string;

  /** A small contact shadow under light writing. */
  inkShadow: string;

  texture: 'felt' | 'vinyl' | 'wood';
  printed: 'rule' | 'frame' | 'none';
}

const IVORY = '#f4f1ea';
const IVORY_DIM = 'rgba(244, 241, 234, 0.78)';
const PALE_CHALK = 'rgba(244, 241, 234, 0.9)';

const INK_SHADOW = '0 1px 1px rgba(0, 0, 0, 0.34)';
const WOOD_INK_SHADOW = '0 1px 2px rgba(31, 15, 6, 0.48)';

export const SURFACES: Record<SurfaceKey, Surface> = {
  baize: {
    key: 'baize',
    label: 'Green baize',

    surface: '#245a3c',
    onSurface: IVORY,
    onSurfaceDim: 'rgba(244, 241, 234, 0.84)',

    accent: '#d8b35e',
    onAccent: '#2a1d05',

    controlFill: '#306649',
    controlLine: '#b7cfbf',

    print: 'rgba(216, 179, 94, 0.42)',
    chalk: PALE_CHALK,
    inkShadow: INK_SHADOW,

    texture: 'felt',
    printed: 'rule',
  },

  navy: {
    key: 'navy',
    label: 'Navy felt',

    surface: '#1c2d4a',
    onSurface: IVORY,
    onSurfaceDim: IVORY_DIM,

    accent: '#e3ad52',
    onAccent: '#2a1a05',

    controlFill: '#293f60',
    controlLine: '#a9bfd9',

    print: 'rgba(226, 214, 180, 0.30)',
    chalk: PALE_CHALK,
    inkShadow: INK_SHADOW,

    texture: 'felt',
    printed: 'rule',
  },

  /**
   * The old charcoal preference now selects the black vinyl card table.
   * Keep the persisted key, not the old name or material.
   */
  charcoal: {
    key: 'charcoal',
    label: 'Black vinyl',

    surface: '#18191a',
    onSurface: IVORY,
    onSurfaceDim: IVORY_DIM,

    accent: '#86c9a9',
    onAccent: '#10261c',

    controlFill: '#303234',
    controlLine: '#afb5b5',

    print: 'transparent',
    chalk: PALE_CHALK,
    inkShadow: 'none',

    texture: 'vinyl',
    printed: 'none',
  },

  casino: {
    key: 'casino',
    label: 'Casino red',

    surface: '#7a1a22',
    onSurface: IVORY,
    onSurfaceDim: IVORY_DIM,

    accent: '#e0bd68',
    onAccent: '#3a1a05',

    controlFill: '#60161f',
    controlLine: '#dfa6a1',

    print: 'rgba(220, 189, 106, 0.75)',
    chalk: PALE_CHALK,
    inkShadow: INK_SHADOW,

    texture: 'felt',
    printed: 'frame',
  },

  /**
   * Warm, medium-dark walnut under a satin clear coat.
   * A household kitchen table, not a gentleman's-club card table.
   */
  walnut: {
    key: 'walnut',
    label: 'Kitchen table',

    surface: '#583722',
    onSurface: IVORY,
    onSurfaceDim: 'rgba(244, 241, 234, 0.86)',

    accent: '#efc881',
    onAccent: '#2a1a05',
    turnInk: '#254e82', // Blue ballpoint on the ivory index card.

    controlFill: '#4b2e1e',
    controlLine: '#d9b99b',

    print: 'transparent',
    chalk: PALE_CHALK,
    inkShadow: WOOD_INK_SHADOW,

    texture: 'wood',
    printed: 'none',
  },
};

export const DEFAULT_SURFACE: SurfaceKey = 'baize';

/** The surface's roles, exposed to the stylesheets. */
export function surfaceVars(s: Surface): Record<string, string> {
  return {
    '--surface': s.surface,
    '--on-surface': s.onSurface,
    '--on-surface-dim': s.onSurfaceDim,

    '--accent': s.accent,
    '--on-accent': s.onAccent,
    '--turn-ink': s.turnInk ?? s.accent,

    '--control-fill': s.controlFill,
    '--control-line': s.controlLine,

    '--print': s.print,
    '--chalk': s.chalk,
    '--ink-shadow': s.inkShadow,
  };
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);

  if (!m) {
    throw new Error(`contrast needs a #rrggbb colour, got ${hex}`);
  }

  const n = parseInt(m[1]!, 16);

  const [r, g, b] = [
    (n >> 16) & 255,
    (n >> 8) & 255,
    n & 255,
  ].map((v) => {
    const c = v / 255;
    return c <= 0.03928
      ? c / 12.92
      : ((c + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

/** The WCAG contrast ratio of two opaque colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
