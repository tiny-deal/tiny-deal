// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * X-ray (docs/architecture.md, *X-ray*): outlines and small names drawn live over the running app, for seeing how the
 * table is put together and where a card's movement and the card itself don't meet. Pre-release only. `?xray` turns it on,
 * `?xray=slow,boxes` with those set, `?xray=off` turns it off; so does the switch in Player Settings, More. The tab
 * remembers.
 */
import { useSyncExternalStore } from 'react';
import { APP_CHANNEL } from '../../version';

export const LAYERS = ['moves', 'cards', 'places', 'boxes'] as const;
export type Layer = (typeof LAYERS)[number];
/** How many times slower than usual the table moves. */
export const SLOW = [1, 2, 4] as const;
export type Slow = (typeof SLOW)[number];

export interface Xray {
  on: boolean;
  layers: Record<Layer, boolean>;
  slow: Slow;
}

export const OFF: Xray = { on: false, layers: { moves: true, cards: true, places: true, boxes: false }, slow: 1 };
const KEY = 'whimsy-whist:xray';

/** What an address asks for, on top of what the tab remembers. Null: it says nothing. */
export function asked(value: string | null, was: Xray): Xray | null {
  if (value === null) return null;
  if (value === 'off') return { ...was, on: false };
  const words = value.split(',');
  return { on: true, slow: words.includes('slow') ? 4 : was.slow, layers: { ...was.layers, boxes: words.includes('boxes') || was.layers.boxes } };
}

/** What the tab remembers, whatever an older build wrote there. */
export function remembered(saved: string | null): Xray {
  if (!saved) return OFF;
  try {
    const v = JSON.parse(saved) as Partial<Xray> | null;
    const layers = { ...OFF.layers };
    for (const l of LAYERS) if (typeof v?.layers?.[l] === 'boolean') layers[l] = v.layers[l];
    return { on: v?.on === true, layers, slow: SLOW.find((s) => s === v?.slow) ?? 1 };
  } catch {
    return OFF;
  }
}

/** A staged scene is a picture (a review board frames several): only its own address turns this on there. */
let staged = false;

function read(): Xray {
  if (APP_CHANNEL === 'prod') return OFF;
  try {
    const params = new URLSearchParams(location.search);
    staged = params.has('stage');
    const was = staged ? OFF : remembered(sessionStorage.getItem(KEY));
    const now = asked(params.get('xray'), was);
    if (now) save(now);
    return now ?? was;
  } catch {
    // No address or no storage (a test, a worker): off.
    return OFF;
  }
}

function save(x: Xray): void {
  if (staged) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(x));
  } catch {
    // Private mode: it lasts as long as the page.
  }
}

let state = read();
const heard = new Set<() => void>();
const subscribe = (fn: () => void) => {
  heard.add(fn);
  return () => void heard.delete(fn);
};

export const xray = (): Xray => state;

export function setXray(patch: Partial<Xray>): void {
  if (APP_CHANNEL === 'prod') return;
  state = { ...state, ...patch };
  save(state);
  for (const fn of heard) fn();
}

export const useXray = (): Xray => useSyncExternalStore(subscribe, xray);

const slowdown = (): number => (state.on ? state.slow : 1);
/** How many times slower the table's timing runs: 1 unless X-ray asks. */
export const useSlowdown = (): number => useSyncExternalStore(subscribe, slowdown);
