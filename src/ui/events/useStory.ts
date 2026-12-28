// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The story hooks: a game's events from your chair, and line 2's chips held
 * back until the table has shown them.
 */
import { useEffect, useMemo, useState } from 'react';
import { rotatedSpec, type GameSpec } from '../../engine/spec';
import { lineTwoChips, shortNames, storyOf, type Chip, type EventModel, type Story } from './model';

/** The game's story, told from your chair: the controller's state is rotated so you are seat 0, and so is the replay. */
export function useStory<S, A>(spec: GameSpec<S, A>, rotate: (s: S, by: number) => S, me: number, model: EventModel<S, A>, game: S): Story {
  const engine = useMemo(() => rotatedSpec(spec, rotate, me), [spec, rotate, me]);
  return useMemo(() => storyOf(engine, model, game), [engine, model, game]);
}

/**
 * How many actions the table has shown: the engine runs ahead of the
 * animation (CLAUDE.md rule 3), so a new action is counted only once its card
 * has flown (`lag`). A new game, or a jump back, counts at once.
 */
export function useShown(count: number, lag: number): number {
  const [shown, setShown] = useState(count);
  useEffect(() => {
    if (count <= shown) {
      if (count < shown) setShown(count);
      return;
    }
    const t = setTimeout(() => setShown(count), lag);
    return () => clearTimeout(t);
  }, [count, shown, lag]);
  return Math.min(shown, count);
}

/**
 * Line 2's chips. While a hand is being dealt, only the hand's heading, in
 * brief: what the deal turns up is not news until the table shows it (the
 * trump chip never tells first).
 */
export function useLineTwo(story: Story, lag: number, dealing: boolean): Chip[] {
  const shown = useShown(story.count, lag);
  return useMemo(() => {
    if (dealing) {
      const head = [...story.events].reverse().find((e) => e.kind === 'hand');
      return head && head.kind === 'hand' ? [{ parts: head.brief ?? head.parts, tone: 'quiet' as const }] : [];
    }
    return lineTwoChips(story, shown);
  }, [story, shown, dealing]);
}

/** The seats' names as the log and line 2 write them. */
export function useShortNames(names: readonly string[]): string[] {
  const key = names.join('\u0000');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => shortNames(names), [key]);
}
