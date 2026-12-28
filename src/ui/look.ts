// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The look of the table, which is yours alone (docs/design.md → The
 * affordance surface: "the look is yours alone"): the surface, the backs'
 * pattern and ink, the face, and two- or four-colour suits. It changes nothing
 * about the game, so it is a preference like Speed, applied to the whole page
 * as the surface's tokens and a few data attributes the stylesheets read.
 */
import { DEFAULT_SURFACE, SURFACES, surfaceVars, type SurfaceKey } from './surfaces';

export type BackPattern = 'rosette' | 'lattice' | 'diamond' | 'framed' | 'solid';
export type BackInk = 'blue' | 'red' | 'black' | 'green';
export type Face = 'jumbo' | 'classic';
export type Colours = 'two' | 'four';

export interface Look {
  surface: SurfaceKey;
  back: BackPattern;
  ink: BackInk;
  face: Face;
  colours: Colours;
}

export const DEFAULT_LOOK: Look = { surface: DEFAULT_SURFACE, back: 'lattice', ink: 'blue', face: 'jumbo', colours: 'two' };

export const BACKS: { value: BackPattern; label: string }[] = [
  { value: 'rosette', label: 'Rosette' },
  { value: 'lattice', label: 'Lattice' },
  { value: 'diamond', label: 'Diamond' },
  { value: 'framed', label: 'Framed' },
  { value: 'solid', label: 'Solid' },
];
export const INKS: { value: BackInk; label: string; colour: string }[] = [
  { value: 'blue', label: 'Blue', colour: '#1f4f9a' },
  { value: 'red', label: 'Red', colour: '#b0242d' },
  { value: 'black', label: 'Black', colour: '#1c1b1a' },
  // Emerald (phase 1, 2026-10-04): the one green that still reads as a colour on green baize.
  { value: 'green', label: 'Green', colour: '#127556' },
];
export const FACES: { value: Face; label: string }[] = [
  { value: 'jumbo', label: 'Jumbo' },
  { value: 'classic', label: 'Classic' },
];
export const COLOURS: { value: Colours; label: string }[] = [
  { value: 'two', label: 'Two-colour' },
  { value: 'four', label: 'Four-colour' },
];

/**
 * Retired materials have deliberate successors. Migrate before validating
 * against the current catalogue, without disturbing the rest of the look.
 *
 * Unknown values still fall back to the default.
 */
function readSurface(value: unknown): SurfaceKey {
  if (value === 'oak') return 'walnut';
  if (value === 'folding') return 'baize';

  if (
    typeof value === 'string' &&
    Object.prototype.hasOwnProperty.call(SURFACES, value)
  ) {
    return value as SurfaceKey;
  }

  return DEFAULT_LOOK.surface;
}

/** A stored look, with anything unknown (an old save, a removed option) put back to the default. */
export function readLook(raw: unknown): Look {
  const r = (raw ?? {}) as Partial<Record<keyof Look, unknown>>;
  const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);
  return {
    surface: readSurface(r.surface),
    back: pick(r.back, BACKS.map((b) => b.value), DEFAULT_LOOK.back),
    ink: pick(r.ink, INKS.map((i) => i.value), DEFAULT_LOOK.ink),
    face: pick(r.face, FACES.map((f) => f.value), DEFAULT_LOOK.face),
    colours: pick(r.colours, COLOURS.map((c) => c.value), DEFAULT_LOOK.colours),
  };
}

/** Put a look on the page: the surface's colours reach everything, the sheets and dialogs included. */
export function applyLook(look: Look, root: HTMLElement = document.documentElement): void {
  const surface = SURFACES[look.surface];
  for (const [name, value] of Object.entries(surfaceVars(surface))) root.style.setProperty(name, value);
  root.dataset.surface = surface.key;
  root.dataset.texture = surface.texture;
  root.dataset.printed = surface.printed;
  root.dataset.back = look.back;
  root.dataset.ink = look.ink;
  root.dataset.face = look.face;
  root.dataset.colours = look.colours;
  if (root === document.documentElement) tabIcon(look.colours);
}

/**
 * The tab's icon follows the suits: in four-colour its diamond is blue (docs/design.md, Brand; the owner's "4-color
 * easter egg", 2026-10-18). Cosmetic, so it can never fail the look: a page without the links keeps whatever it has.
 */
function tabIcon(colours: Colours): void {
  try {
    const four = colours === 'four';
    const base = import.meta.env.BASE_URL;
    const svg = document.getElementById('icon-svg') as HTMLLinkElement | null;
    const png = document.getElementById('icon-png') as HTMLLinkElement | null;
    if (svg) svg.href = `${base}${four ? 'icon-four.svg' : 'icon.svg'}`;
    if (png) png.href = `${base}${four ? 'icon-four-32.png' : 'icon-32.png'}`;
  } catch {
    /* the tab keeps the icon it had */
  }
}
