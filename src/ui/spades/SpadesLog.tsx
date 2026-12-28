// SPDX-License-Identifier: AGPL-3.0-or-later
/** Spades's log sheet: the score sheet, a side a column, then the whole game, hand by hand. */
import { SEAT_COUNT, type SpadesState } from '../../engine/spades';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { ScoreSheet } from '../ScoreSheet';
import { teamName } from './narration';

export function SpadesLog({ game, story, names }: { game: SpadesState; story: Story; names: readonly string[] }) {
  return (
    <>
      <ScoreSheet caption={`Score · to ${game.rules.to}`} names={[teamName(0), teamName(1)]} hands={game.results.map((r) => r.teams.map((t) => t.points))} live={game.phase !== 'over'} />
      <EventLog story={story} names={names} seats={SEAT_COUNT} />
    </>
  );
}
