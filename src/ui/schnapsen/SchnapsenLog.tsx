// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The Schnapsen log sheet: the score sheet, then the whole game, hand by hand
 * (events/EventLog.tsx). No trick says its card points: the game expects you
 * to keep them in your head.
 */
import { GAME_TO, type SchnapsenState } from '../../engine/schnapsen';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { ScoreSheet } from '../ScoreSheet';
import { SEAT_NAME, YOU } from './useSchnapsen';

export function SchnapsenLog({ game, story, names }: { game: SchnapsenState; story: Story; names: readonly string[] }) {
  return (
    <>
      <ScoreSheet caption={`Score · to ${GAME_TO}`} names={[SEAT_NAME[YOU], SEAT_NAME[(1 - YOU) as 0 | 1]]} hands={game.results.map((r) => [r.gamePoints[YOU], r.gamePoints[(1 - YOU) as 0 | 1]])} live={game.phase !== 'over'} />
      <EventLog story={story} names={names} seats={2} />
    </>
  );
}
