// SPDX-License-Identifier: AGPL-3.0-or-later
/** The Ninety-Nine log sheet: the score sheet, then the whole game, hand by hand (events/EventLog.tsx). */
import { GAME_TO, type NinetyNineState } from '../../engine/ninetyNine';
import { EventLog } from '../events/EventLog';
import type { Story } from '../events/model';
import { ScoreSheet } from '../ScoreSheet';
import { SEAT_NAME } from './useNinetyNine';

export function NinetyNineLog({ game, story, names }: { game: NinetyNineState; story: Story; names: readonly string[] }) {
  return (
    <>
      <ScoreSheet caption={`Score · to ${GAME_TO}`} names={[0, 1, 2].map((s) => SEAT_NAME[s as 0 | 1 | 2])} hands={game.results.map((r) => r.seats.map((x) => x.points))} live={game.phase !== 'over'} />
      <EventLog
        story={story}
        names={names}
        seats={3}
        after={<p className="hint">Your bid is the three cards you set aside: ♦ counts 0, ♠ 1, ♥ 2, ♣ 3. Take exactly that many tricks for the bonus.</p>}
      />
    </>
  );
}
