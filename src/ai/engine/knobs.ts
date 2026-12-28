// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Knobs (docs/backlog.md, phase A): the named settings a game's players are driven by, so the owner can turn them to
 * get the feel right (*"how often the declare/reveal or how aggressive they are with speculative loners"*). Each
 * game keeps its knobs and its presets in one file beside its AI (`knobs.ts`). A preset is plain data: the Lab's
 * knob sheet can show it and change it, and a record can name it.
 */
import type { AppLevel } from '../types';

export type KnobKind = 'number' | 'integer' | 'boolean' | 'choice' | 'list';

export interface Knob {
  readonly key: string;
  /** A plain name for it. */
  readonly label: string;
  /** One line on what it does. */
  readonly about: string;
  readonly kind: KnobKind;
  /** A number's (or each list item's) range and step. */
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  /** A choice's options. */
  readonly choices?: readonly string[];
  /** May be left unset (null), as a clock may: no limit. */
  readonly optional?: boolean;
}

export type KnobValue = number | boolean | string | readonly number[] | null;
export type KnobValues = Readonly<Record<string, KnobValue>>;

/** A game's knobs and its presets, one for each level it has moved onto the engine. */
export interface KnobFile<V extends KnobValues> {
  readonly game: string;
  readonly knobs: readonly Knob[];
  readonly presets: { readonly [L in AppLevel]?: V };
}

function inRange(k: Knob, x: number): string | null {
  if (!Number.isFinite(x)) return `${k.key}: not a number`;
  if (k.kind === 'integer' || k.kind === 'list') if (!Number.isInteger(x)) return `${k.key}: ${x} is not a whole number`;
  if (k.min !== undefined && x < k.min) return `${k.key}: ${x} is below ${k.min}`;
  if (k.max !== undefined && x > k.max) return `${k.key}: ${x} is above ${k.max}`;
  return null;
}

/** What is wrong with `values` against `knobs`: a value missing, unknown, of the wrong kind or out of range. Empty when nothing is. */
export function knobProblems(knobs: readonly Knob[], values: KnobValues): string[] {
  const out: string[] = [];
  const keys = new Set(knobs.map((k) => k.key));
  for (const key of Object.keys(values)) if (!keys.has(key)) out.push(`${key}: no such knob`);
  for (const k of knobs) {
    const v = values[k.key];
    if (v === undefined) {
      out.push(`${k.key}: missing`);
      continue;
    }
    if (v === null) {
      if (!k.optional) out.push(`${k.key}: must be set`);
      continue;
    }
    const problem = (() => {
      switch (k.kind) {
        case 'boolean':
          return typeof v === 'boolean' ? null : `${k.key}: not on or off`;
        case 'choice':
          return typeof v === 'string' && (k.choices ?? []).includes(v) ? null : `${k.key}: not one of ${(k.choices ?? []).join(', ')}`;
        case 'list':
          if (!Array.isArray(v) || v.length === 0) return `${k.key}: not a list`;
          return v.map((x: number) => inRange(k, x)).find((p) => p !== null) ?? null;
        default:
          return typeof v === 'number' ? inRange(k, v) : `${k.key}: not a number`;
      }
    })();
    if (problem) out.push(problem);
  }
  return out;
}
