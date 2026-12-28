// SPDX-License-Identifier: AGPL-3.0-or-later
/** The Euchre log sheet: the score sheet, then the whole game, hand by hand (events/EventLog.tsx). */
import { GAME_TO, type EuchreState } from '../../engine/euchre';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { ScoreSheet } from '../ScoreSheet';
import { teamName } from './narration';

export function EuchreLog({ game, story, names }: { game: EuchreState; story: Story; names: readonly string[] }) {
  return (
    <>
      <ScoreSheet caption={`Score · to ${GAME_TO}`} names={[teamName(0), teamName(1)]} hands={game.results.map((r) => r.points)} live={game.phase !== 'over'} />
      <EventLog story={story} names={names} seats={4} />
    </>
  );
}
