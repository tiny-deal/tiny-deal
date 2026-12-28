// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Tapping an AI to move it one level on (docs/plans/17-the-cast.md): Easy,
 * Medium, Hard, round again. The same gesture at seating and
 * in a game. The tapped level shows at once, before the table has heard of
 * it, and for a moment three dots say how many levels there are and where
 * this one is.
 *
 * Anarchy means someone else may tap the same AI at the same moment, and the
 * last tap stands. So a tap the table never confirms gives way after a few
 * seconds to whatever the table says.
 */
import { useEffect, useState } from 'react';
import { APP_LEVELS, appLevel, type Level } from '../ai/types';

const UNCONFIRMED_MS = 3000;
const DOTS_MS = 2200;

export function useLevelTap(level: Level, onPick?: (level: Level) => void): { shown: Level; dots: boolean; tap?: () => void } {
  const [pending, setPending] = useState<Level | null>(null);
  const [flash, setFlash] = useState(0);
  const shown = appLevel(pending ?? level) ?? 'medium';
  useEffect(() => {
    if (pending === level) setPending(null);
  }, [pending, level]);
  useEffect(() => {
    if (pending === null) return;
    const t = window.setTimeout(() => setPending(null), UNCONFIRMED_MS);
    return () => window.clearTimeout(t);
  }, [pending]);
  useEffect(() => {
    if (flash === 0) return;
    const t = window.setTimeout(() => setFlash(0), DOTS_MS);
    return () => window.clearTimeout(t);
  }, [flash]);
  const tap = onPick
    ? () => {
        const next = APP_LEVELS[(APP_LEVELS.indexOf(shown) + 1) % APP_LEVELS.length]!;
        setPending(next);
        setFlash(Date.now());
        onPick(next);
      }
    : undefined;
  return { shown, dots: flash !== 0, tap };
}

/** The three dots, the shown level's lit. `base` is the owner's class: `seat-s` at seating, `kit-name` in a game. */
export function LevelDots({ base, shown, on }: { base: string; shown: Level; on: boolean }) {
  return (
    <span className={`${base}__dots ${on ? `${base}__dots--on` : ''}`} aria-hidden="true">
      {APP_LEVELS.map((l) => (
        <i key={l} className={l === shown ? `${base}__dot--on` : ''} />
      ))}
    </span>
  );
}
