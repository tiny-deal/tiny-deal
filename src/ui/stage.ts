// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * A constructed scene, for a design review (the Max Clutter review: docs/backlog.md, *Road to Release*). An address
 * with `?stage=<scene>` draws a game's real table, strip, log and sheets from a fixed game the scene builds, with
 * nothing moving, no AI playing and nothing recorded, so a board can show the table at its most crowded, which play
 * never reaches all at once. Read once, as the app starts. The released site never reads it.
 */
import { createContext, useContext, useEffect, useState } from 'react';
import { APP_CHANNEL } from '../version';

function read(): string | null {
  if (APP_CHANNEL === 'prod') return null;
  try {
    return new URLSearchParams(location.search).get('stage');
  } catch {
    // No address (a test, a worker): no scene.
    return null;
  }
}

export const STAGE: string | null = read();

/** A switch on a staged address (`?stage=replay&names=long`). */
export function stageParam(name: string): string | null {
  try {
    return new URLSearchParams(location.search).get(name);
  } catch {
    return null;
  }
}

/**
 * The step of a reference match a replay shows (docs/plans/21-reference-matches.md): the number after `#`, so the
 * page around it moves through the match by changing the frame's hash, without reloading it.
 */
export function useStageStep(): number {
  const read = () => {
    const n = Number.parseInt(location.hash.slice(1), 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };
  const [step, setStep] = useState(read);
  useEffect(() => {
    const on = () => setStep(read());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return step;
}

/**
 * A table drawn behind the splash (phase F, docs/plans/23-between-games.md): a reference match replayed fast, on the
 * released site too. It is scenery: it sets no page title, saves no settings, shows no Teach me line and counts none.
 */
export const BackdropContext = createContext(false);
export const useBackdrop = (): boolean => useContext(BackdropContext);

/** Teach me's level on a staged address: its own `?teach=`, if it says, else yours (the placement board, plan 22). */
export function stagedTeach<L extends string>(yours: L): L | 'teach' | 'remind' {
  const t = STAGE ? stageParam('teach') : null;
  return t === 'teach' || t === 'remind' ? t : yours;
}

/** The rules a staged table is drawn by: only how many sit (`?stage=clutter&seats=6`), so its chairs match its scene. */
export function stagedRules(): Record<string, number> {
  const n = STAGE ? Number(stageParam('seats')) : 0;
  return n > 0 ? { seats: n } : {};
}
